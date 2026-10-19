package searchconsole

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
)

// A cold page can issue several requests together. Track the number of actual
// token refreshes as well as latency; all traffic stays on a fake local Google.
func BenchmarkAccessTokenBurst(b *testing.B) {
	var calls atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		time.Sleep(10 * time.Millisecond)
		_, _ = w.Write([]byte(`{"access_token":"test-token","expires_in":3600}`))
	}))
	defer srv.Close()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		svc := &Service{Client: &Client{TokenURL: srv.URL, HTTP: srv.Client()}}
		site := uuid.New()
		var wg sync.WaitGroup
		for range 20 {
			wg.Go(func() {
				if _, err := svc.Access(context.Background(), site, "test-refresh"); err != nil {
					b.Error(err)
				}
			})
		}
		wg.Wait()
	}
	b.ReportMetric(float64(calls.Load())/float64(b.N), "refreshes/burst")
}
