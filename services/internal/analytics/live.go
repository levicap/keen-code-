package analytics

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"strconv"
	"time"

	"keen/internal/ch"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// LiveVisit is one visit active in the realtime window. It describes a
// single person's current visit, so it is only ever served to site members
// whose site has small-group hiding turned off (minimum group size 1), and
// never on public dashboards.
type LiveVisit struct {
	// Key is a stable, opaque code for this visit (a hash of the random
	// session ID), used to name it; it changes with every new visit.
	Key       string    `json:"key"`
	Country   string    `json:"country"`
	Region    string    `json:"region"`
	Device    string    `json:"device"`
	Page      string    `json:"page"`   // the page viewed most recently
	Source    string    `json:"source"` // how the visit arrived
	Pageviews uint64    `json:"pageviews"`
	Started   time.Time `json:"started"`
	LastSeen  time.Time `json:"last_seen"`
}

type liveRow struct {
	Session   uint64    `ch:"session_id"`
	Country   string    `ch:"country"`
	Region    string    `ch:"region"`
	Device    string    `ch:"device"`
	Page      string    `ch:"page"`
	Source    string    `ch:"source"`
	Pageviews uint64    `ch:"pageviews"`
	Started   time.Time `ch:"started"`
	LastSeen  time.Time `ch:"last_seen"`
}

const liveMaxVisits = 50

// LiveVisits lists visits active in the last RealtimeWindow, most recent
// first. Callers must check the site has opted out of small-group hiding.
func (e *Engine) LiveVisits(ctx context.Context, sc tenant.Scope, now time.Time) (privacy.Safe[[]LiveVisit], error) {
	q := Query{From: now.Add(-RealtimeWindow), To: now.Add(time.Second)}
	where, p := q.where()
	var rows []liveRow
	if err := ch.For(e.conn, sc).Select(ctx, &rows, `
		SELECT session_id,
			any(country) AS country, any(region) AS region, any(device_type) AS device,
			argMax(pathname, ts) AS page, any(if(source = '', 'Direct', source)) AS source,
			countIf(name = 'pageview') AS pageviews, min(ts) AS started, max(ts) AS last_seen
		FROM events WHERE `+where+`
		GROUP BY session_id ORDER BY last_seen DESC LIMIT `+strconv.Itoa(liveMaxVisits), p); err != nil {
		return privacy.Safe[[]LiveVisit]{}, err
	}
	out := make([]LiveVisit, len(rows))
	for i, r := range rows {
		out[i] = LiveVisit{Key: visitKey(sc, r.Session), Country: r.Country, Region: r.Region, Device: r.Device, Page: r.Page,
			Source: r.Source, Pageviews: r.Pageviews, Started: r.Started.UTC(), LastSeen: r.LastSeen.UTC()}
	}
	return privacy.OptedOut(out), nil
}

func visitKey(sc tenant.Scope, session uint64) string {
	var b [8]byte
	binary.BigEndian.PutUint64(b[:], session)
	h := sha256.Sum256(append([]byte(sc.SiteID.String()), b[:]...))
	return hex.EncodeToString(h[:6])
}
