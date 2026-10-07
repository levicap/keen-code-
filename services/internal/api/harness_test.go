//go:build integration

package api_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/api"
	"keen/internal/auth"
	"keen/internal/ch"
	"keen/internal/config"
	"keen/internal/db"
	"keen/internal/mail"
	"keen/internal/objstore"
)

const appOrigin = "http://app.test"

// env is one isolated API instance backed by throwaway Postgres and
// ClickHouse databases.
type env struct {
	t      *testing.T
	srv    *httptest.Server
	api    *api.API
	auth   *auth.Service
	mailer *mail.Recorder
	pool   *pgxpool.Pool
	ch     driver.Conn
	cfg    config.Config
	stripe *fakeStripe
}

func chAdminURL() string {
	if u := os.Getenv("KEEN_TEST_CH_URL"); u != "" {
		return u
	}
	return "clickhouse://keen:keen@localhost:9000/keen"
}

func adminURL() string {
	if u := os.Getenv("KEEN_TEST_PG_URL"); u != "" {
		return u
	}
	return "postgres://keen:keen@localhost:5432/keen?sslmode=disable"
}

func newEnv(t *testing.T) *env {
	t.Helper()
	ctx := context.Background()

	admin, err := pgx.Connect(ctx, adminURL())
	if err != nil {
		t.Fatalf("connect postgres (is `pnpm db:up` running?): %v", err)
	}
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	dbName := "keen_test_" + hex.EncodeToString(b)
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+dbName); err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(adminURL())
	u.Path = "/" + dbName
	testURL := u.String()

	if _, err := db.MigratePostgres(ctx, testURL); err != nil {
		t.Fatal(err)
	}

	chAdmin, err := ch.Open(ctx, chAdminURL())
	if err != nil {
		t.Fatalf("connect clickhouse (is `pnpm db:up` running?): %v", err)
	}
	if err := chAdmin.Exec(ctx, "CREATE DATABASE "+dbName); err != nil {
		t.Fatal(err)
	}
	cu, _ := url.Parse(chAdminURL())
	cu.Path = "/" + dbName
	if _, err := db.MigrateClickHouse(ctx, cu.String()); err != nil {
		t.Fatal(err)
	}
	chConn, err := ch.Open(ctx, cu.String())
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.OpenPostgres(ctx, testURL)
	if err != nil {
		t.Fatal(err)
	}

	fs := newFakeStripe(t)
	cfg := config.Config{
		Env: "test", AppOrigin: appOrigin, SessionTTL: time.Hour,
		MasterKey:    bytes.Repeat([]byte{1}, 32),
		PublicAPIURL: "https://api.keenanalytics.test",
		StripeAPIURL: fs.srv.URL,
		// The platform admin page is open to this account only.
		PlatformAdmins: []string{"platform-admin@example.com"},
		// Exports go to a per-test directory, or to S3 when KEEN_TEST_S3_URL is set.
		ObjectStoreURL: "file://" + filepath.ToSlash(t.TempDir()),
	}
	if u := os.Getenv("KEEN_TEST_S3_URL"); u != "" {
		cfg.ObjectStoreURL = u
	}
	rec := &mail.Recorder{}
	var logOut io.Writer = io.Discard
	if os.Getenv("KEEN_TEST_LOG") != "" { // surface server errors while debugging tests
		logOut = os.Stderr
	}
	log := slog.New(slog.NewTextHandler(logOut, nil))
	a, authSvc, err := api.Build(cfg, log, pool, chConn, rec)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(a)
	t.Cleanup(func() {
		srv.Close()
		authSvc.FlushMail()
		pool.Close()
		chConn.Close()
		_ = chAdmin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+dbName)
		chAdmin.Close()
		_, _ = admin.Exec(context.Background(), "DROP DATABASE "+dbName+" WITH (FORCE)")
		admin.Close(context.Background())
	})
	return &env{t: t, srv: srv, api: a, auth: authSvc, mailer: rec, pool: pool, ch: chConn, cfg: cfg, stripe: fs}
}

// client is a browser-like client: cookie jar, dashboard Origin and CSRF token.
type client struct {
	e    *env
	http *http.Client
	csrf string
}

// objects opens the env's object store.
func (e *env) objects() objstore.Store {
	e.t.Helper()
	s, err := objstore.Open(context.Background(), e.cfg.ObjectStoreURL)
	if err != nil {
		e.t.Fatal(err)
	}
	return s
}

func (e *env) client() *client {
	jar, _ := cookiejar.New(nil)
	return &client{e: e, http: &http.Client{Jar: jar}}
}

type resp struct {
	Status int
	Body   map[string]any
	Raw    string
}

func (c *client) do(method, path string, body any) resp {
	c.e.t.Helper()
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, c.e.srv.URL+path, rdr)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Origin", appOrigin)
	if c.csrf != "" {
		req.Header.Set("X-CSRF-Token", c.csrf)
	}
	res, err := c.http.Do(req)
	if err != nil {
		c.e.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := resp{Status: res.StatusCode, Raw: string(raw)}
	_ = json.Unmarshal(raw, &out.Body)
	if tok, ok := out.Body["csrf_token"].(string); ok {
		c.csrf = tok
	}
	if sess, ok := out.Body["session"].(map[string]any); ok {
		if tok, ok := sess["csrf_token"].(string); ok {
			c.csrf = tok
		}
	}
	return out
}

func (c *client) must(status int, method, path string, body any) resp {
	c.e.t.Helper()
	r := c.do(method, path, body)
	if r.Status != status {
		c.e.t.Fatalf("%s %s: status %d, want %d: %s", method, path, r.Status, status, r.Raw)
	}
	return r
}

var tokenRE = regexp.MustCompile(`token=([A-Za-z0-9_\-%]+)`)

// lastToken returns the token from the most recent email sent to addr.
func (e *env) lastToken(addr string) string {
	e.t.Helper()
	e.auth.FlushMail()
	msgs := e.mailer.Messages()
	for i := len(msgs) - 1; i >= 0; i-- {
		if msgs[i].To == addr {
			m := tokenRE.FindStringSubmatch(msgs[i].Text)
			if m == nil {
				e.t.Fatalf("latest email to %s has no token: %q", addr, msgs[i].Subject)
			}
			tok, _ := url.QueryUnescape(m[1])
			return tok
		}
	}
	e.t.Fatalf("no email sent to %s", addr)
	return ""
}

func (e *env) lastSubject(addr string) string {
	e.auth.FlushMail()
	msgs := e.mailer.Messages()
	for i := len(msgs) - 1; i >= 0; i-- {
		if msgs[i].To == addr {
			return msgs[i].Subject
		}
	}
	return ""
}

// user is a signed-up account with its personal organization.
type user struct {
	*client
	ID    string
	Email string
	OrgID string
}

func (e *env) signup(email string) *user {
	e.t.Helper()
	c := e.client()
	c.must(http.StatusAccepted, "POST", "/api/v1/auth/signup", map[string]any{"email": email, "name": "Test", "accepted_terms": true, "birth_date": "1990-01-15"})
	r := c.must(http.StatusCreated, "POST", "/api/v1/auth/signup/complete",
		map[string]string{"token": e.lastToken(email), "password": "a long password 1"})
	u := &user{client: c, Email: email, ID: r.Body["user"].(map[string]any)["id"].(string)}
	orgs := c.must(http.StatusOK, "GET", "/api/v1/orgs", nil).Body["organizations"].([]any)
	if len(orgs) != 1 {
		e.t.Fatalf("expected 1 personal org, got %d", len(orgs))
	}
	u.OrgID = orgs[0].(map[string]any)["id"].(string)
	return u
}

func (u *user) createSite(domain string) map[string]any {
	u.e.t.Helper()
	return u.must(http.StatusCreated, "POST", "/api/v1/orgs/"+u.OrgID+"/sites",
		map[string]string{"name": domain, "domain": domain, "timezone": "Europe/Paris", "currency": "eur"}).Body
}

func fillPattern(pattern string, params map[string]string) string {
	out := pattern
	for k, v := range params {
		out = strings.ReplaceAll(out, "{"+k+"}", v)
	}
	return out
}
