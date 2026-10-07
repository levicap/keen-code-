package analytics

import (
	"context"
	"time"

	"github.com/google/uuid"
)

// PlatformActivity is Keen Analytics' own usage across every site, for the
// platform admin page: how much traffic the collector receives, and how many
// sites send it. Counts only; no visitor-level data.
type PlatformActivity struct {
	ActiveSites7d uint64      `json:"active_sites_7d"`
	Events7d      uint64      `json:"events_7d"`
	Pageviews7d   uint64      `json:"pageviews_7d"`
	Days          []DayEvents `json:"days"`
	TopSites      []SiteCount `json:"top_sites"`
}

type DayEvents struct {
	Day    string `json:"day"`
	Events uint64 `json:"events"`
	Sites  uint64 `json:"sites"`
}

type SiteCount struct {
	SiteID uuid.UUID `ch:"site_id" json:"site_id"`
	Events uint64    `ch:"events" json:"events"`
}

// Platform reads activity across all sites. It is the one query that is not
// bound to a site (ch.For): callers must check the user is a platform admin.
func (e *Engine) Platform(ctx context.Context, now time.Time) (PlatformActivity, error) {
	var out PlatformActivity
	week := now.Add(-7 * 24 * time.Hour)
	if err := e.conn.QueryRow(ctx, `
		SELECT uniq(site_id), count(), countIf(name = 'pageview')
		FROM events WHERE ts >= ?`, week).Scan(&out.ActiveSites7d, &out.Events7d, &out.Pageviews7d); err != nil {
		return out, err
	}
	var days []struct {
		Day    time.Time `ch:"day"`
		Events uint64    `ch:"events"`
		Sites  uint64    `ch:"sites"`
	}
	if err := e.conn.Select(ctx, &days, `
		SELECT toDate(ts) AS day, count() AS events, uniq(site_id) AS sites
		FROM events WHERE ts >= ? GROUP BY day ORDER BY day`, now.AddDate(0, 0, -30)); err != nil {
		return out, err
	}
	for _, d := range days {
		out.Days = append(out.Days, DayEvents{Day: d.Day.Format(time.DateOnly), Events: d.Events, Sites: d.Sites})
	}
	if err := e.conn.Select(ctx, &out.TopSites, `
		SELECT site_id, count() AS events FROM events WHERE ts >= ?
		GROUP BY site_id ORDER BY events DESC LIMIT 10`, week); err != nil {
		return out, err
	}
	return out, nil
}
