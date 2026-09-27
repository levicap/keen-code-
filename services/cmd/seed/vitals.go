package main

import (
	"math"
	"math/rand/v2"
	"strings"
	"time"

	"github.com/google/uuid"
)

// lognormal returns median × e^(σ·N(0,1)).
func lognormal(median, sigma float64) float64 {
	return median * math.Exp(sigma*rand.NormFloat64())
}

// syntheticVitals produces plausible Core Web Vitals for one page load:
// mobile and blog pages are slower, so the dashboard has something to show.
func syntheticVitals(siteID uuid.UUID, ts time.Time, session uint64, page, device, country string) []any {
	lcpMedian := map[string]float64{"desktop": 1500, "tablet": 2000, "mobile": 2600}[device]
	if lcpMedian == 0 {
		lcpMedian = 1800
	}
	switch {
	case strings.HasPrefix(page, "/blog"):
		lcpMedian *= 1.6
	case strings.HasPrefix(page, "/docs"):
		lcpMedian *= 1.2
	case page == "/pricing":
		lcpMedian *= 1.1
	}
	lcp := float32(math.Round(lognormal(lcpMedian, 0.45)))
	fcp := float32(math.Round(float64(lcp) * (0.45 + 0.2*rand.Float64())))
	ttfbMedian := 180.0
	if device == "mobile" {
		ttfbMedian = 270
	}
	ttfb := float32(math.Round(lognormal(ttfbMedian, 0.5)))
	clsMedian := 0.03
	if strings.HasPrefix(page, "/blog") {
		clsMedian = 0.15
	}
	cls := float32(math.Round(lognormal(clsMedian, 0.9)*10000) / 10000)
	var inp *float32
	if rand.Float64() < 0.8 { // not every page load has an interaction
		inpMedian := 110.0
		if device == "mobile" {
			inpMedian = 200
		}
		v := float32(math.Round(lognormal(inpMedian, 0.5)))
		inp = &v
	}
	return []any{siteID, ts.Add(2 * time.Second), session, page, device, country, &lcp, inp, &cls, &fcp, &ttfb}
}

// lcpConversionFactor makes slow landings convert less, as in real sites.
func lcpConversionFactor(lcp float32) float64 {
	switch {
	case lcp <= 2500:
		return 1.2
	case lcp <= 4000:
		return 0.85
	default:
		return 0.5
	}
}
