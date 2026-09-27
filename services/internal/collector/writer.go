package collector

import (
	"context"
	"log/slog"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

// Event is one row of the ClickHouse events table.
type Event struct {
	SiteID    uuid.UUID
	TS        time.Time
	ID        uuid.UUID
	Name      string
	VisitorID uint64
	SessionID uint64
	Pathname  string
	Props     map[string]string
	Entry
}

// Sink accepts events for storage. Add must not block the request path.
type Sink interface {
	Add(Event) bool
}

var (
	metricPending = promauto.NewGauge(prometheus.GaugeOpts{
		Name: "keen_collector_pending_events", Help: "Events buffered for insertion."})
	metricInserted = promauto.NewCounter(prometheus.CounterOpts{
		Name: "keen_collector_inserted_events_total", Help: "Events written to ClickHouse."})
	metricFlushErrors = promauto.NewCounter(prometheus.CounterOpts{
		Name: "keen_collector_flush_errors_total", Help: "Failed ClickHouse batch inserts."})
)

const (
	insertTimeout  = 30 * time.Second
	insertAttempts = 5
)

// BatchWriter buffers events and inserts them in batches. When ClickHouse is
// unavailable it retries with backoff; if the buffer fills, new events are
// dropped (and counted) rather than exhausting memory.
//
// Shutdown (cancelling Run's context) never aborts an insert: in-flight and
// buffered events are written with their own timeouts before Run returns.
type Batcher[T any] struct {
	insertFn func(context.Context, []T) error
	log      *slog.Logger
	in       chan T
	maxBatch int
	interval time.Duration
	backoff  time.Duration
	done     chan struct{}
}

// BatchWriter batches events into the events table.
type BatchWriter = Batcher[Event]

func NewBatchWriter(conn driver.Conn, log *slog.Logger, buffer, maxBatch int, interval time.Duration) *BatchWriter {
	return NewBatcher(func(ctx context.Context, batch []Event) error { return insert(ctx, conn, batch) },
		log, buffer, maxBatch, interval)
}

// NewBatcher batches rows of any type through insertFn.
func NewBatcher[T any](insertFn func(context.Context, []T) error, log *slog.Logger, buffer, maxBatch int, interval time.Duration) *Batcher[T] {
	return &Batcher[T]{insertFn: insertFn, log: log, in: make(chan T, buffer), maxBatch: maxBatch,
		interval: interval, backoff: 250 * time.Millisecond, done: make(chan struct{})}
}

func (w *Batcher[T]) Add(e T) bool {
	select {
	case w.in <- e:
		metricPending.Inc()
		return true
	default:
		metricDropped.WithLabelValues("buffer_full").Inc()
		return false
	}
}

// Run flushes until ctx is cancelled, then drains what is buffered.
func (w *Batcher[T]) Run(ctx context.Context) {
	defer close(w.done)
	tick := time.NewTicker(w.interval)
	defer tick.Stop()
	batch := make([]T, 0, w.maxBatch)
	for {
		select {
		case e := <-w.in:
			batch = append(batch, e)
			if len(batch) >= w.maxBatch {
				batch = w.flush(batch)
			}
		case <-tick.C:
			batch = w.flush(batch)
		case <-ctx.Done():
			for {
				select {
				case e := <-w.in:
					batch = append(batch, e)
					if len(batch) >= w.maxBatch {
						batch = w.flush(batch)
					}
					continue
				default:
				}
				break
			}
			w.flush(batch)
			return
		}
	}
}

// Wait blocks until Run has drained after cancellation.
func (w *Batcher[T]) Wait() { <-w.done }

// flush inserts batch, retrying with backoff. It returns the slice to reuse.
func (w *Batcher[T]) flush(batch []T) []T {
	if len(batch) == 0 {
		return batch
	}
	backoff := w.backoff
	for attempt := 1; ; attempt++ {
		ctx, cancel := context.WithTimeout(context.Background(), insertTimeout)
		err := w.insertFn(ctx, batch)
		cancel()
		if err == nil {
			metricInserted.Add(float64(len(batch)))
			metricPending.Sub(float64(len(batch)))
			return batch[:0]
		}
		metricFlushErrors.Inc()
		w.log.Error("insert events", "attempt", attempt, "events", len(batch), "err", err)
		if attempt == insertAttempts {
			metricDropped.WithLabelValues("insert_failed").Add(float64(len(batch)))
			metricPending.Sub(float64(len(batch)))
			return batch[:0]
		}
		time.Sleep(backoff)
		backoff *= 2
	}
}

func insert(ctx context.Context, conn driver.Conn, batch []Event) error {
	b, err := conn.PrepareBatch(ctx, `INSERT INTO events (site_id, ts, event_id, name, visitor_id, session_id, pathname, props,
		source, medium, campaign, referrer_domain, landing_page, country, region, device_type, browser, os)`)
	if err != nil {
		return err
	}
	for _, e := range batch {
		props := e.Props
		if props == nil {
			props = map[string]string{}
		}
		if err := b.Append(e.SiteID, e.TS, e.ID, e.Name, e.VisitorID, e.SessionID, e.Pathname, props,
			e.Source, e.Medium, e.Campaign, e.Referrer, e.LandingPage, e.Country, e.Region, e.Device, e.Browser, e.OS); err != nil {
			return err
		}
	}
	return b.Send()
}
