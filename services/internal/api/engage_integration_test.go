//go:build integration

package api_test

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestLiveBadge(t *testing.T) {
	e := newEnv(t)
	u := e.signup("badge@example.com")
	site := u.createSite("badge.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)

	get := func(id string) (int, string, http.Header) {
		t.Helper()
		res, err := http.Get(e.srv.URL + "/api/v1/badge/" + id + ".svg?theme=dark")
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(b), res.Header
	}

	// Off by default: a placeholder badge, no count.
	if code, body, _ := get(publicID); code != http.StatusNotFound || !strings.Contains(body, "– online now") {
		t.Fatalf("badge before opt-in: %d %s", code, body)
	}

	in := e.collector(fixedGeo{})
	for i := range 3 {
		in.send("https://badge.example", fmt.Sprintf("203.0.113.%d", 120+i), `{"s":"`+publicID+`","p":"/"}`)
	}
	in.flush()
	u.must(http.StatusOK, "PATCH", "/api/v1/sites/"+siteID, map[string]any{"badge_enabled": true})

	code, body, h := get(publicID)
	if code != http.StatusOK || !strings.Contains(body, "3 online now") || h.Get("Content-Type") != "image/svg+xml; charset=utf-8" {
		t.Fatalf("badge: %d %q %v", code, body, h)
	}
	if !strings.Contains(h.Get("Cache-Control"), "max-age=30") {
		t.Fatalf("cache header: %q", h.Get("Cache-Control"))
	}
	if code, _, _ := get("nope-not-a-site"); code != http.StatusNotFound {
		t.Fatalf("unknown site: %d", code)
	}
}

func TestForecastDuel(t *testing.T) {
	e := newEnv(t)
	u := e.signup("duel@example.com")
	site := u.createSite("duel.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID

	st := u.must(http.StatusOK, "GET", base+"/forecast", nil).Body
	if st["week_start"] == nil || st["keen"] != nil || len(st["entries"].([]any)) != 0 || st["last_week"] != nil {
		t.Fatalf("empty duel = %v", st)
	}

	// A prediction goes to this week while open (Mondays), else next week.
	st = u.must(http.StatusOK, "PUT", base+"/forecast", map[string]any{"visitors": 1200}).Body
	if st["open"] == true {
		if es := st["entries"].([]any); len(es) != 1 || es[0].(map[string]any)["visitors"].(float64) != 1200 || es[0].(map[string]any)["me"] != true {
			t.Fatalf("this week's entry = %v", st["entries"])
		}
	} else if mn, _ := st["my_next"].(map[string]any); mn == nil || mn["visitors"].(float64) != 1200 {
		t.Fatalf("next week's entry = %v", st["my_next"])
	}
	u.must(http.StatusUnprocessableEntity, "PUT", base+"/forecast", map[string]any{"visitors": -5})

	// Last week: two visitors arrived, and this member had guessed 4.
	in := e.collector(fixedGeo{})
	in.send("https://duel.example", "203.0.113.150", `{"s":"`+publicID+`","p":"/"}`)
	in.send("https://duel.example", "203.0.113.151", `{"s":"`+publicID+`","p":"/"}`)
	in.flush()
	weekStart := st["week_start"].(string)
	ws, _ := time.Parse(time.DateOnly, weekStart)
	last := ws.AddDate(0, 0, -7).Format(time.DateOnly)
	// Move the two visits into last week (ts is in the sort key, so copy the
	// rows a week back and drop the originals), and store last week's guess.
	ctx := context.Background()
	if err := e.ch.Exec(ctx, fmt.Sprintf(
		`INSERT INTO events SELECT * REPLACE (ts - INTERVAL 7 DAY AS ts) FROM events WHERE site_id = '%s' AND ts >= '%s'`, siteID, weekStart)); err != nil {
		t.Fatal(err)
	}
	if err := e.ch.Exec(ctx, fmt.Sprintf(
		`ALTER TABLE events DELETE WHERE site_id = '%s' AND ts >= '%s' SETTINGS mutations_sync = 1`, siteID, weekStart)); err != nil {
		t.Fatal(err)
	}
	if _, err := e.pool.Exec(ctx, `INSERT INTO forecasts (site_id, week_start, user_id, visitors)
		SELECT $1, $2, id, 4 FROM users WHERE email = 'duel@example.com'`, siteID, last); err != nil {
		t.Fatal(err)
	}
	st = u.must(http.StatusOK, "GET", base+"/forecast", nil).Body
	lw, _ := st["last_week"].(map[string]any)
	if lw == nil || lw["week_start"] != last || lw["actual"].(map[string]any)["visitors"].(float64) != 2 {
		t.Fatalf("last week = %v", st["last_week"])
	}
	entry := lw["entries"].([]any)[0].(map[string]any)
	if entry["score"].(float64) != 0 || entry["me"] != true { // guessed 4, got 2: off by 100%
		t.Fatalf("score = %v", entry)
	}
	board := st["leaderboard"].([]any)
	if len(board) != 1 || board[0].(map[string]any)["weeks"].(float64) != 1 {
		t.Fatalf("leaderboard = %v", board)
	}

	// Another workspace can't see or play.
	other := e.signup("rival2@example.com")
	other.must(http.StatusNotFound, "GET", base+"/forecast", nil)
	other.must(http.StatusNotFound, "PUT", base+"/forecast", map[string]any{"visitors": 1})
}
