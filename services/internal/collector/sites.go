package collector

import (
	"context"
	"log/slog"
	"strings"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/secretbox"
)

// Site is the collector's view of a site's configuration.
type Site struct {
	ID            uuid.UUID
	OrgID         uuid.UUID
	PublicID      string
	IdentityMode  string
	RespectGPC    bool
	VitalsEnabled bool
	Heatmaps      bool
	CrawlerSDK    bool   // recent SDK heartbeat: server is authoritative for bots
	Key           []byte // per-site HMAC key (decrypted)
	hosts         map[string]bool
}

// AllowsHost reports whether events from hostname belong to the site. The
// bare domain and its www. form are accepted.
func (s *Site) AllowsHost(hostname string) bool {
	h := strings.TrimSuffix(strings.ToLower(hostname), ".")
	return s.hosts[strings.TrimPrefix(h, "www.")]
}

// SiteLookup resolves the public site ID sent by the tracker, and API keys
// (by their stored hash) for server-side events.
type SiteLookup interface {
	Site(publicID string) (*Site, bool)
	SiteForKey(keyHash []byte) (*Site, bool)
}

type siteIndex struct {
	byPublicID map[string]*Site
	byKeyHash  map[string]*Site
	botKeys    map[string]*Site
}

// SiteCache keeps all active sites in memory. It reloads when Postgres
// notifies of a change (sites, domains, keys) and every minute as a fallback,
// so deleting a site stops ingestion within moments.
type SiteCache struct {
	EnforceBilling bool // see NewSiteCache
	pool           *pgxpool.Pool
	box            *secretbox.Box
	log            *slog.Logger
	sites          atomic.Pointer[siteIndex]
	// OnRemoved is called for each site that disappears on reload (deleted),
	// so in-memory state about it can be dropped.
	OnRemoved func(siteID uuid.UUID)
}

// EnforceBilling, when set, leaves out sites whose workspace has no active
// plan or trial, so their events aren't recorded (tracking pauses). It is
// set only when billing is configured.
func NewSiteCache(pool *pgxpool.Pool, box *secretbox.Box, log *slog.Logger) *SiteCache {
	c := &SiteCache{pool: pool, box: box, log: log}
	c.sites.Store(&siteIndex{byPublicID: map[string]*Site{}, byKeyHash: map[string]*Site{}})
	return c
}

func (c *SiteCache) Site(publicID string) (*Site, bool) {
	s, ok := c.sites.Load().byPublicID[publicID]
	return s, ok
}

func (c *SiteCache) SiteForKey(keyHash []byte) (*Site, bool) {
	s, ok := c.sites.Load().byKeyHash[string(keyHash)]
	return s, ok
}

func (c *SiteCache) SiteForBotKey(keyHash []byte) (*Site, bool) {
	s, ok := c.sites.Load().botKeys[string(keyHash)]
	return s, ok
}

// Load reads all active sites.
func (c *SiteCache) Load(ctx context.Context) error {
	rows, err := c.pool.Query(ctx, `
		SELECT s.id, s.organization_id, s.public_id, s.identity_mode, s.respect_gpc, s.vitals_enabled, s.heatmaps_enabled, k.key_ciphertext,
		       COALESCE(array_agg(d.hostname) FILTER (WHERE d.hostname IS NOT NULL), '{}')
		FROM sites s
		JOIN site_keys k ON k.site_id = s.id
		JOIN organizations o ON o.id = s.organization_id
		LEFT JOIN site_domains d ON d.site_id = s.id
		WHERE s.deleted_at IS NULL
		  AND (NOT $1 OR o.trial_ends_at > now()
		       OR (o.subscription_status IN ('active', 'trialing', 'past_due') AND o.plan IN ('starter', 'growth', 'pro')))
		GROUP BY s.id, k.key_ciphertext`, c.EnforceBilling)
	if err != nil {
		return err
	}
	next := map[string]*Site{}
	for rows.Next() {
		var s Site
		var sealed []byte
		var hosts []string
		if err := rows.Scan(&s.ID, &s.OrgID, &s.PublicID, &s.IdentityMode, &s.RespectGPC, &s.VitalsEnabled, &s.Heatmaps, &sealed, &hosts); err != nil {
			rows.Close()
			return err
		}
		key, err := c.box.Open(sealed, "site_key:"+s.ID.String())
		if err != nil {
			c.log.Error("cannot decrypt site key; site skipped", "site_id", s.ID)
			continue
		}
		s.Key = key
		s.hosts = make(map[string]bool, len(hosts))
		for _, h := range hosts {
			s.hosts[h] = true
		}
		next[s.PublicID] = &s
	}
	if err := rows.Err(); err != nil {
		return err
	}

	byID := make(map[uuid.UUID]*Site, len(next))
	for _, s := range next {
		byID[s.ID] = s
	}
	keys := map[string]*Site{}
	botKeys := map[string]*Site{}
	krows, err := c.pool.Query(ctx, `SELECT k.key_hash, k.site_id, k.scope,
		EXISTS (SELECT 1 FROM crawler_connections c WHERE c.key_hash = k.key_hash AND c.site_id = k.site_id
		AND c.last_runtime_at > now() - INTERVAL '15 minutes') FROM api_keys k WHERE k.revoked_at IS NULL`)
	if err != nil {
		return err
	}
	for krows.Next() {
		var hash []byte
		var siteID uuid.UUID
		var scope string
		var active bool
		if err := krows.Scan(&hash, &siteID, &scope, &active); err != nil {
			krows.Close()
			return err
		}
		if s, ok := byID[siteID]; ok {
			botKeys[string(hash)] = s
			if scope == "site" {
				keys[string(hash)] = s
			}
			s.CrawlerSDK = s.CrawlerSDK || active
		}
	}
	if err := krows.Err(); err != nil {
		return err
	}

	prev := c.sites.Swap(&siteIndex{byPublicID: next, byKeyHash: keys, botKeys: botKeys})
	if c.OnRemoved != nil {
		for publicID, s := range prev.byPublicID {
			if _, ok := next[publicID]; !ok {
				c.OnRemoved(s.ID)
			}
		}
	}
	return nil
}

// Run keeps the cache fresh until ctx is cancelled.
func (c *SiteCache) Run(ctx context.Context) {
	changed := make(chan struct{}, 1)
	go c.listen(ctx, changed)
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-changed:
		case <-tick.C:
		}
		if err := c.Load(ctx); err != nil && ctx.Err() == nil {
			c.log.Error("reload sites", "err", err)
		}
	}
}

func (c *SiteCache) listen(ctx context.Context, changed chan<- struct{}) {
	for ctx.Err() == nil {
		err := func() error {
			conn, err := c.pool.Acquire(ctx)
			if err != nil {
				return err
			}
			defer conn.Release()
			if _, err := conn.Exec(ctx, "LISTEN site_changes"); err != nil {
				return err
			}
			for {
				if _, err := conn.Conn().WaitForNotification(ctx); err != nil {
					return err
				}
				select {
				case changed <- struct{}{}:
				default:
				}
			}
		}()
		if ctx.Err() != nil {
			return
		}
		c.log.Warn("site change listener stopped; retrying", "err", err)
		select {
		case <-ctx.Done():
		case <-time.After(5 * time.Second):
		}
	}
}
