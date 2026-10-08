//go:build integration

package api_test

import (
	"net/http"
	"strings"
	"testing"

	"keen/internal/auth"
)

// welcomes counts the welcome emails sent to addr.
func (e *env) welcomes(addr string) int {
	e.auth.FlushMail()
	n := 0
	for _, m := range e.mailer.Messages() {
		if m.To == addr && m.Subject == "Welcome to Keen Analytics" {
			n++
		}
	}
	return n
}

// A new account gets one welcome email, whichever way it signed up.
// Returning Google users and invited members don't.
func TestWelcomeEmail(t *testing.T) {
	e := newEnv(t)

	// Email sign-up: welcomed once the account is created, not before.
	u := e.signup("wendy@example.com")
	if n := e.welcomes("wendy@example.com"); n != 1 {
		t.Fatalf("email sign-up: %d welcomes", n)
	}
	e.auth.FlushMail()
	for _, m := range e.mailer.Messages() {
		if m.To == "wendy@example.com" && m.Subject == "Welcome to Keen Analytics" {
			if !strings.Contains(m.Text, e.cfg.AppOrigin+"/app") || !strings.Contains(m.HTML, "Open your dashboard") {
				t.Fatalf("welcome content: %q", m.Text)
			}
		}
	}

	// Google sign-up: welcomed on the first sign-in only.
	e.useGoogle(fakeGoogle(t, auth.GoogleProfile{Sub: "g-w", Email: "gina@example.com", EmailVerified: true, Name: "Gina Lopez"}))
	e.googleSignIn()
	e.googleSignIn()
	if n := e.welcomes("gina@example.com"); n != 1 {
		t.Fatalf("Google sign-up: %d welcomes", n)
	}
	e.auth.FlushMail()
	for _, m := range e.mailer.Messages() {
		if m.To == "gina@example.com" && m.Subject == "Welcome to Keen Analytics" && !strings.Contains(m.Text, "Welcome to Keen Analytics, Gina") {
			t.Fatalf("greeting should use the first name: %q", m.Text)
		}
	}

	// An invited member gets the invitation, not a welcome.
	u.must(http.StatusCreated, "POST", "/api/v1/orgs/"+u.OrgID+"/invitations", map[string]string{"email": "ivan@example.com", "role": "viewer"})
	e.client().must(http.StatusOK, "POST", "/api/v1/invitations/accept", map[string]string{"token": e.lastToken("ivan@example.com"), "password": "ivan password 1"})
	if n := e.welcomes("ivan@example.com"); n != 0 {
		t.Fatalf("invited member got %d welcomes", n)
	}
}
