// Package identity derives site-scoped anonymous visitor identifiers.
//
// Cookieless mode (default):
//
//	visitor_id = first 8 bytes of HMAC-SHA256(daily_salt, site_id ‖ ip ‖ user_agent)
//
// The IP address and user agent are used in memory only. The salt is random
// per UTC day and destroyed after 48 hours, so an identifier can't be
// recomputed from an IP afterwards, doesn't survive across days, and differs
// between sites for the same browser because site_id is part of the input.
//
// First-party mode (opt-in per site): the tracker keeps a random ID in the
// site's own localStorage; the collector stores only
// HMAC-SHA256(site_key, id), so the stored value has no meaning outside the site.
package identity

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// SaltRetention is how long a day's salt is kept after that day ends.
const SaltRetention = 48 * time.Hour

func day(t time.Time) time.Time {
	y, m, d := t.UTC().Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// Salts provides the salt for a UTC day, creating it on first use. Salts are
// shared through Postgres so every collector instance hashes identically.
type Salts struct {
	pool  *pgxpool.Pool
	mu    sync.Mutex
	cache map[time.Time][]byte
}

func NewSalts(pool *pgxpool.Pool) *Salts {
	return &Salts{pool: pool, cache: map[time.Time][]byte{}}
}

func (s *Salts) For(ctx context.Context, t time.Time) ([]byte, error) {
	d := day(t)
	s.mu.Lock()
	defer s.mu.Unlock()
	if salt, ok := s.cache[d]; ok {
		return salt, nil
	}
	fresh := make([]byte, 32)
	if _, err := rand.Read(fresh); err != nil {
		return nil, err
	}
	var salt []byte
	err := s.pool.QueryRow(ctx, `
		WITH ins AS (
			INSERT INTO salts (day, salt) VALUES ($1, $2) ON CONFLICT (day) DO NOTHING RETURNING salt
		)
		SELECT salt FROM ins UNION ALL SELECT salt FROM salts WHERE day = $1 LIMIT 1`, d, fresh).Scan(&salt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("identity: salt for %s unavailable", d.Format(time.DateOnly))
	}
	if err != nil {
		return nil, err
	}
	for k := range s.cache {
		if k.Before(d.Add(-24 * time.Hour)) {
			delete(s.cache, k)
		}
	}
	s.cache[d] = salt
	return salt, nil
}

// Purge destroys salts older than SaltRetention, in memory and in Postgres.
func (s *Salts) Purge(ctx context.Context, now time.Time) (int64, error) {
	cutoff := day(now.Add(-SaltRetention))
	s.mu.Lock()
	for k := range s.cache {
		if k.Before(cutoff) {
			delete(s.cache, k)
		}
	}
	s.mu.Unlock()
	tag, err := s.pool.Exec(ctx, `DELETE FROM salts WHERE day < $1`, cutoff)
	return tag.RowsAffected(), err
}

// Cookieless computes the daily visitor hash. ip and userAgent must not be
// retained by the caller.
func Cookieless(salt []byte, siteID uuid.UUID, ip, userAgent string) uint64 {
	mac := hmac.New(sha256.New, salt)
	mac.Write(siteID[:])
	mac.Write([]byte{0})
	mac.Write([]byte(ip))
	mac.Write([]byte{0})
	mac.Write([]byte(userAgent))
	return binary.BigEndian.Uint64(mac.Sum(nil)[:8])
}

// FirstParty maps the tracker's random localStorage ID to a site-scoped value.
func FirstParty(siteKey []byte, clientID string) uint64 {
	mac := hmac.New(sha256.New, siteKey)
	mac.Write([]byte("visitor:"))
	mac.Write([]byte(clientID))
	return binary.BigEndian.Uint64(mac.Sum(nil)[:8])
}

// ValidClientID accepts the tracker's ID format: 16 to 64 URL-safe characters.
func ValidClientID(id string) bool {
	if len(id) < 16 || len(id) > 64 {
		return false
	}
	for _, r := range id {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_') {
			return false
		}
	}
	return true
}
