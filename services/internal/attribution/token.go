// Package attribution links Stripe payments to the anonymous session that
// led to them, and computes first-touch attribution.
//
// The link is a "ref" token the tracker obtains (keen.ref()) and the site
// passes to Stripe as client_reference_id or metadata.keen_ref. It holds
// only a site-scoped session and visitor hash and an expiry, authenticated
// with the site's key; it identifies no person and is useless on other sites.
package attribution

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"time"

	"github.com/google/uuid"
)

// TokenTTL bounds how long after a visit a checkout can still be attributed to it.
const TokenTTL = 48 * time.Hour

const (
	tokenVersion = 1
	payloadLen   = 1 + 16 + 8 + 8 + 8 // version, site, session, visitor, expiry
	macLen       = 16
)

type Ref struct {
	SiteID    uuid.UUID
	SessionID uint64
	VisitorID uint64
	Expires   time.Time
}

// Sign encodes and authenticates ref with the site key.
func Sign(siteKey []byte, ref Ref) string {
	b := make([]byte, payloadLen, payloadLen+macLen)
	b[0] = tokenVersion
	copy(b[1:17], ref.SiteID[:])
	binary.BigEndian.PutUint64(b[17:25], ref.SessionID)
	binary.BigEndian.PutUint64(b[25:33], ref.VisitorID)
	binary.BigEndian.PutUint64(b[33:41], uint64(ref.Expires.Unix()))
	return base64.RawURLEncoding.EncodeToString(append(b, mac(siteKey, b)...))
}

var (
	ErrMalformed = errors.New("attribution: malformed ref")
	ErrInvalid   = errors.New("attribution: ref signature invalid or for another site")
	ErrExpired   = errors.New("attribution: ref expired")
)

// Verify checks a token for siteID. `at` is when the checkout happened (the
// Stripe object's creation time), so late webhook delivery doesn't matter.
func Verify(siteKey []byte, siteID uuid.UUID, token string, at time.Time) (Ref, error) {
	b, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || len(b) != payloadLen+macLen || b[0] != tokenVersion {
		return Ref{}, ErrMalformed
	}
	payload, sig := b[:payloadLen], b[payloadLen:]
	if !hmac.Equal(sig, mac(siteKey, payload)) {
		return Ref{}, ErrInvalid
	}
	ref := Ref{
		SessionID: binary.BigEndian.Uint64(payload[17:25]),
		VisitorID: binary.BigEndian.Uint64(payload[25:33]),
		Expires:   time.Unix(int64(binary.BigEndian.Uint64(payload[33:41])), 0).UTC(),
	}
	copy(ref.SiteID[:], payload[1:17])
	if ref.SiteID != siteID {
		return Ref{}, ErrInvalid
	}
	if at.After(ref.Expires) {
		return Ref{}, ErrExpired
	}
	return ref, nil
}

func mac(key, payload []byte) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte("secrito/ref/v1"))
	h.Write(payload)
	return h.Sum(nil)[:macLen]
}

// CustomerRef maps a Stripe identifier (customer "cus_…" or payment intent
// "pi_…") to the site-scoped reference stored in analytics. The raw Stripe
// ID is never stored.
func CustomerRef(siteKey []byte, stripeID string) string {
	h := hmac.New(sha256.New, siteKey)
	h.Write([]byte("secrito/customer/v1:"))
	h.Write([]byte(stripeID))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil)[:16])
}
