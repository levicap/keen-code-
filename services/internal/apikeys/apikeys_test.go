package apikeys

import (
	"bytes"
	"strings"
	"testing"
)

func TestKeyFormatAndHash(t *testing.T) {
	pepper := Pepper(bytes.Repeat([]byte{7}, 32))
	key := Prefix + strings.Repeat("a", 52)
	if !LooksLikeKey(key) {
		t.Fatal("well-formed key rejected")
	}
	for _, bad := range []string{"", "keen_sk_short", "sk_live_" + strings.Repeat("a", 52), Prefix + strings.Repeat("A", 52), Prefix + strings.Repeat("1", 52)} {
		if LooksLikeKey(bad) {
			t.Errorf("%q accepted", bad)
		}
	}
	if !bytes.Equal(Hash(pepper, key), Hash(pepper, key)) {
		t.Fatal("hash not deterministic")
	}
	if bytes.Equal(Hash(pepper, key), Hash(Pepper(bytes.Repeat([]byte{8}, 32)), key)) {
		t.Fatal("hash does not depend on the pepper")
	}
}
