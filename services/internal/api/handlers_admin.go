package api

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/httpx"
)

// Platform admin stats: Keen Analytics' own users, organizations, sites and
// traffic, for the people listed in KEEN_PLATFORM_ADMINS. Read-only. Anyone
// else gets 404, so the page's existence isn't revealed.

func (a *API) isPlatformAdmin(sess *auth.Session) bool {
	return slices.Contains(a.cfg.PlatformAdmins, strings.ToLower(sess.User.Email))
}

type adminDay struct {
	Day   string `json:"day"`
	Users int    `json:"users"`
	Sites int    `json:"sites"`
}

type adminPlan struct {
	Plan   string `json:"plan"`
	Status string `json:"status"`
	Orgs   int    `json:"orgs"`
}

type adminUser struct {
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
	Google    bool      `json:"google"`
	Verified  bool      `json:"verified"`
	Sites     int       `json:"sites"`
}

type adminSite struct {
	SiteID uuid.UUID `json:"site_id"`
	Name   string    `json:"name"`
	Domain string    `json:"domain"`
	Events uint64    `json:"events"`
}

type adminStats struct {
	Totals struct {
		Users       int `json:"users"`
		Verified    int `json:"verified"`
		GoogleUsers int `json:"google_users"`
		Orgs        int `json:"orgs"`
		Sites       int `json:"sites"`
		Trialing    int `json:"trialing"`
		Paying      int `json:"paying"`
	} `json:"totals"`
	NewUsers struct {
		Day      int `json:"day"`
		Week     int `json:"week"`
		Month    int `json:"month"`
		PrevMont int `json:"previous_month"`
	} `json:"new_users"`
	Days     []adminDay                 `json:"days"` // last 30 days, UTC
	Plans    []adminPlan                `json:"plans"`
	Recent   []adminUser                `json:"recent_users"`
	Activity analytics.PlatformActivity `json:"activity"`
	TopSites []adminSite                `json:"top_sites"`
	Error    string                     `json:"activity_error,omitempty"`
}

func (a *API) adminStats(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	if !a.isPlatformAdmin(sess) {
		return httpx.ErrNotFound
	}
	ctx := r.Context()
	now := time.Now().UTC()
	var out adminStats
	t := &out.Totals
	if err := a.pool.QueryRow(ctx, `
		SELECT
		  (SELECT count(*) FROM users),
		  (SELECT count(*) FROM users WHERE email_verified_at IS NOT NULL),
		  (SELECT count(*) FROM users WHERE google_sub IS NOT NULL),
		  (SELECT count(*) FROM organizations WHERE deleted_at IS NULL),
		  (SELECT count(*) FROM sites WHERE deleted_at IS NULL),
		  (SELECT count(*) FROM organizations WHERE deleted_at IS NULL AND trial_ends_at > now()
		     AND coalesce(subscription_status, '') NOT IN ('active', 'past_due')),
		  (SELECT count(*) FROM organizations WHERE deleted_at IS NULL AND subscription_status IN ('active', 'past_due'))`,
	).Scan(&t.Users, &t.Verified, &t.GoogleUsers, &t.Orgs, &t.Sites, &t.Trialing, &t.Paying); err != nil {
		return err
	}
	n := &out.NewUsers
	if err := a.pool.QueryRow(ctx, `
		SELECT count(*) FILTER (WHERE created_at >= now() - interval '1 day'),
		       count(*) FILTER (WHERE created_at >= now() - interval '7 days'),
		       count(*) FILTER (WHERE created_at >= now() - interval '30 days'),
		       count(*) FILTER (WHERE created_at >= now() - interval '60 days' AND created_at < now() - interval '30 days')
		FROM users`).Scan(&n.Day, &n.Week, &n.Month, &n.PrevMont); err != nil {
		return err
	}

	rows, err := a.pool.Query(ctx, `
		WITH d AS (SELECT generate_series((now() AT TIME ZONE 'UTC')::date - 29, (now() AT TIME ZONE 'UTC')::date, '1 day')::date AS day)
		SELECT to_char(d.day, 'YYYY-MM-DD'),
		  (SELECT count(*) FROM users u WHERE (u.created_at AT TIME ZONE 'UTC')::date = d.day),
		  (SELECT count(*) FROM sites s WHERE (s.created_at AT TIME ZONE 'UTC')::date = d.day)
		FROM d ORDER BY d.day`)
	if err != nil {
		return err
	}
	if out.Days, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (adminDay, error) {
		var d adminDay
		return d, r.Scan(&d.Day, &d.Users, &d.Sites)
	}); err != nil {
		return err
	}

	rows, err = a.pool.Query(ctx, `
		SELECT coalesce(plan, 'none'), coalesce(subscription_status, CASE WHEN trial_ends_at > now() THEN 'trial' ELSE 'none' END), count(*)
		FROM organizations WHERE deleted_at IS NULL GROUP BY 1, 2 ORDER BY 3 DESC`)
	if err != nil {
		return err
	}
	if out.Plans, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (adminPlan, error) {
		var p adminPlan
		return p, r.Scan(&p.Plan, &p.Status, &p.Orgs)
	}); err != nil {
		return err
	}

	rows, err = a.pool.Query(ctx, `
		SELECT u.email, coalesce(u.name, ''), u.created_at, u.google_sub IS NOT NULL, u.email_verified_at IS NOT NULL,
		  (SELECT count(*) FROM memberships m JOIN sites s ON s.organization_id = m.organization_id AND s.deleted_at IS NULL
		   WHERE m.user_id = u.id)
		FROM users u ORDER BY u.created_at DESC LIMIT 20`)
	if err != nil {
		return err
	}
	if out.Recent, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (adminUser, error) {
		var u adminUser
		return u, r.Scan(&u.Email, &u.Name, &u.CreatedAt, &u.Google, &u.Verified, &u.Sites)
	}); err != nil {
		return err
	}

	// Traffic comes from ClickHouse; if it's unavailable, still show the rest.
	if out.Activity, err = a.analytics.Platform(ctx, now); err != nil {
		a.log.Error("admin stats: platform activity", "err", err)
		out.Error = "Traffic numbers are unavailable right now."
	} else if out.TopSites, err = a.adminTopSites(ctx, out.Activity.TopSites); err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, out)
	return nil
}

// adminTopSites adds names and domains to the busiest sites.
func (a *API) adminTopSites(ctx context.Context, top []analytics.SiteCount) ([]adminSite, error) {
	out := make([]adminSite, 0, len(top))
	for _, t := range top {
		s := adminSite{SiteID: t.SiteID, Events: t.Events}
		err := a.pool.QueryRow(ctx, `
			SELECT s.name, coalesce((SELECT hostname FROM site_domains d WHERE d.site_id = s.id ORDER BY hostname LIMIT 1), '')
			FROM sites s WHERE s.id = $1`, t.SiteID).Scan(&s.Name, &s.Domain)
		if err != nil && err != pgx.ErrNoRows {
			return nil, err
		}
		if s.Name == "" {
			s.Name = "(deleted site)"
		}
		out = append(out, s)
	}
	return out, nil
}
