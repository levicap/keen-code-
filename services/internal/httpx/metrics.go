package httpx

import (
	"net/http"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

var requestDuration = promauto.NewHistogramVec(prometheus.HistogramOpts{
	Name:    "keen_api_request_duration_seconds",
	Help:    "API latency by registered route, method and status; no URL parameters, identifiers or credentials.",
	Buckets: []float64{.005, .01, .025, .05, .1, .25, .5, 1, 2.5, 5, 10, 30, 60},
}, []string{"route", "method", "code"})

// Measure uses a server-defined pattern, never the incoming URL. The Prometheus
// delegator preserves streaming, flushing and other ResponseWriter interfaces.
func Measure(pattern string, next http.Handler) http.Handler {
	return promhttp.InstrumentHandlerDuration(requestDuration.MustCurryWith(prometheus.Labels{"route": pattern}), next)
}
