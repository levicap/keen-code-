package collector

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"sync"
	"testing"
	"time"
)

type recordingInserter struct {
	mu       sync.Mutex
	inserted int
	failures int // fail this many calls first
	delay    time.Duration
}

func (r *recordingInserter) insert(ctx context.Context, batch []Event) error {
	time.Sleep(r.delay)
	if err := ctx.Err(); err != nil {
		return err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.failures > 0 {
		r.failures--
		return errors.New("clickhouse unavailable")
	}
	r.inserted += len(batch)
	return nil
}

func quietLog() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

func TestShutdownDuringFlushLosesNothing(t *testing.T) {
	ins := &recordingInserter{delay: 50 * time.Millisecond}
	w := NewBatcher(ins.insert, quietLog(), 10_000, 100, time.Hour)
	ctx, cancel := context.WithCancel(context.Background())
	go w.Run(ctx)
	for range 1_050 {
		if !w.Add(Event{}) {
			t.Fatal("buffer unexpectedly full")
		}
	}
	// Cancel while full batches are being inserted.
	time.Sleep(10 * time.Millisecond)
	cancel()
	w.Wait()
	if ins.inserted != 1_050 {
		t.Fatalf("inserted %d events, want 1050", ins.inserted)
	}
}

func TestFlushRetriesTransientErrors(t *testing.T) {
	ins := &recordingInserter{failures: 2}
	w := NewBatcher(ins.insert, quietLog(), 100, 10, time.Hour)
	w.backoff = time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	go w.Run(ctx)
	for range 5 {
		w.Add(Event{})
	}
	cancel()
	w.Wait()
	if ins.inserted != 5 {
		t.Fatalf("inserted %d events after retries, want 5", ins.inserted)
	}
}
