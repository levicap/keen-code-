package tenant

import "testing"

func TestRoleAtLeast(t *testing.T) {
	cases := []struct {
		role, min Role
		want      bool
	}{
		{Owner, Viewer, true},
		{Owner, Owner, true},
		{Admin, Owner, false},
		{Admin, Admin, true},
		{Viewer, Admin, false},
		{Role("root"), Viewer, false},
		{Role(""), Viewer, false},
	}
	for _, c := range cases {
		if got := c.role.AtLeast(c.min); got != c.want {
			t.Errorf("%q.AtLeast(%q) = %v, want %v", c.role, c.min, got, c.want)
		}
	}
}
