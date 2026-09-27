package identity

import (
	"bytes"
	"testing"

	"github.com/google/uuid"
)

func TestCookielessIsScopedToSite(t *testing.T) {
	salt := bytes.Repeat([]byte{1}, 32)
	a, b := uuid.New(), uuid.New()
	ua := "Mozilla/5.0"
	if Cookieless(salt, a, "203.0.113.7", ua) == Cookieless(salt, b, "203.0.113.7", ua) {
		t.Fatal("same browser must get unrelated IDs on different sites")
	}
	if Cookieless(salt, a, "203.0.113.7", ua) != Cookieless(salt, a, "203.0.113.7", ua) {
		t.Fatal("ID must be stable within a site and day")
	}
}

func TestCookielessChangesWithSalt(t *testing.T) {
	site := uuid.New()
	d1 := Cookieless(bytes.Repeat([]byte{1}, 32), site, "203.0.113.7", "UA")
	d2 := Cookieless(bytes.Repeat([]byte{2}, 32), site, "203.0.113.7", "UA")
	if d1 == d2 {
		t.Fatal("a new daily salt must produce a new visitor ID")
	}
}

func TestCookielessFieldSeparation(t *testing.T) {
	salt := bytes.Repeat([]byte{1}, 32)
	site := uuid.New()
	// Without separators "1.2.3.4" + "5UA" and "1.2.3.45" + "UA" would collide.
	if Cookieless(salt, site, "1.2.3.4", "5UA") == Cookieless(salt, site, "1.2.3.45", "UA") {
		t.Fatal("ip/user agent boundary is ambiguous")
	}
}

func TestFirstPartyScopedToSiteKey(t *testing.T) {
	id := "abcdefghijklmnopqrstuv"
	if FirstParty([]byte("key-a"), id) == FirstParty([]byte("key-b"), id) {
		t.Fatal("first-party IDs must differ across site keys")
	}
}

func TestValidClientID(t *testing.T) {
	for id, want := range map[string]bool{
		"abcdefghijklmnopqrstuv": true,
		"short":                  false,
		"has space in the id xx": false,
		"<script>alert(1)</scr":  false,
	} {
		if ValidClientID(id) != want {
			t.Errorf("ValidClientID(%q) != %v", id, want)
		}
	}
}
