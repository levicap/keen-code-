package httpx

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/prometheus/client_golang/prometheus"
)

func TestMeasureUsesRoutePatternAndPreservesStreaming(t *testing.T) {
	h := Measure("/sites/{siteID}/metrics-test", http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusAccepted)
		if err := http.NewResponseController(w).Flush(); err != nil {
			t.Errorf("flush: %v", err)
		}
	}))
	r := httptest.NewRecorder()
	h.ServeHTTP(r, httptest.NewRequest("GET", "/sites/private-site-id/metrics-test?key=secret", nil))
	if r.Code != http.StatusAccepted {
		t.Fatalf("status = %d", r.Code)
	}
	families, err := prometheus.DefaultGatherer.Gather()
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, family := range families {
		if family.GetName() != "keen_api_request_duration_seconds" {
			continue
		}
		for _, metric := range family.Metric {
			for _, label := range metric.Label {
				if label.GetValue() == "private-site-id" || label.GetValue() == "secret" {
					t.Fatal("sensitive metric label")
				}
				if label.GetName() == "route" && label.GetValue() == "/sites/{siteID}/metrics-test" {
					found = metric.GetHistogram().GetSampleCount() > 0
				}
			}
		}
	}
	if !found {
		t.Fatal("route duration was not recorded")
	}
}
