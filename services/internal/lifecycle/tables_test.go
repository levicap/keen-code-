package lifecycle

import (
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

// TestEveryClickHouseTableIsCovered fails when a migration adds a table that
// deletion, retention and export don't know about.
func TestEveryClickHouseTableIsCovered(t *testing.T) {
	files, err := filepath.Glob(filepath.Join("..", "..", "migrations", "clickhouse", "*.sql"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no ClickHouse migrations found: %v", err)
	}
	known := map[string]bool{}
	for _, tb := range siteTables {
		known[tb.Name] = true
	}
	create := regexp.MustCompile(`(?i)CREATE TABLE (?:IF NOT EXISTS )?([a-z_][a-z0-9_]*)`)
	found := 0
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range create.FindAllStringSubmatch(string(b), -1) {
			found++
			if !known[m[1]] {
				t.Errorf("%s creates table %s, which lifecycle.siteTables does not list", filepath.Base(f), m[1])
			}
		}
	}
	if found < len(siteTables) {
		t.Errorf("found %d tables in migrations but siteTables lists %d", found, len(siteTables))
	}
}
