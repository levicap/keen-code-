package collector

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestSessionLifecycle(t *testing.T) {
	m := &MemorySessions{sessions: map[sessionKey]*Session{}, max: 100}
	site := uuid.New()
	t0 := time.Date(2026, 9, 26, 10, 0, 0, 0, time.UTC)
	entries := 0
	entry := func() Entry { entries++; return Entry{Source: "Google"} }

	s1 := m.Touch(site, 42, 0, t0, entry)
	s2 := m.Touch(site, 42, 0, t0.Add(29*time.Minute), entry)
	if s1.ID != s2.ID || entries != 1 {
		t.Fatal("events within the timeout must share a session")
	}
	s3 := m.Touch(site, 42, 0, t0.Add(29*time.Minute+SessionTimeout), entry)
	if s3.ID == s1.ID || entries != 2 {
		t.Fatal("inactivity must start a new session")
	}
	if other := m.Touch(uuid.New(), 42, 0, t0, entry); other.ID == s3.ID {
		t.Fatal("sessions must be scoped to a site")
	}
}

func TestSessionContinuesAcrossMidnight(t *testing.T) {
	m := &MemorySessions{sessions: map[sessionKey]*Session{}, max: 100}
	site := uuid.New()
	before := time.Date(2026, 9, 26, 23, 55, 0, 0, time.UTC)
	yesterdayHash, todayHash := uint64(1111), uint64(2222)

	s1 := m.Touch(site, yesterdayHash, 0, before, func() Entry { return Entry{Source: "Reddit"} })
	s2 := m.Touch(site, todayHash, yesterdayHash, before.Add(10*time.Minute), func() Entry { return Entry{Source: "Direct"} })
	if s2.ID != s1.ID || s2.VisitorID != yesterdayHash || s2.Entry.Source != "Reddit" {
		t.Fatalf("session should continue across midnight: %+v", s2)
	}
	s3 := m.Touch(site, todayHash, yesterdayHash, before.Add(20*time.Minute), nil)
	if s3.ID != s1.ID {
		t.Fatal("session should now be found under today's hash")
	}
}

func TestSessionPurgeAndCap(t *testing.T) {
	m := &MemorySessions{sessions: map[sessionKey]*Session{}, max: 2}
	site := uuid.New()
	now := time.Now()
	for v := range uint64(5) {
		m.Touch(site, v+1, 0, now, func() Entry { return Entry{} })
	}
	if m.Len() != 2 {
		t.Fatalf("cap not enforced: %d sessions", m.Len())
	}
	m.Purge(site)
	if m.Len() != 0 {
		t.Fatal("purge left sessions behind")
	}
}
