package collector

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"keen/internal/apikeys"
)

type botMemory struct {
	rows []BotRequest
	full bool
}

func (s *botMemory) Add(r BotRequest) bool {
	if s.full {
		return false
	}
	s.rows = append(s.rows, r)
	return true
}

type botVerification struct{}

func (botVerification) Verified(name, ip string) bool { return name == "GPTBot" && ip == "192.0.2.1" }

type denyBots struct{}

func (denyBots) Allow(string) bool { return false }

type keyedBotSite struct {
	fakeSites
	key      []byte
	selected *Site
}

func (s keyedBotSite) SiteForKey(hash []byte) (*Site, bool) {
	return s.selected, bytes.Equal(s.key, hash)
}

func TestBotPageviewsSeparateFromHumans(t *testing.T) {
	s := site("s1", "example.com")
	s.RespectGPC = true
	h, human := newTestHandler(fakeSites{"s1": s}, time.Now())
	bots := &botMemory{}
	h.Bots = bots
	h.BotVerifier = botVerification{}
	send(h, `{"s":"s1","p":"/pricing?email=secret@example.com#fragment"}`, "https://example.com", "192.0.2.1", "GPTBot/1.0")
	if len(human.events) != 0 || len(bots.rows) != 1 {
		t.Fatalf("human=%d bots=%d", len(human.events), len(bots.rows))
	}
	row := bots.rows[0]
	if row.Crawler != "GPTBot" || row.Category != "ai_training" || row.Pathname != "/pricing" || !row.Verified || row.Requests != 1 || row.TS.Second() != 0 {
		t.Fatalf("bad aggregate: %+v", row)
	}
	// Identity/host/GPC gates and custom-event exclusion apply before recording.
	for _, body := range []string{`{"s":"bad","p":"/"}`, `{"s":"s1","p":"/","n":"purchase"}`} {
		send(h, body, "https://example.com", "192.0.2.1", "GPTBot")
	}
	send(h, `{"s":"s1","p":"/"}`, "https://other.com", "192.0.2.1", "GPTBot")
	send(h, `{"s":"s1","p":"/"}`, "https://example.com", "192.0.2.1", "GPTBot", "Sec-GPC", "1")
	h.SiteRate = denyBots{}
	send(h, `{"s":"s1","p":"/"}`, "https://example.com", "192.0.2.1", "GPTBot")
	if len(bots.rows) != 1 {
		t.Fatal("excluded request entered bot aggregates")
	}
	h.SiteRate = allowAll{}
	send(h, `{"s":"s1","p":"/"}`, "https://example.com", "192.0.2.1", chromeUA)
	if len(human.events) != 1 || len(bots.rows) != 1 {
		t.Fatal("human traffic mixed with bots")
	}
	h.DataCenters = fakeDataCenters{"192.0.2.2": true}
	send(h, `{"s":"s1","p":"/"}`, "https://example.com", "192.0.2.2", chromeUA)
	if len(bots.rows) != 2 || bots.rows[1].Category != "suspected" || bots.rows[1].Verified {
		t.Fatal("data-center heuristic was verified or lost")
	}
}

func TestServerBotIngestion(t *testing.T) {
	s := site("s1", "example.com")
	h, human := newTestHandler(fakeSites{"s1": s}, time.Now())
	h.KeyPepper = []byte("test-pepper")
	h.KeyRate = allowAll{}
	key := apikeys.Prefix + strings.Repeat("a", 52)
	h.Sites = keyedBotSite{fakeSites{"s1": s}, apikeys.Hash(h.KeyPepper, key), s}
	bots := &botMemory{}
	h.Bots = bots
	h.BotVerifier = botVerification{}
	post := func(body, key, origin string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/api/v1/bot-events", strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+key)
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		mux := http.NewServeMux()
		h.Routes(mux)
		mux.ServeHTTP(w, r)
		return w
	}
	valid := `{"hostname":"example.com","path":"/pricing?token=secret#fragment","user_agent":"GPTBot/1.0","client_ip":"192.0.2.1"}`
	if w := post(valid, key, ""); w.Code != 202 || !strings.Contains(w.Body.String(), `"recorded":true`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if len(bots.rows) != 1 || bots.rows[0].Pathname != "/pricing" || !bots.rows[0].Verified || len(human.events) != 0 {
		t.Fatalf("bad forwarding: %+v", bots.rows)
	}
	for _, tc := range []struct {
		body, key, origin string
		code              int
	}{
		{valid, "", "", 401}, {valid, apikeys.Prefix + strings.Repeat("b", 52), "", 401}, {valid, key, "https://example.com", 403},
		{strings.Replace(valid, "example.com", "other.com", 1), key, "", 403},
		{strings.Replace(valid, "192.0.2.1", "not-an-ip", 1), key, "", 422},
		{strings.Replace(valid, "/pricing?token=secret#fragment", "//evil.com", 1), key, "", 422},
		{`{`, key, "", 422}, {strings.Repeat("x", maxBody+1), key, "", 413},
	} {
		if w := post(tc.body, tc.key, tc.origin); w.Code != tc.code {
			t.Errorf("got %d want %d: %s", w.Code, tc.code, w.Body)
		}
	}
	if len(bots.rows) != 1 {
		t.Fatal("rejected requests entered storage")
	}
	if w := post(strings.Replace(valid, "GPTBot/1.0", chromeUA, 1), key, ""); w.Code != 202 || !strings.Contains(w.Body.String(), `"recorded":false`) {
		t.Fatalf("human forwarding: %d %s", w.Code, w.Body)
	}
	h.DataCenters = fakeDataCenters{"192.0.2.1": true}
	if w := post(strings.Replace(valid, "GPTBot/1.0", chromeUA, 1), key, ""); w.Code != 202 || len(bots.rows) != 2 || bots.rows[1].Category != "suspected" || bots.rows[1].Verified {
		t.Fatalf("forwarded data-center heuristic: %d %+v", w.Code, bots.rows)
	}
	bots.full = true
	if w := post(valid, key, ""); w.Code != 503 {
		t.Fatalf("queue full returned %d", w.Code)
	}
	h.KeyRate = denyBots{}
	if w := post(valid, key, ""); w.Code != 429 {
		t.Fatalf("rate limit returned %d", w.Code)
	}
}

func TestCrawlerSDKKeepsBrowserHumansAndAvoidsDuplicateBots(t *testing.T) {
	s := site("s1", "example.com")
	s.CrawlerSDK = true
	h, human := newTestHandler(fakeSites{"s1": s}, time.Now())
	bots := &botMemory{}
	h.Bots = bots
	send(h, `{"s":"s1","p":"/pricing"}`, "https://example.com", "192.0.2.1", "GPTBot/1.0")
	if len(bots.rows) != 0 || len(human.events) != 0 {
		t.Fatal("browser duplicated server-authoritative crawler")
	}
	send(h, `{"s":"s1","p":"/pricing"}`, "https://example.com", "192.0.2.1", chromeUA)
	if len(human.events) != 1 {
		t.Fatal("server integration disabled normal browser tracking")
	}
	s.CrawlerSDK = false
	send(h, `{"s":"s1","p":"/pricing"}`, "https://example.com", "192.0.2.1", "GPTBot/1.0")
	if len(bots.rows) != 1 {
		t.Fatal("script-only bot collection no longer works")
	}
}
