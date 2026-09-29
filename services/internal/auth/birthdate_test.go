package auth

import (
	"testing"
	"time"
)

func TestParseBirthDate(t *testing.T) {
	now := time.Date(2026, 9, 29, 15, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		in string
		ok bool
	}{
		{"2008-09-29", true},  // 18 today
		{"2008-09-30", false}, // 18 tomorrow
		{"1990-01-15", true},
		{"2008-02-29", true},  // leap day, adult since 1 March 2026
		{"2030-01-01", false}, // future
		{"1890-01-01", false}, // implausible
		{"29/09/2008", false}, // wrong format
		{"", false},
		{"2008-02-30", false}, // not a date
	} {
		_, msg := ParseBirthDate(c.in, now)
		if (msg == "") != c.ok {
			t.Errorf("%q: ok=%v msg=%q", c.in, c.ok, msg)
		}
	}
}
