package ratelimit

import (
	"testing"
	"time"
)

func TestMemoryBurstAndRefill(t *testing.T) {
	now := time.Unix(0, 0)
	m := &Memory{buckets: map[string]*bucket{}, rate: 1, burst: 3, now: func() time.Time { return now }}

	for i := range 3 {
		if !m.Allow("k") {
			t.Fatalf("request %d within burst was rejected", i)
		}
	}
	if m.Allow("k") {
		t.Fatal("request beyond burst was allowed")
	}
	if !m.Allow("other") {
		t.Fatal("keys must be independent")
	}
	now = now.Add(time.Second)
	if !m.Allow("k") {
		t.Fatal("bucket did not refill")
	}
}

func TestKeyHasherIsDeterministicPerProcess(t *testing.T) {
	h := NewKeyHasher()
	if h.Hash("1.2.3.4") != h.Hash("1.2.3.4") {
		t.Fatal("hash not deterministic")
	}
	if h.Hash("1.2.3.4") == h.Hash("1.2.3.5") {
		t.Fatal("different inputs collided")
	}
	if NewKeyHasher().Hash("1.2.3.4") == h.Hash("1.2.3.4") {
		t.Fatal("hashes must differ across hasher instances")
	}
}
