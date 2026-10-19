package searchconsole

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestMemoCoalescesAndBounds(t *testing.T) {
	var cache memo[int]
	var calls atomic.Int64
	start, release := make(chan struct{}), make(chan struct{})
	loader := func(context.Context) (int, time.Time, error) {
		if calls.Add(1) == 1 {
			close(start)
		}
		<-release
		return 42, time.Now().Add(time.Hour), nil
	}
	var wg sync.WaitGroup
	for range 20 {
		wg.Go(func() {
			v, err := cache.get(context.Background(), "site|query", "report", 2, loader)
			if err != nil || v != 42 {
				t.Errorf("get = %d, %v", v, err)
			}
		})
	}
	<-start
	close(release)
	wg.Wait()
	if calls.Load() != 1 {
		t.Fatalf("loads = %d, want 1", calls.Load())
	}
	for i := range 10 {
		_, err := cache.get(context.Background(), fmt.Sprint(i), "report", 2, loader)
		if err != nil {
			t.Fatal(err)
		}
	}
	if len(cache.entries) != 2 {
		t.Fatalf("cache size = %d", len(cache.entries))
	}
}

func TestMemoCancellationDoesNotCancelSharedLoad(t *testing.T) {
	var cache memo[int]
	started, release := make(chan struct{}), make(chan struct{})
	loader := func(ctx context.Context) (int, time.Time, error) {
		close(started)
		<-release
		return 42, time.Now().Add(time.Hour), ctx.Err()
	}
	ctx, cancel := context.WithCancel(context.Background())
	result := make(chan error, 1)
	go func() { _, err := cache.get(ctx, "key", "token", 2, loader); result <- err }()
	<-started
	cancel()
	if err := <-result; !errors.Is(err, context.Canceled) {
		t.Fatalf("cancel = %v", err)
	}
	close(release)
	v, err := cache.get(context.Background(), "key", "token", 2, loader)
	if err != nil || v != 42 {
		t.Fatalf("shared result = %d, %v", v, err)
	}
}

func TestMemoInvalidationBlocksStalePublish(t *testing.T) {
	var cache memo[int]
	started, release := make(chan struct{}), make(chan struct{})
	result := make(chan error, 1)
	go func() {
		_, err := cache.get(context.Background(), "site|grant", "token", 2, func(context.Context) (int, time.Time, error) {
			close(started)
			<-release
			return 1, time.Now().Add(time.Hour), nil
		})
		result <- err
	}()
	<-started
	cache.invalidate(func(string) bool { return true })
	close(release)
	if err := <-result; !errors.Is(err, errCacheInvalidated) {
		t.Fatalf("old result = %v", err)
	}
	if len(cache.entries) != 0 {
		t.Fatal("stale result repopulated cache")
	}
}

func TestMemoExpiredValuesAndErrorsAreNotReused(t *testing.T) {
	var cache memo[int]
	for _, loadErr := range []error{nil, errors.New("upstream down")} {
		calls := 0
		for range 2 {
			_, _ = cache.get(context.Background(), "key", "report", 2, func(context.Context) (int, time.Time, error) {
				calls++
				return 1, time.Now().Add(-time.Second), loadErr
			})
		}
		if calls != 2 {
			t.Fatalf("loads = %d, want 2", calls)
		}
	}
}

func TestMemoLimitsInflightLoads(t *testing.T) {
	var cache memo[int]
	var wg sync.WaitGroup
	started := make(chan struct{}, 32)
	release := make(chan struct{})
	for i := range 32 {
		wg.Go(func() {
			_, err := cache.get(context.Background(), fmt.Sprint(i), "report", 64, func(context.Context) (int, time.Time, error) {
				started <- struct{}{}
				<-release
				return 1, time.Now().Add(time.Hour), nil
			})
			if err != nil {
				t.Errorf("load = %v", err)
			}
		})
	}
	for range 32 {
		<-started
	}
	_, err := cache.get(context.Background(), "overflow", "report", 64, nil)
	if !errors.Is(err, errCacheBusy) {
		t.Errorf("overflow = %v", err)
	}
	close(release)
	wg.Wait()
}

func TestGrantKeysSeparateSitesAndReconnections(t *testing.T) {
	site := uuid.New()
	if grantKey(site, "first") == grantKey(site, "second") {
		t.Fatal("grant collision")
	}
	if grantKey(site, "first") == grantKey(uuid.New(), "first") {
		t.Fatal("site collision")
	}
}
