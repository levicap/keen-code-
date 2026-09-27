// Package privacycheck holds repository-wide tests that enforce Keen Analytics' data
// minimization rules mechanically, so a regression fails CI instead of relying
// on review.
package privacycheck

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// Identifiers that must never appear as columns in the analytics database.
var forbiddenColumns = []string{
	"ip", "ip_address", "raw_ip", "remote_addr", "client_ip",
	"user_agent", "ua_string",
	"email", "phone", "first_name", "last_name", "full_name",
	"latitude", "longitude", "lat", "lon", "lng", "city", "postal_code", "zip",
	"fingerprint", "canvas_hash", "password",
}

func servicesRoot(t *testing.T) string {
	t.Helper()
	wd, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	return filepath.Join(wd, "..", "..")
}

func TestClickHouseSchemaHasNoPersonalDataColumns(t *testing.T) {
	dir := filepath.Join(servicesRoot(t), "migrations", "clickhouse")
	files, err := filepath.Glob(filepath.Join(dir, "*.sql"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no ClickHouse migrations found in %s: %v", dir, err)
	}
	comment := regexp.MustCompile(`--.*`)
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		sql := strings.ToLower(comment.ReplaceAllString(string(b), ""))
		for _, col := range forbiddenColumns {
			if regexp.MustCompile(`\b` + col + `\b`).MatchString(sql) {
				t.Errorf("%s mentions forbidden identifier %q; analytics tables must not hold personal data", filepath.Base(f), col)
			}
		}
	}
}

// Client addresses may only be read through httpx.ClientAddr, whose contract
// forbids logging or storing them.
func TestClientAddressIsOnlyReadInOnePlace(t *testing.T) {
	root := servicesRoot(t)
	allowed := map[string]string{
		filepath.Join("internal", "httpx", "client.go"): "the one sanctioned reader",
		filepath.Join("cmd", "seed", "main.go"):         "dev tool: sets X-Forwarded-For on synthetic requests, reads nothing",
	}
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		rel, _ := filepath.Rel(root, path)
		if _, ok := allowed[rel]; ok {
			return nil
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		src := string(b)
		for _, needle := range []string{".RemoteAddr", `"X-Forwarded-For"`, `"X-Real-Ip"`, `"CF-Connecting-IP"`} {
			if strings.Contains(src, needle) {
				t.Errorf("%s reads the client address (%s) directly; use httpx.ClientAddr and never log or store it", rel, needle)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// Log calls must not attach IPs, user agents or emails as attributes.
func TestLogsDoNotCarryPersonalData(t *testing.T) {
	root := servicesRoot(t)
	logCall := regexp.MustCompile(`\.(Info|Warn|Error|Debug)\([^\n]*"(ip|client_ip|remote_addr|user_agent|ua|email|referrer)"`)
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if m := logCall.FindString(string(b)); m != "" {
			rel, _ := filepath.Rel(root, path)
			t.Errorf("%s logs personal data: %s", rel, m)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
