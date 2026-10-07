//go:build integration

package api_test

import (
	"net/http"
	"testing"
)

// The platform admin stats are for the KEEN_PLATFORM_ADMINS accounts only;
// anyone else, signed in or not, gets 404.
func TestPlatformAdminStats(t *testing.T) {
	e := newEnv(t)
	user := e.signup("someone@example.com")
	user.createSite("someone.example")
	user.must(http.StatusNotFound, "GET", "/api/v1/admin/stats", nil)
	e.client().must(http.StatusUnauthorized, "GET", "/api/v1/admin/stats", nil)

	admin := e.signup("platform-admin@example.com")
	st := admin.must(http.StatusOK, "GET", "/api/v1/admin/stats", nil).Body
	tot := st["totals"].(map[string]any)
	if tot["users"].(float64) != 2 || tot["sites"].(float64) != 1 || tot["orgs"].(float64) < 2 {
		t.Fatalf("totals = %v", tot)
	}
	if nu := st["new_users"].(map[string]any); nu["day"].(float64) != 2 || nu["month"].(float64) != 2 {
		t.Fatalf("new users = %v", nu)
	}
	days := st["days"].([]any)
	if len(days) != 30 || days[29].(map[string]any)["users"].(float64) != 2 || days[29].(map[string]any)["sites"].(float64) != 1 {
		t.Fatalf("last day = %v (of %d)", days[len(days)-1], len(days))
	}
	recent := st["recent_users"].([]any)
	if len(recent) != 2 || recent[1].(map[string]any)["email"] != "someone@example.com" || recent[1].(map[string]any)["sites"].(float64) != 1 {
		t.Fatalf("recent = %v", recent)
	}
	if _, ok := st["activity"].(map[string]any); !ok || st["activity_error"] != nil {
		t.Fatalf("activity = %v (%v)", st["activity"], st["activity_error"])
	}
}
