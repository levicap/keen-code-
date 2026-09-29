package collector

import "testing"

func TestScrollDepth(t *testing.T) {
	for _, c := range []struct {
		in   map[string]any
		want int
		ok   bool
	}{
		{map[string]any{"d": 75.0}, 75, true},
		{map[string]any{"d": 100.0}, 100, true},
		{map[string]any{"d": 0.0}, 0, false},
		{map[string]any{"d": 101.0}, 0, false},
		{map[string]any{"d": 50.5}, 0, false},
		{map[string]any{"d": "75"}, 0, false},
		{nil, 0, false},
	} {
		got, ok := scrollDepth(c.in)
		if got != c.want || ok != c.ok {
			t.Errorf("%v: got %d,%v", c.in, got, ok)
		}
	}
}
