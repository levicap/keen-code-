package analytics

import (
	"context"
	"sort"
	"time"

	"keen/internal/ch"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// RealtimeWindow is how far back "right now" looks.
const RealtimeWindow = 5 * time.Minute

// Location is one bubble on the realtime globe: a country, or a region when
// the region alone meets the threshold. Coordinates are not included; the
// client places bubbles at fixed country/region label points.
type Location struct {
	Country  string `json:"country"`
	Region   string `json:"region,omitempty"`
	Visitors uint64 `json:"visitors"`
}

type GeoSnapshot struct {
	Locations []Location `json:"locations"`
	// OtherVisitors counts visitors in places too small to show (or with an
	// unknown location). Nil means "a few": under the threshold.
	OtherVisitors *uint64 `json:"other_visitors"`
}

type Realtime struct {
	Visitors uint64                       `json:"visitors"`
	Pages    privacy.BreakdownResult[Row] `json:"pages"`
	Sources  privacy.BreakdownResult[Row] `json:"sources"`
	Devices  privacy.BreakdownResult[Row] `json:"devices"`
	Geo      GeoSnapshot                  `json:"geo"`
	At       time.Time                    `json:"at"`
}

// Online counts visitors active in the realtime window: the "online now"
// number. It's site-wide, not a segment, so no suppression applies (as for
// Realtime.Visitors).
func (e *Engine) Online(ctx context.Context, sc tenant.Scope, now time.Time) (uint64, error) {
	q := Query{From: now.Add(-RealtimeWindow), To: now.Add(time.Second)}
	where, p := q.where()
	var visitors uint64
	err := ch.For(e.conn, sc).QueryRow(ctx, `SELECT uniq(visitor_id) FROM events WHERE `+where, p).Scan(&visitors)
	return visitors, err
}

// Realtime summarizes the last few minutes.
func (e *Engine) Realtime(ctx context.Context, sc tenant.Scope, k int, now time.Time) (privacy.Safe[Realtime], error) {
	q := Query{From: now.Add(-RealtimeWindow), To: now.Add(time.Second), K: k}
	s := ch.For(e.conn, sc)
	where, p := q.where()

	var visitors uint64
	if err := s.QueryRow(ctx, `SELECT uniq(visitor_id) FROM events WHERE `+where, p).Scan(&visitors); err != nil {
		return privacy.Safe[Realtime]{}, err
	}
	pages, err := e.Breakdown(ctx, sc, q, "page", 10)
	if err != nil {
		return privacy.Safe[Realtime]{}, err
	}
	sources, err := e.Breakdown(ctx, sc, q, "source", 10)
	if err != nil {
		return privacy.Safe[Realtime]{}, err
	}
	devices, err := e.Breakdown(ctx, sc, q, "device", 5)
	if err != nil {
		return privacy.Safe[Realtime]{}, err
	}
	var geo []geoCount
	if err := s.Select(ctx, &geo, `
		SELECT country, region, uniq(visitor_id) AS visitors
		FROM events WHERE `+where+`
		GROUP BY country, region`, p); err != nil {
		return privacy.Safe[Realtime]{}, err
	}
	snap := GeoSnapshotFrom(geo, k)
	// The total visitor count is site-wide (not a segment); pages, sources and
	// geo are each already suppressed.
	rt := privacy.Join(privacy.Join(pages, sources, func(pg, src privacy.BreakdownResult[Row]) Realtime {
		return Realtime{Visitors: visitors, Pages: pg, Sources: src, At: now.UTC()}
	}), devices, func(r Realtime, d privacy.BreakdownResult[Row]) Realtime {
		r.Devices = d
		return r
	})
	return privacy.Join(rt, snap, func(r Realtime, g GeoSnapshot) Realtime {
		r.Geo = g
		return r
	}), nil
}

type geoCount struct {
	Country  string `ch:"country"`
	Region   string `ch:"region"`
	Visitors uint64 `ch:"visitors"`
}

// GeoSnapshotFrom applies the threshold to per-region counts:
//
//  1. A region is shown when it alone has at least k visitors.
//  2. The rest of a country is shown as a country bubble. If that remainder is
//     under k, the smallest shown regions are folded back into it until it
//     isn't (so region counts can't be subtracted from a known country total).
//  3. Countries still under k, and unknown locations, go to "other", which is
//     reported only if it meets k.
func GeoSnapshotFrom(counts []geoCount, k int) privacy.Safe[GeoSnapshot] {
	byCountry := map[string][]geoCount{}
	var other uint64
	for _, c := range counts {
		if c.Country == "" {
			other += c.Visitors
			continue
		}
		byCountry[c.Country] = append(byCountry[c.Country], c)
	}

	var locs []Location
	for country, regions := range byCountry {
		var shown []geoCount
		var rest uint64
		for _, r := range regions {
			if r.Region != "" && privacy.Met(r.Visitors, k) {
				shown = append(shown, r)
			} else {
				rest += r.Visitors
			}
		}
		sort.Slice(shown, func(i, j int) bool { return shown[i].Visitors > shown[j].Visitors })
		for rest > 0 && !privacy.Met(rest, k) && len(shown) > 0 {
			rest += shown[len(shown)-1].Visitors
			shown = shown[:len(shown)-1]
		}
		for _, r := range shown {
			locs = append(locs, Location{Country: country, Region: r.Region, Visitors: r.Visitors})
		}
		switch {
		case rest == 0:
		case privacy.Met(rest, k):
			locs = append(locs, Location{Country: country, Visitors: rest})
		default:
			other += rest
		}
	}
	sort.Slice(locs, func(i, j int) bool {
		if locs[i].Visitors != locs[j].Visitors {
			return locs[i].Visitors > locs[j].Visitors
		}
		return locs[i].Country+locs[i].Region < locs[j].Country+locs[j].Region
	})
	snap := GeoSnapshot{Locations: locs}
	if locs == nil {
		snap.Locations = []Location{}
	}
	if other == 0 || privacy.Met(other, k) {
		snap.OtherVisitors = &other
	}
	return privacy.Unsegmented(snap) // suppression applied above
}

// InstallStatus tells onboarding whether the script is sending data.
type InstallStatus struct {
	HasEvents   bool       `json:"has_events"`
	LastEventAt *time.Time `json:"last_event_at"`
}

func (e *Engine) InstallStatus(ctx context.Context, sc tenant.Scope) (privacy.Safe[InstallStatus], error) {
	var n uint64
	var last time.Time
	if err := ch.For(e.conn, sc).QueryRow(ctx, `
		SELECT count(), max(ts) FROM events WHERE `+ch.SiteFilter+` AND ts > now() - INTERVAL 30 DAY`, nil).
		Scan(&n, &last); err != nil {
		return privacy.Safe[InstallStatus]{}, err
	}
	st := InstallStatus{HasEvents: n > 0}
	if n > 0 {
		st.LastEventAt = &last
	}
	return privacy.Unsegmented(st), nil
}
