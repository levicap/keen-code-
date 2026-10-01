//go:build integration

package api_test

import (
	"net/http"
	"testing"
)

func TestPublicSessionCheck(t *testing.T) {
	e := newEnv(t)
	// Signed out: an answer, not an error.
	r := e.client().must(http.StatusOK, "GET", "/api/v1/auth/session", nil)
	if u, ok := r.Body["user"]; !ok || u != nil {
		t.Fatalf("signed out = %s", r.Raw)
	}
	// Signed in: the same body as /auth/me.
	u := e.signup("sess@example.com")
	r = u.must(http.StatusOK, "GET", "/api/v1/auth/session", nil)
	if r.Body["user"].(map[string]any)["email"] != "sess@example.com" || r.Body["csrf_token"] == "" {
		t.Fatalf("signed in = %s", r.Raw)
	}
}
