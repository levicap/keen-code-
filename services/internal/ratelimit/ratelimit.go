// Package ratelimit provides in-memory token-bucket rate limiting.
//
// Keys are opaque strings. Callers that limit by client address must pass a
// keyed hash of the address (see KeyHasher), never the raw IP, so limiter
// state contains no personal data. The Limiter interface lets a shared store
// (e.g. Redis) replace this implementation when running several instances.
package ratelimit

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"sync"
	"time"
)

type Limiter interface {
	Allow(key string) bool
}

type bucket struct {
	tokens float64
	last   time.Time
}

// Memory is a token bucket per key: `burst` tokens, refilled at `rate` per second.
type Memory struct {
	mu      sync.Mutex
	buckets map[string]*bucket
	rate    float64
	burst   float64
	now     func() time.Time
}

func NewMemory(perMinute int, burst int) *Memory {
	m := &Memory{
		buckets: make(map[string]*bucket),
		rate:    float64(perMinute) / 60,
		burst:   float64(burst),
		now:     time.Now,
	}
	go m.sweep()
	return m
}

func (m *Memory) Allow(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.now()
	b, ok := m.buckets[key]
	if !ok {
		m.buckets[key] = &bucket{tokens: m.burst - 1, last: now}
		return true
	}
	b.tokens = min(m.burst, b.tokens+now.Sub(b.last).Seconds()*m.rate)
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// sweep drops buckets that have fully refilled, bounding memory.
func (m *Memory) sweep() {
	full := time.Duration(m.burst/m.rate*float64(time.Second)) + time.Minute
	for range time.Tick(time.Minute) {
		m.mu.Lock()
		cutoff := m.now().Add(-full)
		for k, b := range m.buckets {
			if b.last.Before(cutoff) {
				delete(m.buckets, k)
			}
		}
		m.mu.Unlock()
	}
}

// KeyHasher turns client addresses into limiter keys with a process-local
// random key, so the keys cannot be reversed or correlated across restarts.
type KeyHasher struct{ key []byte }

func NewKeyHasher() *KeyHasher {
	k := make([]byte, 32)
	_, _ = rand.Read(k)
	return &KeyHasher{key: k}
}

func (h *KeyHasher) Hash(parts ...string) string {
	mac := hmac.New(sha256.New, h.key)
	for _, p := range parts {
		mac.Write([]byte(p))
		mac.Write([]byte{0})
	}
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil)[:16])
}
