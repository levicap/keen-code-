package objstore

import (
	"context"
	"errors"
	"io"
	"os"
	"strings"
	"testing"
)

// exercise runs the same checks against any Store.
func exercise(t *testing.T, s Store) {
	t.Helper()
	ctx := context.Background()
	put := func(key, body string) {
		if err := s.Put(ctx, key, strings.NewReader(body), int64(len(body)), "text/plain"); err != nil {
			t.Fatalf("put %s: %v", key, err)
		}
	}
	put("exports/org1/site1/a.zip", "alpha")
	put("exports/org1/site1/b.zip", "beta")
	put("exports/org1/site2/c.zip", "gamma")

	r, n, err := s.Get(ctx, "exports/org1/site1/a.zip")
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(r)
	r.Close()
	if string(b) != "alpha" || n != 5 {
		t.Fatalf("got %q (%d bytes)", b, n)
	}
	if _, _, err := s.Get(ctx, "exports/org1/missing.zip"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing object: %v", err)
	}

	if err := s.DeletePrefix(ctx, "exports/org1/site1/"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.Get(ctx, "exports/org1/site1/b.zip"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("deleted object still readable: %v", err)
	}
	if r, _, err := s.Get(ctx, "exports/org1/site2/c.zip"); err != nil {
		t.Fatalf("sibling prefix affected: %v", err)
	} else {
		r.Close()
	}
	if err := s.DeletePrefix(ctx, ""); err == nil {
		t.Fatal("empty prefix accepted")
	}
}

func TestDir(t *testing.T) {
	d, err := NewDir(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	exercise(t, d)
	if err := d.Put(context.Background(), "../escape", strings.NewReader("x"), 1, ""); err == nil {
		t.Fatal("path traversal accepted")
	}
}

// TestS3 runs against a real S3-compatible service when KEEN_TEST_S3_URL
// is set (e.g. SeaweedFS from deploy/docker-compose.dev.yml).
func TestS3(t *testing.T) {
	raw := os.Getenv("KEEN_TEST_S3_URL")
	if raw == "" {
		t.Skip("KEEN_TEST_S3_URL not set")
	}
	s, err := Open(context.Background(), raw)
	if err != nil {
		t.Fatal(err)
	}
	exercise(t, s)
	_ = s.DeletePrefix(context.Background(), "exports/org1/")
}
