package auth

import (
	"strings"
	"testing"
)

func TestHashAndVerifyPassword(t *testing.T) {
	h, err := HashPassword("correct horse battery")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(h, "$argon2id$v=19$") {
		t.Fatalf("unexpected hash format: %s", h)
	}
	ok, err := VerifyPassword("correct horse battery", h)
	if err != nil || !ok {
		t.Fatalf("valid password rejected: %v", err)
	}
	ok, err = VerifyPassword("wrong horse battery", h)
	if err != nil || ok {
		t.Fatalf("invalid password accepted: %v", err)
	}
	h2, _ := HashPassword("correct horse battery")
	if h == h2 {
		t.Fatal("hashes of the same password must differ (salt)")
	}
}

func TestVerifyRejectsMalformedHash(t *testing.T) {
	for _, bad := range []string{"", "plain", "$argon2i$v=19$m=1,t=1,p=1$aa$bb", "$argon2id$v=19$m=x$aa$bb"} {
		if _, err := VerifyPassword("x", bad); err == nil {
			t.Errorf("expected error for %q", bad)
		}
	}
}

func TestValidatePassword(t *testing.T) {
	cases := map[string]bool{
		"short":                  false,
		"long enough pw":         true,
		"me@example.com":         false, // equals email
		strings.Repeat("a", 129): false,
	}
	for pw, ok := range cases {
		if got := ValidatePassword(pw, "me@example.com") == ""; got != ok {
			t.Errorf("ValidatePassword(%q) ok=%v, want %v", pw, got, ok)
		}
	}
}

func TestCSRFTokenBoundToSession(t *testing.T) {
	key := deriveKey([]byte("master"), "csrf")
	if csrfTokenFor(key, "a") == csrfTokenFor(key, "b") {
		t.Fatal("csrf tokens for different sessions must differ")
	}
	if csrfTokenFor(key, "a") != csrfTokenFor(key, "a") {
		t.Fatal("csrf token must be stable for a session")
	}
}
