package searchconsole

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var cacheRequests = promauto.NewCounterVec(prometheus.CounterOpts{
	Name: "keen_search_console_cache_requests_total",
	Help: "Search Console cache hits, loads and coalesced requests; never labelled with site IDs or secrets.",
}, []string{"cache", "result"})

var errCacheBusy = errors.New("search console: too many concurrent upstream requests")
var errCacheInvalidated = errors.New("search console: connection changed; retry the request")

type cacheEntry[V any] struct {
	value   V
	expires time.Time
}

type flight[V any] struct {
	done        chan struct{}
	value       V
	err         error
	invalidated bool
}

// memo bounds retained entries and concurrent upstream loads. Callers sharing a
// key share one load, but may cancel their own wait independently. Invalidating
// a connection also prevents an older in-flight response from repopulating it.
type memo[V any] struct {
	mu      sync.Mutex
	entries map[string]cacheEntry[V]
	pending map[string]*flight[V]
	active  int
}

func (m *memo[V]) get(ctx context.Context, key, name string, limit int, load func(context.Context) (V, time.Time, error)) (V, error) {
	var zero V
	if err := ctx.Err(); err != nil {
		return zero, err
	}
	m.mu.Lock()
	if entry, ok := m.entries[key]; ok && time.Now().Before(entry.expires) {
		m.mu.Unlock()
		cacheRequests.WithLabelValues(name, "hit").Inc()
		return entry.value, nil
	}
	f, exists := m.pending[key]
	if !exists {
		if m.active >= 32 {
			m.mu.Unlock()
			return zero, errCacheBusy
		}
		if m.pending == nil {
			m.pending = make(map[string]*flight[V])
		}
		f = &flight[V]{done: make(chan struct{})}
		m.pending[key] = f
		m.active++
		go func() {
			// A disconnected browser must not cancel a refresh used by others.
			loadCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 35*time.Second)
			defer cancel()
			value, expires, err := load(loadCtx)
			m.mu.Lock()
			defer m.mu.Unlock()
			m.active--
			if m.pending[key] == f {
				delete(m.pending, key)
			}
			if f.invalidated {
				err = errCacheInvalidated
			}
			if err == nil && time.Now().Before(expires) {
				if m.entries == nil {
					m.entries = make(map[string]cacheEntry[V])
				}
				// Remove expired entries, then evict the soonest-expiring entry.
				var oldest string
				var earliest time.Time
				for k, entry := range m.entries {
					if !time.Now().Before(entry.expires) {
						delete(m.entries, k)
						continue
					}
					if earliest.IsZero() || entry.expires.Before(earliest) {
						oldest, earliest = k, entry.expires
					}
				}
				if len(m.entries) >= limit {
					delete(m.entries, oldest)
				}
				m.entries[key] = cacheEntry[V]{value: value, expires: expires}
			}
			f.value, f.err = value, err
			close(f.done)
		}()
	}
	m.mu.Unlock()
	if exists {
		cacheRequests.WithLabelValues(name, "shared").Inc()
	} else {
		cacheRequests.WithLabelValues(name, "load").Inc()
	}
	select {
	case <-ctx.Done():
		return zero, ctx.Err()
	case <-f.done:
		return f.value, f.err
	}
}

func (m *memo[V]) invalidate(matches func(string) bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for key := range m.entries {
		if matches(key) {
			delete(m.entries, key)
		}
	}
	for key, f := range m.pending {
		if matches(key) {
			f.invalidated = true
			delete(m.pending, key)
		}
	}
}
