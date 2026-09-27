package attribution

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestRefRoundTrip(t *testing.T) {
	key := []byte("site-key-a")
	site := uuid.New()
	now := time.Now()
	in := Ref{SiteID: site, SessionID: 42, VisitorID: 7, Expires: now.Add(TokenTTL).Truncate(time.Second).UTC()}
	tok := Sign(key, in)
	if len(tok) > 200 {
		t.Fatalf("token too long for client_reference_id: %d", len(tok))
	}
	out, err := Verify(key, site, tok, now)
	if err != nil || out != in {
		t.Fatalf("round trip: %+v, %v", out, err)
	}
}

func TestRefRejections(t *testing.T) {
	key := []byte("site-key-a")
	site := uuid.New()
	now := time.Now()
	tok := Sign(key, Ref{SiteID: site, SessionID: 1, VisitorID: 2, Expires: now.Add(time.Hour)})

	if _, err := Verify([]byte("other-key"), site, tok, now); err != ErrInvalid {
		t.Errorf("wrong key: %v", err)
	}
	if _, err := Verify(key, uuid.New(), tok, now); err != ErrInvalid {
		t.Errorf("wrong site: %v", err)
	}
	if _, err := Verify(key, site, tok, now.Add(2*time.Hour)); err != ErrExpired {
		t.Errorf("expired: %v", err)
	}
	for _, bad := range []string{"", "not-base64!", tok[:len(tok)-2], strings.Repeat("A", len(tok))} {
		if _, err := Verify(key, site, bad, now); err == nil {
			t.Errorf("accepted malformed token %q", bad)
		}
	}
	// Flip one payload character.
	b := []byte(tok)
	b[5] ^= 1
	if _, err := Verify(key, site, string(b), now); err == nil {
		t.Error("accepted tampered token")
	}
}

func TestCustomerRefScopedToSite(t *testing.T) {
	if CustomerRef([]byte("a"), "cus_123") == CustomerRef([]byte("b"), "cus_123") {
		t.Fatal("customer refs must differ between sites")
	}
	if strings.Contains(CustomerRef([]byte("a"), "cus_123"), "cus_") {
		t.Fatal("customer ref leaks the Stripe ID")
	}
}
