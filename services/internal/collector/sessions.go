package collector

import (
	"crypto/rand"
	"encoding/binary"
	"sync"
	"time"

	"github.com/google/uuid"
)

// SessionTimeout ends a session after this much inactivity.
const SessionTimeout = 30 * time.Minute

// Entry holds the attributes captured when a session starts; they are copied
// onto every event of the session.
type Entry struct {
	Source, Medium, Campaign, Referrer string
	LandingPage                        string
	Country, Region                    string
	Device, Browser, OS                string
}

type Session struct {
	ID        uint64
	VisitorID uint64
	Entry     Entry
	lastSeen  time.Time
}

// SessionStore groups events into sessions. The in-memory implementation
// suits a single collector; a shared store can replace it when scaling out.
type SessionStore interface {
	// Touch returns the active session for (site, visitor), or starts one
	// with newEntry(). prevVisitor, if non-zero, is the visitor's hash under
	// yesterday's salt: it lets a session continue across UTC midnight.
	Touch(site uuid.UUID, visitor, prevVisitor uint64, now time.Time, newEntry func() Entry) Session
	// Lookup returns a visitor's session if it is still active.
	Lookup(site uuid.UUID, visitor, sessionID uint64, now time.Time) (Session, bool)
	// Purge forgets every session of a site (site deletion).
	Purge(site uuid.UUID)
}

type sessionKey struct {
	site    uuid.UUID
	visitor uint64
}

type MemorySessions struct {
	mu       sync.Mutex
	sessions map[sessionKey]*Session
	max      int
}

// NewMemorySessions keeps at most max active sessions; beyond that, events
// still get a session but it isn't remembered.
func NewMemorySessions(max int) *MemorySessions {
	m := &MemorySessions{sessions: map[sessionKey]*Session{}, max: max}
	go func() {
		for now := range time.Tick(time.Minute) {
			m.sweep(now)
		}
	}()
	return m
}

func (m *MemorySessions) Touch(site uuid.UUID, visitor, prevVisitor uint64, now time.Time, newEntry func() Entry) Session {
	m.mu.Lock()
	defer m.mu.Unlock()
	key := sessionKey{site, visitor}
	if s, ok := m.sessions[key]; ok && now.Sub(s.lastSeen) < SessionTimeout {
		s.lastSeen = now
		return *s
	}
	if prevVisitor != 0 {
		prevKey := sessionKey{site, prevVisitor}
		if s, ok := m.sessions[prevKey]; ok && now.Sub(s.lastSeen) < SessionTimeout {
			// Keep the session (and its visitor ID) going across midnight.
			s.lastSeen = now
			delete(m.sessions, prevKey)
			m.sessions[key] = s
			return *s
		}
	}
	s := &Session{ID: randomID(), VisitorID: visitor, Entry: newEntry(), lastSeen: now}
	if len(m.sessions) < m.max {
		m.sessions[key] = s
	}
	return *s
}

func (m *MemorySessions) Lookup(site uuid.UUID, visitor, sessionID uint64, now time.Time) (Session, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.sessions[sessionKey{site, visitor}]
	if !ok || s.ID != sessionID || now.Sub(s.lastSeen) >= SessionTimeout {
		return Session{}, false
	}
	return *s, true
}

func (m *MemorySessions) Purge(site uuid.UUID) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for k := range m.sessions {
		if k.site == site {
			delete(m.sessions, k)
		}
	}
}

func (m *MemorySessions) sweep(now time.Time) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for k, s := range m.sessions {
		if now.Sub(s.lastSeen) >= SessionTimeout {
			delete(m.sessions, k)
		}
	}
}

func (m *MemorySessions) Len() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.sessions)
}

func randomID() uint64 {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return binary.BigEndian.Uint64(b[:]) | 1 // never zero
}
