package analytics

import (
	"net/url"
	"strings"
	"testing"
	"time"

	"keen/internal/ch"
	"keen/internal/goals"
)

func TestParseFilters(t *testing.T) {
	v := url.Values{
		"f.country":                {"FR", "DE"},
		"f.page.contains":          {"/blog"},
		"f.source.is_not":          {"Google"},
		"f.entry_page.starts_with": {"/docs"},
		"f.unknown":                {"x"},
		"period":                   {"30d"},
	}
	fs, err := ParseFilters(v)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]Filter{
		"country":    {Dim: "country", Op: OpIs, Values: []string{"FR", "DE"}},
		"page":       {Dim: "page", Op: OpContains, Values: []string{"/blog"}},
		"source":     {Dim: "source", Op: OpIsNot, Values: []string{"Google"}},
		"entry_page": {Dim: "entry_page", Op: OpStartsWith, Values: []string{"/docs"}},
	}
	if len(fs) != len(want) {
		t.Fatalf("got %d filters, want %d: %+v", len(fs), len(want), fs)
	}
	for _, f := range fs {
		w := want[f.Dim]
		if f.Op != w.Op || strings.Join(f.Values, ",") != strings.Join(w.Values, ",") {
			t.Errorf("%s: got %+v, want %+v", f.Dim, f, w)
		}
	}

	// Round trip.
	out := url.Values{}
	fs.Encode(out)
	again, err := ParseFilters(out)
	if err != nil || len(again) != len(fs) {
		t.Fatalf("round trip: %v %+v", err, again)
	}
}

func TestParseFiltersRejects(t *testing.T) {
	for _, v := range []url.Values{
		{"f.page.like": {"x"}},
		{"f.goal.contains": {"x"}},
		{"f.page.contains": {"  "}},
		{"f.page": {strings.Repeat("x", 513)}},
	} {
		if _, err := ParseFilters(v); err == nil {
			t.Errorf("%v: expected an error", v)
		}
	}
	many := url.Values{}
	for _, d := range []string{"source", "medium", "campaign", "referrer", "landing_page", "page", "country", "region", "device", "browser", "os"} {
		many.Set("f."+d, "x")
	}
	if _, err := ParseFilters(many); err == nil {
		t.Error("expected an error for more than 10 filters")
	}
}

func TestParseFilterArgs(t *testing.T) {
	fs, err := ParseFilterArgs(map[string]any{"country": "FR", "source": "Google"})
	if err != nil || len(fs) != 2 || fs[0].Dim != "country" || fs[0].Op != OpIs {
		t.Fatalf("legacy object: %v %+v", err, fs)
	}
	fs, err = ParseFilterArgs([]any{
		map[string]any{"dim": "page", "op": "contains", "value": "/blog"},
		map[string]any{"dim": "country", "values": []any{"FR", "DE"}},
	})
	if err != nil || len(fs) != 2 || fs[0].Op != OpContains || fs[1].Op != OpIs || len(fs[1].Values) != 2 {
		t.Fatalf("list: %v %+v", err, fs)
	}
	if _, err := ParseFilterArgs("nope"); err == nil {
		t.Error("expected an error")
	}
}

func TestWhereBindsEveryValue(t *testing.T) {
	q := Query{
		From: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC), To: time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC),
		TZ: time.UTC,
		Filters: Filters{
			{Dim: "country", Op: OpIs, Values: []string{"FR", "DE"}},
			{Dim: "page", Op: OpNotContains, Values: []string{"'; DROP TABLE events; --"}},
			{Dim: "hour_of_day", Op: OpIs, Values: []string{"9"}},
			{Dim: "exit_page", Op: OpIsNot, Values: []string{"/pricing"}},
			{Dim: "goal", Op: OpIs, Values: []string{"g1"}},
			{Dim: "event", Op: OpIs, Values: []string{"Signup"}},
		},
		Goals: map[string]goals.Matcher{"g1": {Kind: "page", Match: "/thanks"}},
	}
	where, p := q.where()
	for _, want := range []string{
		"country IN ({f0_0:String}, {f0_1:String})",
		"NOT (positionCaseInsensitiveUTF8(pathname, {f1_0:String}) > 0)",
		"toString(toHour(ts, 'UTC')) = {f2_0:String}",
		"session_id NOT IN (SELECT session_id FROM events WHERE " + ch.SiteFilter,
		"HAVING argMax(pathname, ts) = {f3_0:String}",
		"pathname = {f4_0:String}",
		"name = {f5_0:String}",
	} {
		if !strings.Contains(where, want) {
			t.Errorf("where lacks %q:\n%s", want, where)
		}
	}
	if strings.Contains(where, "DROP") {
		t.Fatal("a filter value reached the SQL text")
	}
	if p["f1_0"] != "'; DROP TABLE events; --" || p["f4_0"] != "/thanks" {
		t.Errorf("params: %v", p)
	}
	// Every subquery is scoped to the site.
	if strings.Count(where, ch.SiteFilter) != 1+3 {
		t.Errorf("expected the site filter in the query and each of the 3 visit subqueries:\n%s", where)
	}
}

func TestUnknownGoalMatchesNothing(t *testing.T) {
	q := Query{TZ: time.UTC, Filters: Filters{{Dim: "goal", Op: OpIs, Values: []string{"missing"}}}}
	where, _ := q.where()
	if !strings.Contains(where, "AND (0)") {
		t.Errorf("unknown goal should match nothing:\n%s", where)
	}
}

func TestAggWhere(t *testing.T) {
	raw := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	q := Query{From: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC), To: time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC), RawFrom: raw}
	if !q.UsesAggregates() || q.NeedsRawData() {
		t.Fatal("an unfiltered old period should use the aggregates")
	}
	q.Filters = Filters{{Dim: "country", Op: OpIs, Values: []string{"FR"}}}
	if w, p, ok := q.aggWhere(); !ok || !strings.Contains(w, "dim = {dim:String} AND value = {value:String}") || p["value"] != "FR" {
		t.Fatalf("single is filter: %v %s %v", ok, w, p)
	}
	q.Filters = Filters{{Dim: "country", Op: OpIsNot, Values: []string{"FR"}}}
	if q.UsesAggregates() || !q.NeedsRawData() {
		t.Fatal("is_not can't be answered from the aggregates")
	}
	q.From = raw
	if q.UsesAggregates() || q.NeedsRawData() {
		t.Fatal("a recent period reads the raw events")
	}
}

func TestBucketStarts(t *testing.T) {
	tz, _ := time.LoadLocation("Europe/Paris")
	q := Query{From: time.Date(2026, 10, 15, 0, 0, 0, 0, tz), To: time.Date(2026, 12, 1, 0, 0, 0, 0, tz), TZ: tz}
	_, start, step, err := q.bucket("week", "ts")
	if err != nil || start.Weekday() != time.Monday || !start.Equal(time.Date(2026, 10, 12, 0, 0, 0, 0, tz)) {
		t.Fatalf("week start: %v %v", start, err)
	}
	if next := step(start); !next.Equal(time.Date(2026, 10, 19, 0, 0, 0, 0, tz)) {
		t.Errorf("week step: %v", next)
	}
	_, start, step, _ = q.bucket("month", "ts")
	if !start.Equal(time.Date(2026, 10, 1, 0, 0, 0, 0, tz)) || !step(start).Equal(time.Date(2026, 11, 1, 0, 0, 0, 0, tz)) {
		t.Errorf("month: %v", start)
	}
	if _, _, _, err := q.bucket("year", "ts"); err == nil {
		t.Error("expected an error for an unknown interval")
	}
}
