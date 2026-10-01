// Package forecast runs Forecast Duel: members of a site predict its week
// (visitors, and revenue when a revenue source is connected), and are scored
// on accuracy when the week ends. Keen Analytics plays too, with the average
// of the previous four weeks.
package forecast

import (
	"context"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/analytics"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// Week is Monday 00:00 to the next Monday 00:00 in the site's timezone.
type Week struct{ Start, End time.Time }

func WeekOf(t time.Time, tz *time.Location) Week {
	l := t.In(tz)
	day := (int(l.Weekday()) + 6) % 7 // Monday = 0
	start := time.Date(l.Year(), l.Month(), l.Day()-day, 0, 0, 0, 0, tz)
	return Week{Start: start, End: start.AddDate(0, 0, 7)}
}

// LocksAt is when predictions for the week close: the end of its Monday.
func (w Week) LocksAt() time.Time { return w.Start.AddDate(0, 0, 1) }

// Score is how close a guess was, 0-100: 100 is exact, 0 is off by the whole
// actual value or more.
func Score(guess, actual float64) float64 {
	if actual <= 0 {
		if guess <= 0 {
			return 100
		}
		return 0
	}
	return math.Max(0, 100-math.Abs(guess-actual)/actual*100)
}

// EntryScore averages the visitor score with the revenue score when both a
// revenue guess and a revenue result exist.
func EntryScore(visitors, actualVisitors float64, revenue, actualRevenue *float64) float64 {
	s := Score(visitors, actualVisitors)
	if revenue != nil && actualRevenue != nil {
		s = (s + Score(*revenue, *actualRevenue)) / 2
	}
	return math.Round(s*10) / 10
}

type Numbers struct {
	Visitors int64  `json:"visitors"`
	Revenue  *int64 `json:"revenue"` // minor units; nil when not predicted / not connected
}

type Entry struct {
	UserID uuid.UUID `json:"user_id"`
	Name   string    `json:"name"`
	Me     bool      `json:"me"`
	Numbers
	Score *float64 `json:"score,omitempty"` // finished weeks only
	// Hidden: another member's guess while the week is still open, so nobody
	// can copy it. Numbers are zeroed.
	Hidden bool `json:"hidden,omitempty"`
}

type PastWeek struct {
	WeekStart string   `json:"week_start"`
	Actual    Numbers  `json:"actual"`
	Keen      *Numbers `json:"keen"`
	KeenScore *float64 `json:"keen_score"`
	Entries   []Entry  `json:"entries"`
	Winner    string   `json:"winner"` // a name, or "Keen Analytics"
}

type Standing struct {
	UserID   uuid.UUID `json:"user_id"`
	Name     string    `json:"name"`
	Me       bool      `json:"me"`
	Weeks    int       `json:"weeks"`
	AvgScore float64   `json:"avg_score"`
	Wins     int       `json:"wins"`
}

type State struct {
	WeekStart        string    `json:"week_start"`
	WeekEnd          string    `json:"week_end"`
	LocksAt          time.Time `json:"locks_at"`
	Open             bool      `json:"open"`
	Currency         string    `json:"currency"`
	RevenueConnected bool      `json:"revenue_connected"`
	SoFar            Numbers   `json:"so_far"` // the week's actuals up to now
	Keen             *Numbers  `json:"keen"`   // nil without enough history
	Entries          []Entry   `json:"entries"`
	// After this week locks, predictions go to next week.
	NextWeekStart string     `json:"next_week_start"`
	MyNext        *Numbers   `json:"my_next"`
	LastWeek      *PastWeek  `json:"last_week"`
	Leaderboard   []Standing `json:"leaderboard"`
}

type Service struct {
	Pool      *pgxpool.Pool
	Analytics *analytics.Engine
	Now       func() time.Time
}

type Site struct {
	TZ       *time.Location
	Currency string
	K        int
}

// actual returns a period's visitors and (if connected) revenue.
func (s *Service) actual(ctx context.Context, sc tenant.Scope, site Site, from, to time.Time, revenue bool) (Numbers, error) {
	q := analytics.Query{From: from, To: to, TZ: site.TZ, K: site.K}
	ov, err := s.Analytics.Overview(ctx, sc, q)
	if err != nil {
		return Numbers{}, err
	}
	var n Numbers
	if v := ov.Value().Current.Visitors; v != nil {
		n.Visitors = int64(*v)
	}
	if revenue {
		rv, err := s.Analytics.RevenueOverview(ctx, sc, q, site.Currency)
		if err != nil {
			return Numbers{}, err
		}
		if r := rv.Value().Current.Revenue; r != nil {
			n.Revenue = r
		}
	}
	return n, nil
}

// keen predicts a week as the average of the four weeks before it.
func (s *Service) keen(ctx context.Context, sc tenant.Scope, site Site, w Week, revenue bool) (*Numbers, error) {
	var vis, rev int64
	weeks, revWeeks := 0, 0
	for i := 1; i <= 4; i++ {
		start := w.Start.AddDate(0, 0, -7*i)
		n, err := s.actual(ctx, sc, site, start, start.AddDate(0, 0, 7), revenue)
		if err != nil {
			return nil, err
		}
		if n.Visitors == 0 {
			continue // before the site had traffic
		}
		vis += n.Visitors
		weeks++
		if n.Revenue != nil {
			rev += *n.Revenue
			revWeeks++
		}
	}
	if weeks == 0 {
		return nil, nil
	}
	out := &Numbers{Visitors: vis / int64(weeks)}
	if revenue && revWeeks > 0 {
		r := rev / int64(revWeeks)
		out.Revenue = &r
	}
	return out, nil
}

func displayName(name, email string) string {
	if strings.TrimSpace(name) != "" {
		return name
	}
	if i := strings.IndexByte(email, '@'); i > 0 {
		return email[:i]
	}
	return "Member"
}

type stored struct {
	week   time.Time
	userID uuid.UUID
	name   string
	Numbers
}

func (s *Service) entries(ctx context.Context, sc tenant.Scope, since time.Time) ([]stored, error) {
	rows, err := s.Pool.Query(ctx, `
		SELECT f.week_start, f.user_id, u.name, u.email, f.visitors, f.revenue_minor
		FROM forecasts f JOIN users u ON u.id = f.user_id
		JOIN sites s ON s.id = f.site_id
		WHERE f.site_id = $1 AND s.organization_id = $2 AND f.week_start >= $3
		ORDER BY f.week_start DESC, f.updated_at`, sc.SiteID, sc.OrgID, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []stored
	for rows.Next() {
		var e stored
		var name, email string
		if err := rows.Scan(&e.week, &e.userID, &name, &email, &e.Visitors, &e.Revenue); err != nil {
			return nil, err
		}
		e.name = displayName(name, email)
		out = append(out, e)
	}
	return out, rows.Err()
}

const historyWeeks = 8

func (s *Service) Get(ctx context.Context, sc tenant.Scope, site Site, revenue bool) (State, error) {
	now := s.Now()
	w := WeekOf(now, site.TZ)
	st := State{
		WeekStart: w.Start.Format(time.DateOnly), WeekEnd: w.End.AddDate(0, 0, -1).Format(time.DateOnly),
		LocksAt: w.LocksAt().UTC(), Open: now.Before(w.LocksAt()), Currency: site.Currency, RevenueConnected: revenue,
		Entries: []Entry{}, Leaderboard: []Standing{}, NextWeekStart: w.End.Format(time.DateOnly),
	}
	var err error
	if st.SoFar, err = s.actual(ctx, sc, site, w.Start, now, revenue); err != nil {
		return st, err
	}
	if st.Keen, err = s.keen(ctx, sc, site, w, revenue); err != nil {
		return st, err
	}

	all, err := s.entries(ctx, sc, w.Start.AddDate(0, 0, -7*historyWeeks))
	if err != nil {
		return st, err
	}
	byWeek := map[string][]stored{}
	var past []string
	for _, e := range all {
		k := e.week.Format(time.DateOnly)
		if k == st.NextWeekStart {
			if e.userID == sc.UserID {
				n := e.Numbers
				st.MyNext = &n
			}
			continue
		}
		if k == st.WeekStart {
			en := Entry{UserID: e.userID, Name: e.name, Me: e.userID == sc.UserID, Numbers: e.Numbers}
			if st.Open && !en.Me {
				en.Numbers, en.Hidden = Numbers{}, true
			}
			st.Entries = append(st.Entries, en)
			continue
		}
		if _, ok := byWeek[k]; !ok {
			past = append(past, k) // newest first (query order)
		}
		byWeek[k] = append(byWeek[k], e)
	}

	// Score finished weeks (newest first) and build the leaderboard.
	type tally struct {
		name        string
		weeks, wins int
		total       float64
	}
	board := map[uuid.UUID]*tally{}
	for i, k := range past {
		start, _ := time.ParseInLocation(time.DateOnly, k, site.TZ)
		pw := Week{Start: start, End: start.AddDate(0, 0, 7)}
		act, err := s.actual(ctx, sc, site, pw.Start, pw.End, revenue)
		if err != nil {
			return st, err
		}
		week := PastWeek{WeekStart: k, Actual: act}
		best, winnerID, winner := -1.0, uuid.Nil, ""
		for _, e := range byWeek[k] {
			score := EntryScore(float64(e.Visitors), float64(act.Visitors), f64(e.Revenue), f64(act.Revenue))
			week.Entries = append(week.Entries, Entry{UserID: e.userID, Name: e.name, Me: e.userID == sc.UserID, Numbers: e.Numbers, Score: &score})
			t := board[e.userID]
			if t == nil {
				t = &tally{name: e.name}
				board[e.userID] = t
			}
			t.weeks++
			t.total += score
			if score > best {
				best, winnerID, winner = score, e.userID, e.name
			}
		}
		// Keen plays the most recent finished week too, and can win it.
		if i == 0 {
			if kf, err := s.keen(ctx, sc, site, pw, revenue); err == nil && kf != nil {
				ks := EntryScore(float64(kf.Visitors), float64(act.Visitors), f64(kf.Revenue), f64(act.Revenue))
				week.Keen, week.KeenScore = kf, &ks
				if ks > best {
					winnerID, winner = uuid.Nil, "Keen Analytics"
				}
			}
		}
		if t := board[winnerID]; t != nil {
			t.wins++
		}
		week.Winner = winner
		if i == 0 {
			st.LastWeek = &week
		}
	}
	for id, t := range board {
		st.Leaderboard = append(st.Leaderboard, Standing{UserID: id, Name: t.name, Me: id == sc.UserID, Weeks: t.weeks,
			AvgScore: math.Round(t.total/float64(t.weeks)*10) / 10, Wins: t.wins})
	}
	sort.Slice(st.Leaderboard, func(i, j int) bool {
		a, b := st.Leaderboard[i], st.Leaderboard[j]
		if a.AvgScore != b.AvgScore {
			return a.AvgScore > b.AvgScore
		}
		if a.Wins != b.Wins {
			return a.Wins > b.Wins
		}
		return a.Name < b.Name
	})
	return st, nil
}

func f64(v *int64) *float64 {
	if v == nil {
		return nil
	}
	f := float64(*v)
	return &f
}

// Put stores the viewer's prediction: for this week until it locks at the
// end of Monday, then for next week, so there's always a week to predict.
func (s *Service) Put(ctx context.Context, sc tenant.Scope, site Site, n Numbers) error {
	if n.Visitors < 0 || n.Visitors > 1_000_000_000 || (n.Revenue != nil && (*n.Revenue < 0 || *n.Revenue > 1_000_000_000_000)) {
		return httpx.Invalid(map[string]string{"visitors": "Enter a number from 0 up."})
	}
	now := s.Now()
	w := WeekOf(now, site.TZ)
	target := w.Start
	if !now.Before(w.LocksAt()) {
		target = w.End
	}
	_, err := s.Pool.Exec(ctx, `
		INSERT INTO forecasts (site_id, week_start, user_id, visitors, revenue_minor) VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (site_id, week_start, user_id) DO UPDATE
		   SET visitors = EXCLUDED.visitors, revenue_minor = EXCLUDED.revenue_minor, updated_at = now()`,
		sc.SiteID, target.Format(time.DateOnly), sc.UserID, n.Visitors, n.Revenue)
	return err
}
