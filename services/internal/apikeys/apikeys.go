// Package apikeys manages site-scoped API keys for server-side event
// ingestion. Keys are shown once; only a peppered HMAC is stored.
package apikeys

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/audit"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// Prefix marks Keen Analytics keys, so secret scanners and people can recognise them.
const Prefix = "keen_sk_"

const maxKeysPerSite = 20

var enc = base32.NewEncoding("abcdefghijklmnopqrstuvwxyz234567").WithPadding(base32.NoPadding)

// Pepper derives the HMAC key for API keys from the master key, so a
// database leak alone does not allow checking guessed keys.
func Pepper(masterKey []byte) []byte {
	m := hmac.New(sha256.New, masterKey)
	m.Write([]byte("keen api key pepper v1"))
	return m.Sum(nil)
}

// Hash returns the stored form of a key.
func Hash(pepper []byte, key string) []byte {
	m := hmac.New(sha256.New, pepper)
	m.Write([]byte(key))
	return m.Sum(nil)
}

// LooksLikeKey is a cheap syntax check before hashing.
func LooksLikeKey(key string) bool {
	if !strings.HasPrefix(key, Prefix) || len(key) != len(Prefix)+52 {
		return false
	}
	_, err := enc.DecodeString(key[len(Prefix):])
	return err == nil
}

type Key struct {
	ID         uuid.UUID  `json:"id"`
	Name       string     `json:"name"`
	Scope      string     `json:"scope"`
	Prefix     string     `json:"prefix"` // first characters, to tell keys apart
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at"`
}

type Service struct {
	Pool   *pgxpool.Pool
	Pepper []byte
}

var errTooMany = httpx.NewError(http.StatusConflict, "too_many_keys", "A site can have at most 20 API keys. Revoke one first.")

// Create makes a key and returns it with its plaintext, which is never
// retrievable again.
func (s *Service) Create(ctx context.Context, sc tenant.Scope, name string) (Key, string, error) {
	return s.CreateScoped(ctx, sc, name, "site")
}

// CreateScoped issues ingestion-only keys without analytics read access.
func (s *Service) CreateScoped(ctx context.Context, sc tenant.Scope, name, scope string) (Key, string, error) {
	if scope == "" {
		scope = "site"
	}
	if scope != "site" && scope != "crawler_ingest" {
		return Key{}, "", httpx.Invalid(map[string]string{"scope": "Choose site or crawler_ingest."})
	}
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > 60 {
		return Key{}, "", httpx.Invalid(map[string]string{"name": "Give the key a name of up to 60 characters, e.g. “Backend”."})
	}
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return Key{}, "", err
	}
	plain := Prefix + enc.EncodeToString(b)
	k := Key{ID: uuid.Must(uuid.NewV7()), Name: name, Scope: scope, Prefix: plain[:len(Prefix)+6]}
	err := db.InTx(ctx, s.Pool, func(tx pgx.Tx) error {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM api_keys WHERE site_id = $1 AND revoked_at IS NULL`, sc.SiteID).Scan(&n); err != nil {
			return err
		}
		if n >= maxKeysPerSite {
			return errTooMany
		}
		if err := tx.QueryRow(ctx, `INSERT INTO api_keys (id, site_id, organization_id, name, prefix, key_hash, created_by, scope)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING created_at`,
			k.ID, sc.SiteID, sc.OrgID, k.Name, k.Prefix, Hash(s.Pepper, plain), sc.UserID, scope).Scan(&k.CreatedAt); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "api_key.create",
			TargetType: "site", TargetID: sc.SiteID.String(), Metadata: map[string]any{"key_id": k.ID, "name": k.Name}})
	})
	return k, plain, err
}

// List returns a site's active keys.
func (s *Service) List(ctx context.Context, sc tenant.Scope) ([]Key, error) {
	rows, err := s.Pool.Query(ctx, `SELECT id, name, scope, prefix, created_at, last_used_at FROM api_keys
		WHERE site_id = $1 AND organization_id = $2 AND revoked_at IS NULL ORDER BY created_at`, sc.SiteID, sc.OrgID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Key])
}

// Revoke disables a key immediately (collectors reload on the change).
func (s *Service) Revoke(ctx context.Context, sc tenant.Scope, id uuid.UUID) error {
	return db.InTx(ctx, s.Pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE api_keys SET revoked_at = now()
			WHERE id = $1 AND site_id = $2 AND organization_id = $3 AND revoked_at IS NULL`, id, sc.SiteID, sc.OrgID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.ErrNotFound
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "api_key.revoke",
			TargetType: "site", TargetID: sc.SiteID.String(), Metadata: map[string]any{"key_id": id}})
	})
}

// ErrInvalid is returned for unknown or revoked keys.
var ErrInvalid = errors.New("invalid API key")

// UsageRecorder updates keys' last_used_at at most once a minute per key.
type UsageRecorder struct {
	Pool *pgxpool.Pool
	mu   sync.Mutex
	last map[string]time.Time
}

func (u *UsageRecorder) Record(keyHash []byte) {
	now := time.Now()
	u.mu.Lock()
	if u.last == nil {
		u.last = map[string]time.Time{}
	}
	k := string(keyHash)
	if now.Sub(u.last[k]) < time.Minute {
		u.mu.Unlock()
		return
	}
	u.last[k] = now
	u.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = u.Pool.Exec(ctx, `UPDATE api_keys SET last_used_at = now() WHERE key_hash = $1`, keyHash)
	}()
}

// Resolve returns the site a key belongs to, for callers that read data with
// a key (the MCP server). Revoked keys and deleted sites are rejected.
func (s *Service) Resolve(ctx context.Context, key string) (tenant.Scope, []byte, error) {
	if !LooksLikeKey(key) {
		return tenant.Scope{}, nil, ErrInvalid
	}
	hash := Hash(s.Pepper, key)
	var sc tenant.Scope
	err := s.Pool.QueryRow(ctx, `
		SELECT k.site_id, k.organization_id FROM api_keys k
		JOIN sites s ON s.id = k.site_id AND s.deleted_at IS NULL
		WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND k.scope = 'site'`, hash).Scan(&sc.SiteID, &sc.OrgID)
	if errors.Is(err, pgx.ErrNoRows) {
		return tenant.Scope{}, nil, ErrInvalid
	}
	if err != nil {
		return tenant.Scope{}, nil, err
	}
	sc.Role = tenant.Viewer // keys only ever read through the MCP server
	return sc, hash, nil
}
