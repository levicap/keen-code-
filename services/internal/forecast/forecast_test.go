package forecast

import (
	"testing"
	"time"
)

func TestWeekOf(t *testing.T) {
	paris, _ := time.LoadLocation("Europe/Paris")
	// Sunday 23:30 in Paris is still the week that started Monday the 21st…
	w := WeekOf(time.Date(2026, 9, 27, 21, 30, 0, 0, time.UTC), paris)
	if w.Start.Format(time.DateOnly) != "2026-09-21" || w.End.Format(time.DateOnly) != "2026-09-28" {
		t.Fatalf("week = %v – %v", w.Start, w.End)
	}
	// …and Monday 00:30 Paris time starts the next one, though it's Sunday in UTC.
	w = WeekOf(time.Date(2026, 9, 27, 22, 30, 0, 0, time.UTC), paris)
	if w.Start.Format(time.DateOnly) != "2026-09-28" {
		t.Fatalf("next week = %v", w.Start)
	}
	if got := w.LocksAt(); !got.Equal(time.Date(2026, 9, 29, 0, 0, 0, 0, paris)) {
		t.Fatalf("locks at %v", got)
	}
}

func TestScore(t *testing.T) {
	for _, tc := range []struct{ guess, actual, want float64 }{
		{1000, 1000, 100},
		{900, 1000, 90},
		{1100, 1000, 90},
		{3000, 1000, 0},
		{0, 0, 100},
		{5, 0, 0},
	} {
		if got := Score(tc.guess, tc.actual); got != tc.want {
			t.Errorf("Score(%v, %v) = %v, want %v", tc.guess, tc.actual, got, tc.want)
		}
	}
	r, ar := 800.0, 1000.0
	if got := EntryScore(1000, 1000, &r, &ar); got != 90 {
		t.Errorf("visitors 100 + revenue 80 should average 90, got %v", got)
	}
	if got := EntryScore(900, 1000, nil, &ar); got != 90 {
		t.Errorf("no revenue guess: visitors only, got %v", got)
	}
}
