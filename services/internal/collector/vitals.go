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

// Vitals is one page load's Core Web Vitals (a row of web_vitals).
type Vitals struct {
	SiteID                   uuid.UUID
	TS                       time.Time
	SessionID                uint64
	Pathname                 string
	Device, Country          string
	LCP, INP, CLS, FCP, TTFB *float32
}

type VitalsSink interface {
	Add(Vitals) bool
}

// NewVitalsWriter batches vitals into ClickHouse.
func NewVitalsWriter(conn driver.Conn, log *slog.Logger, buffer, maxBatch int, interval time.Duration) *Batcher[Vitals] {
	return NewBatcher(func(ctx context.Context, batch []Vitals) error {
		b, err := conn.PrepareBatch(ctx, `INSERT INTO web_vitals (site_id, ts, session_id, pathname, device_type,
			country, lcp, inp, cls, fcp, ttfb)`)
		if err != nil {
			return err
		}
		for _, v := range batch {
			if err := b.Append(v.SiteID, v.TS, v.SessionID, v.Pathname, v.Device, v.Country,
				v.LCP, v.INP, v.CLS, v.FCP, v.TTFB); err != nil {
				return err
			}
		}
		return b.Send()
	}, log, buffer, maxBatch, interval)
}

// metric validates a reported value: finite and within [0, max]. Values are
// rounded (ms to whole milliseconds, CLS to 4 decimals).
func metric(v *float64, max float64, decimals int) *float32 {
	if v == nil || math.IsNaN(*v) || math.IsInf(*v, 0) || *v < 0 || *v > max {
		return nil
	}
	p := math.Pow10(decimals)
	f := float32(math.Round(*v*p) / p)
	return &f
}

func (h *Handler) vitals(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	res, ok := h.resolve(w, r)
	if !ok {
		return
	}
	if !res.site.VitalsEnabled || h.Vitals == nil {
		drop(w, "vitals_disabled")
		return
	}
	const maxMs = 120_000
	p := res.p
	v := Vitals{
		SiteID: res.site.ID, TS: res.now, SessionID: res.sess.ID, Pathname: res.path,
		Device: res.sess.Entry.Device, Country: res.sess.Entry.Country,
		LCP: metric(p.LCP, maxMs, 0), INP: metric(p.INP, maxMs, 0), CLS: metric(p.CLS, 100, 4),
		FCP: metric(p.FCP, maxMs, 0), TTFB: metric(p.TTFB, maxMs, 0),
	}
	if v.LCP == nil && v.INP == nil && v.CLS == nil && v.FCP == nil && v.TTFB == nil {
		drop(w, "invalid_vitals")
		return
	}
	if !h.Vitals.Add(v) {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusAccepted)
}
