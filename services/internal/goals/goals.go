// Package goals stores conversion goals and funnels for a site.
package goals

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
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

const (
	maxGoals    = 50
	maxFunnels  = 20
	maxSteps    = 8
	minSteps    = 2
	PurchaseKey = "$purchase"
)

// Matcher selects events: a custom event name, a page path (exact, or a
// prefix when it ends with "*"), a Stripe purchase, or scrolling at least
// Depth percent of a page (Match is the page, or empty for any page).
type Matcher struct {
	Kind  string `json:"kind"` // "event" | "page" | "purchase" | "scroll"
	Match string `json:"match"`
	Depth int    `json:"depth,omitempty"` // scroll only, 1-100
}

var eventNameRE = regexp.MustCompile(`^[\p{L}\p{N}_\-:. ]{1,64}$`)

func (m *Matcher) normalize() string {
	m.Match = strings.TrimSpace(m.Match)
	switch m.Kind {
	case "purchase":
		m.Match = PurchaseKey
	case "event":
		if !eventNameRE.MatchString(m.Match) {
			return "Use the event name as sent by keen.track (letters, numbers, spaces, _ - : .)."
		}
	case "scroll":
		if m.Depth < 1 || m.Depth > 100 {
			return "Choose a scroll depth between 1 and 100%."
		}
		if m.Match == "" {
			return ""
		}
		if !strings.HasPrefix(m.Match, "/") || len(m.Match) > 512 || strings.ContainsAny(m.Match, "?# ") {
			return "Use a path like /pricing or /blog/*, or leave it empty for any page."
		}
		if strings.Contains(strings.TrimSuffix(m.Match, "*"), "*") {
			return "Only a trailing * is supported."
		}
	case "page":
		if !strings.HasPrefix(m.Match, "/") || len(m.Match) > 512 || strings.ContainsAny(m.Match, "?# ") {
			return "Use a path like /pricing, or /blog/* to match a section."
		}
		if strings.Contains(strings.TrimSuffix(m.Match, "*"), "*") {
			return "Only a trailing * is supported."
		}
	default:
		return "Choose event, page, purchase or scroll."
	}
	return ""
}

// Validate normalizes m and returns a user-facing problem, or "".
func (m *Matcher) Validate() string { return m.normalize() }

type Goal struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
	Matcher
	CreatedAt time.Time `json:"created_at"`
}

type Funnel struct {
	ID    uuid.UUID `json:"id"`
	Name  string    `json:"name"`
	Steps []Step    `json:"steps"`
	// Window is the conversion window in seconds: a visitor must complete
	// every step within this time of the first one.
	Window    int       `json:"window_seconds"`
	CreatedAt time.Time `json:"created_at"`
}

// Windows are the allowed conversion windows: 30 minutes, 1 hour, 24 hours
// and 7 days.
var Windows = []int{1800, 3600, 86400, 604800}

// DefaultWindow applies when a funnel is created without one.
const DefaultWindow = 86400

type Step struct {
	Name string `json:"name"`
	Matcher
}

type Service struct{ pool *pgxpool.Pool }

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

func cleanName(name string) (string, string) {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > 60 {
		return "", "Use 1 to 60 characters."
	}
	return name, ""
}

func (s *Service) Goals(ctx context.Context, sc tenant.Scope) ([]Goal, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, name, kind, match, depth, created_at FROM goals
		WHERE site_id = $1 AND organization_id = $2 ORDER BY created_at`, sc.SiteID, sc.OrgID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Goal, error) {
		var g Goal
		var kind string
		err := r.Scan(&g.ID, &g.Name, &kind, &g.Match, &g.Depth, &g.CreatedAt)
		g.Kind = kind
		if kind == "event" && g.Match == PurchaseKey {
			g.Kind = "purchase"
		}
		return g, err
	})
}

func (s *Service) CreateGoal(ctx context.Context, sc tenant.Scope, g Goal) (Goal, error) {
	fields := map[string]string{}
	var msg string
	if g.Name, msg = cleanName(g.Name); msg != "" {
		fields["name"] = msg
	}
	if msg := g.Matcher.normalize(); msg != "" {
		fields["match"] = msg
	}
	if len(fields) > 0 {
		return Goal{}, httpx.Invalid(fields)
	}
	kind := g.Kind
	if kind == "purchase" {
		kind = "event" // stored as the reserved $purchase event
	}
	g.ID = uuid.Must(uuid.NewV7())
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM goals WHERE site_id = $1`, sc.SiteID).Scan(&n); err != nil {
			return err
		}
		if n >= maxGoals {
			return httpx.Invalid(map[string]string{"name": fmt.Sprintf("A site can have at most %d goals.", maxGoals)})
		}
		if err := tx.QueryRow(ctx, `INSERT INTO goals (id, site_id, organization_id, name, kind, match, depth)
			VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING created_at`, g.ID, sc.SiteID, sc.OrgID, g.Name, kind, g.Match, g.Depth).
			Scan(&g.CreatedAt); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "goal.create",
			TargetType: "goal", TargetID: g.ID.String()})
	})
	return g, err
}

func (s *Service) DeleteGoal(ctx context.Context, sc tenant.Scope, id uuid.UUID) error {
	return s.delete(ctx, sc, "goals", "goal", id)
}

func (s *Service) Funnels(ctx context.Context, sc tenant.Scope) ([]Funnel, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, name, steps, window_seconds, created_at FROM funnels
		WHERE site_id = $1 AND organization_id = $2 ORDER BY created_at`, sc.SiteID, sc.OrgID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Funnel, error) {
		var f Funnel
		var steps []byte
		if err := r.Scan(&f.ID, &f.Name, &steps, &f.Window, &f.CreatedAt); err != nil {
			return f, err
		}
		return f, json.Unmarshal(steps, &f.Steps)
	})
}

func (s *Service) Funnel(ctx context.Context, sc tenant.Scope, id uuid.UUID) (Funnel, error) {
	var f Funnel
	var steps []byte
	err := s.pool.QueryRow(ctx, `SELECT id, name, steps, window_seconds, created_at FROM funnels
		WHERE id = $1 AND site_id = $2 AND organization_id = $3`, id, sc.SiteID, sc.OrgID).
		Scan(&f.ID, &f.Name, &steps, &f.Window, &f.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return f, httpx.ErrNotFound
	}
	if err != nil {
		return f, err
	}
	return f, json.Unmarshal(steps, &f.Steps)
}

func (s *Service) CreateFunnel(ctx context.Context, sc tenant.Scope, f Funnel) (Funnel, error) {
	fields := map[string]string{}
	var msg string
	if f.Name, msg = cleanName(f.Name); msg != "" {
		fields["name"] = msg
	}
	if f.Window == 0 {
		f.Window = DefaultWindow
	}
	if !slices.Contains(Windows, f.Window) {
		fields["window_seconds"] = "Choose 30 minutes, 1 hour, 24 hours or 7 days."
	}
	if len(f.Steps) < minSteps || len(f.Steps) > maxSteps {
		fields["steps"] = fmt.Sprintf("A funnel has %d to %d steps.", minSteps, maxSteps)
	}
	for i := range f.Steps {
		st := &f.Steps[i]
		if st.Name, msg = cleanName(st.Name); msg != "" {
			fields[fmt.Sprintf("steps.%d.name", i)] = msg
		}
		if msg := st.Matcher.normalize(); msg != "" {
			fields[fmt.Sprintf("steps.%d.match", i)] = msg
		}
	}
	if len(fields) > 0 {
		return Funnel{}, httpx.Invalid(fields)
	}
	steps, _ := json.Marshal(f.Steps)
	f.ID = uuid.Must(uuid.NewV7())
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM funnels WHERE site_id = $1`, sc.SiteID).Scan(&n); err != nil {
			return err
		}
		if n >= maxFunnels {
			return httpx.Invalid(map[string]string{"name": fmt.Sprintf("A site can have at most %d funnels.", maxFunnels)})
		}
		if err := tx.QueryRow(ctx, `INSERT INTO funnels (id, site_id, organization_id, name, steps, window_seconds)
			VALUES ($1, $2, $3, $4, $5, $6) RETURNING created_at`, f.ID, sc.SiteID, sc.OrgID, f.Name, steps, f.Window).
			Scan(&f.CreatedAt); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "funnel.create",
			TargetType: "funnel", TargetID: f.ID.String()})
	})
	return f, err
}

func (s *Service) DeleteFunnel(ctx context.Context, sc tenant.Scope, id uuid.UUID) error {
	return s.delete(ctx, sc, "funnels", "funnel", id)
}

func (s *Service) delete(ctx context.Context, sc tenant.Scope, table, kind string, id uuid.UUID) error {
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM `+table+` WHERE id = $1 AND site_id = $2 AND organization_id = $3`,
			id, sc.SiteID, sc.OrgID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.ErrNotFound
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: kind + ".delete",
			TargetType: kind, TargetID: id.String()})
	})
}
