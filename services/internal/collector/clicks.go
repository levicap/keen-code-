package collector

import (
	"context"
	"log/slog"
	"math"
	"net/http"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"
)

// Click is one heatmap click (a row of clicks).
type Click struct {
	SiteID    uuid.UUID
	TS        time.Time
	SessionID uint64
	Pathname  string
	Device    string
	X, Y      uint32 // page pixels
	VW        uint16 // viewport width
	PageH     uint32
}

type ClickSink interface {
	Add(Click) bool
}

// NewClickWriter batches clicks into ClickHouse.
func NewClickWriter(conn driver.Conn, log *slog.Logger, buffer, maxBatch int, interval time.Duration) *Batcher[Click] {
	return NewBatcher(func(ctx context.Context, batch []Click) error {
		b, err := conn.PrepareBatch(ctx, `INSERT INTO clicks (site_id, ts, session_id, pathname, device_type, x, y, vw, page_h)`)
		if err != nil {
			return err
		}
		for _, c := range batch {
			if err := b.Append(c.SiteID, c.TS, c.SessionID, c.Pathname, c.Device, c.X, c.Y, c.VW, c.PageH); err != nil {
				return err
			}
		}
		return b.Send()
	}, log, buffer, maxBatch, interval)
}

const (
	maxClicksPerReport = 50
	maxPageWidth       = 10_000
	maxPageHeight      = 200_000
)

// validClicks keeps the clicks that fall inside the page: whole pixels in
// [0, width] × [0, height].
func validClicks(raw [][]float64, width, height float64) [][2]uint32 {
	ok := func(v, max float64) bool { return !math.IsNaN(v) && v >= 0 && v <= max && v == math.Trunc(v) }
	var out [][2]uint32
	for _, c := range raw {
		if len(out) == maxClicksPerReport {
			break
		}
		if len(c) == 2 && ok(c[0], width) && ok(c[1], height) {
			out = append(out, [2]uint32{uint32(c[0]), uint32(c[1])})
		}
	}
	return out
}

func (h *Handler) clicks(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	res, ok := h.resolve(w, r)
	if !ok {
		return
	}
	if !res.site.Heatmaps || h.Clicks == nil {
		drop(w, "heatmaps_disabled")
		return
	}
	p := res.p
	width, height := float64(p.Width), math.Trunc(p.PageH)
	if width < 1 || width > maxPageWidth || height < 1 || height > maxPageHeight {
		drop(w, "invalid_clicks")
		return
	}
	valid := validClicks(p.Clicks, width, height)
	if len(valid) == 0 {
		drop(w, "invalid_clicks")
		return
	}
	for _, c := range valid {
		if !h.Clicks.Add(Click{
			SiteID: res.site.ID, TS: res.now, SessionID: res.sess.ID, Pathname: res.path, Device: res.sess.Entry.Device,
			X: c[0], Y: c[1], VW: uint16(width), PageH: uint32(height),
		}) {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
	}
	w.WriteHeader(http.StatusAccepted)
}
