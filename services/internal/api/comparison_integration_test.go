//go:build integration

package api_test

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestRevenueSelectedComparison(t *testing.T) {
	e := newEnv(t)
	u := e.signup("comparison@example.com")
	site := u.createSite("comparison.example")
	id := uuid.MustParse(site["id"].(string))
	base := "/api/v1/sites/" + id.String()
	u.must(http.StatusOK, "PATCH", base, map[string]any{"timezone": "UTC"})
	today := time.Now().UTC().Truncate(24 * time.Hour)
	batch, err := e.ch.PrepareBatch(context.Background(), `INSERT INTO revenue_events (site_id, ts, stripe_object_id, type, amount_minor, currency, customer_ref, subscription_ref, product_id, product_name, version)`)
	if err != nil {
		t.Fatal(err)
	}
	for days, amount := range map[int]int64{0: 100, 1: 200, 7: 300} {
		at := today.AddDate(0, 0, -days).Add(10 * time.Hour)
		for n := range 6 {
			ref := fmt.Sprintf("demo-%d-%d", days, n)
			if err := batch.Append(id, at, ref, "payment", amount, "EUR", ref, "", "", "", uint64(1)); err != nil {
				t.Fatal(err)
			}
		}
		seedVisits(t, e, id, 6+days, visit{at: at, pages: []string{"/"}, source: "Google"})
	}
	if err := batch.Send(); err != nil {
		t.Fatal(err)
	}
	normal := u.must(http.StatusOK, "GET", base+"/stats/revenue?period=today", nil).Body
	if num(t, normal["previous"].(map[string]any), "revenue") != 1200 {
		t.Fatalf("legacy previous period: %v", normal)
	}
	day := today.AddDate(0, 0, -7).Format(time.DateOnly)
	selected := "&compare=custom&compare_from=" + day + "&compare_to=" + day
	r := u.must(http.StatusOK, "GET", base+"/stats/revenue?period=today"+selected, nil).Body
	prev := r["previous"].(map[string]any)
	if num(t, r["current"].(map[string]any), "revenue") != 600 || num(t, prev, "revenue") != 1800 || num(t, prev, "visitors") != 13 {
		t.Fatalf("custom comparison or denominator ignored: %v", r)
	}
	info := r["compare"].(map[string]any)
	if info["mode"] != "custom" || info["from"] != day || info["to"] != day || info["available"] != true {
		t.Fatalf("comparison dates missing: %v", info)
	}

	// Period A and B are independently selected, not relative presets. Filters
	// must apply to both, including when the two periods have different lengths.
	yesterday := today.AddDate(0, 0, -1).Format(time.DateOnly)
	primary := "?period=custom&from=" + yesterday + "&to=" + yesterday
	r = u.must(http.StatusOK, "GET", base+"/stats/revenue"+primary+selected, nil).Body
	if num(t, r["current"].(map[string]any), "revenue") != 1200 || num(t, r["previous"].(map[string]any), "revenue") != 1800 {
		t.Fatalf("independent revenue periods ignored: %v", r)
	}
	primary = "?period=custom&from=" + yesterday + "&to=" + today.Format(time.DateOnly)
	r = u.must(http.StatusOK, "GET", base+"/stats/overview"+primary+selected+"&f.source=Google", nil).Body
	if num(t, r["current"].(map[string]any), "visitors") != 13 || num(t, r["previous"].(map[string]any), "visitors") != 13 {
		t.Fatalf("independent traffic periods ignored: %v", r)
	}
	r = u.must(http.StatusOK, "GET", base+"/stats/overview"+primary+selected+"&f.source=Direct", nil).Body
	current, previous := r["current"].(map[string]any), r["previous"].(map[string]any)
	if current["suppressed"] != true || current["visitors"] != nil || previous["suppressed"] != true || previous["visitors"] != nil {
		t.Fatalf("filters did not apply to both periods: %v", r)
	}
	u.must(http.StatusBadRequest, "GET", base+"/stats/revenue?period=today&compare=custom", nil)
}
