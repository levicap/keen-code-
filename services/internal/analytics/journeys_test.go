package analytics

import (
	"strings"
	"testing"

	"keen/internal/goals"
)

func jrow(n uint64, converted bool, seg ...string) journeyRow {
	c := uint8(0)
	if converted {
		c = 1
	}
	return journeyRow{Seg: seg, Converted: c, Sessions: n}
}

func nodeByID(r JourneyResult, id string) *JourneyNode {
	for i := range r.Nodes {
		if r.Nodes[i].ID == id {
			return &r.Nodes[i]
		}
	}
	return nil
}

func TestJourneysThresholdEveryGroup(t *testing.T) {
	rows := []journeyRow{
		jrow(10, true, "/", "/pricing", "@Signup"),
		jrow(6, false, "/", "/pricing"), // ends: exit after /pricing
		jrow(3, false, "/", "/rare-a"),  // under k alone
		jrow(3, false, "/", "/rare-b"),  // together with rare-a: (other) = 6
		jrow(1, true, "/", "/unique-person-path", "/x"),
	}
	o := JourneyOptions{Direction: "after", Depth: 2, Goal: &goals.Matcher{Kind: "event", Match: "Signup"}, Outcome: "all"}.normalized()
	r := aggregateJourneys(rows, o, 5, true)

	if r.Suppressed || r.Sessions != 23 {
		t.Fatalf("sessions = %d suppressed=%v", r.Sessions, r.Suppressed)
	}
	if n := nodeByID(r, "1:/pricing"); n == nil || n.Sessions != 16 || n.Converted == nil || *n.Converted != 10 {
		t.Fatalf("/pricing node = %+v", n)
	}
	for _, n := range r.Nodes {
		if strings.Contains(n.Label, "rare") || strings.Contains(n.Label, "unique") {
			t.Fatalf("small group shown as its own node: %+v", n)
		}
	}
	// rare-a + rare-b + unique fold into "Other pages" (7 visits).
	if n := nodeByID(r, "1:(other)"); n == nil || n.Sessions != 7 {
		t.Fatalf("other node = %+v", n)
	}
	// The single visit's third step (/x) is hidden, not shown or folded.
	if nodeByID(r, "2:/x") != nil || r.Hidden == 0 {
		t.Fatalf("expected /x hidden, hidden=%d", r.Hidden)
	}
	for _, l := range r.Links {
		if l.Sessions < 5 {
			t.Fatalf("link under k: %+v", l)
		}
	}
	for _, p := range r.Paths {
		if p.Sessions < 5 {
			t.Fatalf("path under k: %+v", p)
		}
		for _, s := range p.Steps {
			if strings.Contains(s.Label, "rare") || strings.Contains(s.Label, "unique") {
				t.Fatalf("path reveals a small group: %+v", p)
			}
		}
	}
	if len(r.Paths) == 0 || r.Paths[0].Sessions != 10 || r.Paths[0].Rate == nil || *r.Paths[0].Rate != 1 {
		t.Fatalf("top path = %+v", r.Paths)
	}
	// /pricing is followed by leaving in 6 of 16 visits.
	if len(r.Exits) == 0 || r.Exits[0].Label != "/pricing" || r.Exits[0].Exits != 6 {
		t.Fatalf("exits = %+v", r.Exits)
	}
}

func TestJourneysSuppressSmallTotalsAndOutcomes(t *testing.T) {
	rows := []journeyRow{jrow(3, true, "/", "/a"), jrow(20, false, "/", "/b")}
	o := JourneyOptions{Direction: "after", Depth: 1, Goal: &goals.Matcher{Kind: "purchase"}, Outcome: "converted"}.normalized()
	if r := aggregateJourneys(rows, o, 5, true); !r.Suppressed || len(r.Nodes) != 0 {
		t.Fatalf("3 converting visits must be suppressed: %+v", r)
	}
	o.Outcome = "not_converted"
	if r := aggregateJourneys(rows, o, 5, true); r.Suppressed || r.Sessions != 20 {
		t.Fatalf("non-converting = %+v", r)
	}
	// With everyone: the overall conversion count (3) is under k, so hidden.
	o.Outcome = "all"
	if r := aggregateJourneys(rows, o, 5, true); r.Converted != nil || r.Rate != nil {
		t.Fatalf("small conversion count shown: %+v", r)
	}
}

func TestJourneysBeforeModeAlignsOnAnchor(t *testing.T) {
	rows := []journeyRow{
		jrow(8, false, "/", "/pricing", "/signup"), // two steps before /signup
		jrow(6, false, "/signup"),                  // landed directly on /signup
	}
	o := JourneyOptions{Direction: "before", Depth: 2, Anchor: &goals.Matcher{Kind: "page", Match: "/signup"}}.normalized()
	r := aggregateJourneys(rows, o, 5, false)
	if n := nodeByID(r, "2:/signup"); n == nil || n.Sessions != 14 {
		t.Fatalf("anchor column = %+v", r.Nodes)
	}
	if n := nodeByID(r, "1:(start)"); n == nil || n.Kind != "start" || n.Sessions != 6 {
		t.Fatalf("direct visits should start right before the anchor: %+v", r.Nodes)
	}
	if len(r.Exits) != 0 {
		t.Fatalf("no exits in before mode: %+v", r.Exits)
	}
}
