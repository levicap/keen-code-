package secretbox

import (
	"bytes"
	"testing"
)

func TestSealOpenRoundTrip(t *testing.T) {
	b, err := New(bytes.Repeat([]byte{7}, 32))
	if err != nil {
		t.Fatal(err)
	}
	ct, err := b.Seal([]byte("sk_test_123"), "stripe_key:site-a")
	if err != nil {
		t.Fatal(err)
	}
	pt, err := b.Open(ct, "stripe_key:site-a")
	if err != nil || string(pt) != "sk_test_123" {
		t.Fatalf("round trip failed: %q %v", pt, err)
	}
}

func TestOpenRejectsWrongContext(t *testing.T) {
	b, _ := New(bytes.Repeat([]byte{7}, 32))
	ct, _ := b.Seal([]byte("secret"), "site_key:a")
	if _, err := b.Open(ct, "site_key:b"); err != ErrDecrypt {
		t.Fatalf("expected ErrDecrypt when associated data differs, got %v", err)
	}
	ct[len(ct)-1] ^= 1
	if _, err := b.Open(ct, "site_key:a"); err != ErrDecrypt {
		t.Fatalf("expected ErrDecrypt for tampered ciphertext, got %v", err)
	}
}

func TestNewRejectsShortKey(t *testing.T) {
	if _, err := New([]byte("short")); err == nil {
		t.Fatal("expected error for short key")
	}
}
