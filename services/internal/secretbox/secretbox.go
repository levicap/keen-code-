// Package secretbox encrypts small secrets at rest (per-site HMAC keys, Stripe
// keys, webhook secrets) with AES-256-GCM under the service master key.
//
// Ciphertext format: version(1) || nonce(12) || sealed. The associated data
// binds a ciphertext to its purpose and owner (e.g. "site_key:<site id>") so a
// value copied into another row fails to decrypt.
package secretbox

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
)

const version byte = 1

type Box struct{ aead cipher.AEAD }

func New(key []byte) (*Box, error) {
	if len(key) != 32 {
		return nil, fmt.Errorf("secretbox: key must be 32 bytes, got %d", len(key))
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &Box{aead: aead}, nil
}

func (b *Box) Seal(plaintext []byte, associatedData string) ([]byte, error) {
	nonce := make([]byte, b.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	out := append([]byte{version}, nonce...)
	return b.aead.Seal(out, nonce, plaintext, []byte(associatedData)), nil
}

var ErrDecrypt = errors.New("secretbox: decryption failed")

func (b *Box) Open(ciphertext []byte, associatedData string) ([]byte, error) {
	ns := b.aead.NonceSize()
	if len(ciphertext) < 1+ns+b.aead.Overhead() || ciphertext[0] != version {
		return nil, ErrDecrypt
	}
	pt, err := b.aead.Open(nil, ciphertext[1:1+ns], ciphertext[1+ns:], []byte(associatedData))
	if err != nil {
		return nil, ErrDecrypt
	}
	return pt, nil
}
