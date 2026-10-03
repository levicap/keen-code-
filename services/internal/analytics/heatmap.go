package analytics

import (
	"context"
	"fmt"
	"strings"

	"keen/internal/ch"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// Heatmap grid: columns are fractions of the page width (layouts scale with
// the viewport), rows are page pixels (content keeps its height).
const (
	HeatmapCols = 64
	HeatmapRowH = 24
)

// HeatCell is one grid cell with clicks in it.
type HeatCell struct {
	Col    int    `json:"col"`
	Row    int    `json:"row"`
	Clicks uint64 `json:"clicks"`
}

type Heatmap struct {
	Page     string     `json:"page"`
	Device   string     `json:"device"`
	Clicks   uint64     `json:"clicks"`
	Sessions uint64     `json:"sessions"`
	Width    int        `json:"width"`  // typical viewport width (px)
	Height   int        `json:"height"` // typical page height (px)
	Cols     int        `json:"cols"`
	RowH     int        `json:"row_h"`
	Cells    []HeatCell `json:"cells"`
	Hidden   uint64     `json:"hidden"` // clicks in cells below the minimum group size
	// Scroll[i] is the share of visits to the page that scrolled at least
	// i×10% of it (Scroll[0] = 1); nil below the minimum group size.
	Scroll []float64 `json:"scroll"`
}

type HeatPage struct {
	Page   string `json:"page"`
	Clicks uint64 `json:"clicks"`
}

// clicksWhere scopes clicks to the query. Click rows carry the page and the
// device; any other filter selects the matching sessions in events.
func (q Query) clicksWhere(extra ...string) (string, ch.Params) {
	conds := append([]string{ch.SiteFilter, "ts >= {from:DateTime64(6)}", "ts < {to:DateTime64(6)}"}, extra...)
	p := ch.Params{"from": q.From.UTC().Format(chTime), "to": q.To.UTC().Format(chTime)}
	session := map[string]string{}
	for dim, v := range q.Filters {
		switch {
		case dim == "page" || dim == "device":
			// Set by the heatmap's own page and device pickers.
		case Dimensions[dim] != "":
			session[dim] = v
		}
	}
	if len(session) > 0 {
		sq := q
		sq.Filters = session
		where, ep := sq.where()
		for k, v := range ep {
			p[k] = v
		}
		conds = append(conds, "session_id IN (SELECT session_id FROM events WHERE "+where+")")
	}
	return strings.Join(conds, " AND "), p
}

// HeatmapPages lists the pages with the most clicks, for the page picker.
func (e *Engine) HeatmapPages(ctx context.Context, sc tenant.Scope, q Query, device string, limit int) (privacy.Safe[[]HeatPage], error) {
	where, p := q.clicksWhere("device_type = {device:String}")
	p["device"] = device
	var rows []struct {
		Page     string `ch:"pathname"`
		Clicks   uint64 `ch:"clicks"`
		Sessions uint64 `ch:"sessions"`
	}
	if err := ch.For(e.conn, sc).Select(ctx, &rows, `
		SELECT pathname, count() AS clicks, uniq(session_id) AS sessions
		FROM clicks WHERE `+where+`
		GROUP BY pathname ORDER BY clicks DESC LIMIT `+fmt.Sprint(limit), p); err != nil {
		return privacy.Safe[[]HeatPage]{}, err
	}
	return privacy.Grouped(heatPages(rows, q.K)), nil
}

// heatPages keeps the pages clicked in at least k visits.
func heatPages(rows []struct {
	Page     string `ch:"pathname"`
	Clicks   uint64 `ch:"clicks"`
	Sessions uint64 `ch:"sessions"`
}, k int) []HeatPage {
	out := []HeatPage{}
	for _, r := range rows {
		if privacy.Met(r.Sessions, k) {
			out = append(out, HeatPage{Page: r.Page, Clicks: r.Clicks})
		}
	}
	return out
}

type heatRow struct {
	Col      uint32 `ch:"col"`
	Row      uint32 `ch:"row"`
	Clicks   uint64 `ch:"clicks"`
	Sessions uint64 `ch:"sessions"`
}

// heatCells keeps the cells clicked in at least k visits and counts the
// clicks it leaves out.
func heatCells(rows []heatRow, k int) (cells []HeatCell, hidden uint64) {
	cells = []HeatCell{}
	for _, r := range rows {
		if privacy.Met(r.Sessions, k) {
			cells = append(cells, HeatCell{Col: int(r.Col), Row: int(r.Row), Clicks: r.Clicks})
		} else {
			hidden += r.Clicks
		}
	}
	return cells, hidden
}

// Heatmap returns where visitors clicked on one page, on one kind of device,
// and how far down they scrolled it.
func (e *Engine) Heatmap(ctx context.Context, sc tenant.Scope, q Query, page, device string) (privacy.Safe[Heatmap], error) {
	where, p := q.clicksWhere("pathname = {page:String}", "device_type = {device:String}")
	p["page"], p["device"] = page, device
	s := ch.For(e.conn, sc)
	out := Heatmap{Page: page, Device: device, Cols: HeatmapCols, RowH: HeatmapRowH}

	var tot []struct {
		Clicks   uint64  `ch:"clicks"`
		Sessions uint64  `ch:"sessions"`
		Width    float64 `ch:"width"`
		Height   float64 `ch:"height"`
	}
	if err := s.Select(ctx, &tot, `
		SELECT count() AS clicks, uniq(session_id) AS sessions,
		       ifNotFinite(toFloat64(median(vw)), 0) AS width, ifNotFinite(toFloat64(median(page_h)), 0) AS height
		FROM clicks WHERE `+where, p); err != nil {
		return privacy.Safe[Heatmap]{}, err
	}
	if len(tot) == 1 {
		out.Clicks, out.Sessions, out.Width, out.Height = tot[0].Clicks, tot[0].Sessions, int(tot[0].Width), int(tot[0].Height)
	}

	var rows []heatRow
	if err := s.Select(ctx, &rows, fmt.Sprintf(`
		SELECT toUInt32(least(%d, intDiv(x * %d, greatest(vw, 1)))) AS col, toUInt32(intDiv(y, %d)) AS row,
		       count() AS clicks, uniq(session_id) AS sessions
		FROM clicks WHERE `+where+`
		GROUP BY col, row`, HeatmapCols-1, HeatmapCols, HeatmapRowH), p); err != nil {
		return privacy.Safe[Heatmap]{}, err
	}
	out.Cells, out.Hidden = heatCells(rows, q.K)

	// Scroll reach on this page from the tracker's $scroll events: the
	// deepest point of each visit, against every visit that viewed the page.
	sq := q
	sq.Filters = map[string]string{}
	for k, v := range q.Filters {
		if k != "page" {
			sq.Filters[k] = v
		}
	}
	sq.Filters["page"], sq.Filters["device"] = page, device
	ew, ep := sq.where()
	var reach []struct {
		Visits uint64   `ch:"visits"`
		Depths []uint64 `ch:"depths"`
	}
	if err := s.Select(ctx, &reach, `
		SELECT count() AS visits, [`+reachCols()+`] AS depths FROM (
			SELECT session_id, max(if(name = '$scroll', toUInt8OrZero(props['depth']), 0)) AS depth
			FROM events WHERE `+ew+` AND name IN ('pageview', '$scroll')
			GROUP BY session_id)`, ep); err != nil {
		return privacy.Safe[Heatmap]{}, err
	}
	if len(reach) == 1 && reach[0].Visits > 0 && privacy.Met(reach[0].Visits, q.K) {
		out.Scroll = make([]float64, 11)
		for i, n := range reach[0].Depths {
			out.Scroll[i] = float64(n) / float64(reach[0].Visits)
		}
	}
	return privacy.Grouped(out), nil
}

// reachCols counts visits reaching each 10% step (0% is every visit).
func reachCols() string {
	cols := make([]string, 11)
	for i := range cols {
		if i == 0 {
			cols[i] = "count()"
		} else {
			cols[i] = fmt.Sprintf("countIf(depth >= %d)", i*10)
		}
	}
	return strings.Join(cols, ", ")
}
