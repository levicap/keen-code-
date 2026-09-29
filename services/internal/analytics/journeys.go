package analytics

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"keen/internal/ch"
	"keen/internal/goals"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// Aggregate journeys: the most common sequences of pages and events within a
// visit, starting at the entry page or at a chosen page/event (after), or
// leading up to it (before). Only groups of at least k visits are shown: a
// page, a link between two steps, and a whole path each need k visits, so a
// rare path followed by one person never appears. Consecutive repeats of the
// same page (reloads) are collapsed.

// Journey markers. Page nodes are paths ("/pricing"), events are "@name".
const (
	journeyExit  = "(exit)"  // the visit ended here
	journeyStart = "(start)" // the visit started here (before mode)
	journeyOther = "(other)" // smaller pages folded together
)

const (
	journeyMaxNodes = 6  // per column, before folding into (other)
	journeyMaxPaths = 10 // top paths listed
	journeyMaxRows  = 20000
)

type JourneyOptions struct {
	Anchor    *goals.Matcher // nil: start at each visit's entry page
	Direction string         // "after" | "before"
	Depth     int            // steps shown besides the anchor, 1–5
	Goal      *goals.Matcher // conversion definition; nil: none
	Outcome   string         // "all" | "converted" | "not_converted"
}

type JourneyNode struct {
	ID        string  `json:"id"`
	Column    int     `json:"column"`
	Label     string  `json:"label"`
	Kind      string  `json:"kind"` // page | event | exit | start | other
	Sessions  uint64  `json:"sessions"`
	Converted *uint64 `json:"converted"` // visits that converted; nil if under k or no goal
}

type JourneyLink struct {
	Source   string `json:"source"`
	Target   string `json:"target"`
	Sessions uint64 `json:"sessions"`
}

type JourneyPath struct {
	Steps     []JourneyStep `json:"steps"`
	Sessions  uint64        `json:"sessions"`
	Converted *uint64       `json:"converted"`
	Rate      *float64      `json:"rate"`
}

type JourneyStep struct {
	Label string `json:"label"`
	Kind  string `json:"kind"`
}

type JourneyExit struct {
	Label    string  `json:"label"`
	Kind     string  `json:"kind"`
	Column   int     `json:"column"`
	Exits    uint64  `json:"exits"`
	Sessions uint64  `json:"sessions"`
	Share    float64 `json:"share"` // exits / visits that reached this step
}

type JourneyResult struct {
	Direction string        `json:"direction"`
	Columns   int           `json:"columns"`
	Sessions  uint64        `json:"sessions"`  // visits in view
	Converted *uint64       `json:"converted"` // of those, visits that converted
	Rate      *float64      `json:"rate"`
	Nodes     []JourneyNode `json:"nodes"`
	Links     []JourneyLink `json:"links"`
	Paths     []JourneyPath `json:"paths"`
	Exits     []JourneyExit `json:"exits"`
	// Hidden is how many visit-steps were left out because their group was
	// under the threshold.
	Hidden     uint64 `json:"hidden"`
	Suppressed bool   `json:"suppressed"`
}

type journeyRow struct {
	Seg       []string `ch:"seg"`
	Converted uint8    `ch:"converted"`
	Sessions  uint64   `ch:"sessions"`
}

// Journeys aggregates visit paths. Counts are visits (sessions).
func (e *Engine) Journeys(ctx context.Context, sc tenant.Scope, q Query, o JourneyOptions) (privacy.Safe[JourneyResult], error) {
	q = q.withoutPageFilter()
	o = o.normalized()
	where, p := q.where()
	goal := "0"
	if o.Goal != nil {
		goal = "toUInt8(" + matchSQL(*o.Goal, "goal", p) + ")"
	}
	anchor := "1"
	if o.Anchor != nil {
		anchor = anchorSQL(*o.Anchor, p)
	}
	seg := fmt.Sprintf("arraySlice(path, idx, %d)", o.Depth+1)
	if o.Direction == "before" {
		seg = fmt.Sprintf("arraySlice(path, greatest(1, idx - %[1]d), idx - greatest(1, idx - %[1]d) + 1)", o.Depth)
	}
	var rows []journeyRow
	if err := ch.For(e.conn, sc).Select(ctx, &rows, fmt.Sprintf(`
		SELECT seg, converted, count() AS sessions FROM (
			SELECT converted, %s AS seg FROM (
				SELECT converted, path, %s AS idx FROM (
					SELECT session_id,
						max(%s) AS converted,
						arrayMap(x -> x.2, arraySort(x -> x.1, groupArrayIf(500)(
							(toUnixTimestamp64Micro(ts), if(name = 'pageview', pathname, concat('@', name))), name != '$scroll'))) AS raw,
						arrayFilter((x, i) -> i = 1 OR x != raw[i - 1], raw, arrayEnumerate(raw)) AS path
					FROM events WHERE %s
					GROUP BY session_id
				)
			) WHERE idx > 0
		) GROUP BY seg, converted
		ORDER BY sessions DESC LIMIT %d`, seg, anchor, goal, where, journeyMaxRows), p); err != nil {
		return privacy.Safe[JourneyResult]{}, err
	}
	return privacy.Grouped(aggregateJourneys(rows, o, q.K, o.Goal != nil)), nil
}

func (o JourneyOptions) normalized() JourneyOptions {
	if o.Direction != "before" {
		o.Direction = "after"
	}
	if o.Direction == "before" && o.Anchor == nil {
		o.Direction = "after" // "before the entry page" is empty
	}
	o.Depth = max(1, min(5, o.Depth))
	if o.Outcome != "converted" && o.Outcome != "not_converted" || o.Goal == nil {
		o.Outcome = "all"
	}
	return o
}

// anchorSQL is the 1-based position of the first step matching m in path,
// or 0 when the visit never reaches it.
func anchorSQL(m goals.Matcher, p ch.Params) string {
	switch m.Kind {
	case "purchase":
		return "indexOf(path, '@" + goals.PurchaseKey + "')"
	case "page":
		if prefix, ok := strings.CutSuffix(m.Match, "*"); ok {
			p["anchor"] = prefix
			return "arrayFirstIndex(x -> startsWith(x, {anchor:String}), path)"
		}
		p["anchor"] = m.Match
		return "indexOf(path, {anchor:String})"
	default:
		p["anchor"] = "@" + m.Match
		return "indexOf(path, {anchor:String})"
	}
}

func journeyStep(raw string) JourneyStep {
	switch {
	case raw == journeyExit:
		return JourneyStep{Label: "Left the site", Kind: "exit"}
	case raw == journeyStart:
		return JourneyStep{Label: "Visit started", Kind: "start"}
	case raw == journeyOther:
		return JourneyStep{Label: "Other pages", Kind: "other"}
	case raw == "@"+goals.PurchaseKey:
		return JourneyStep{Label: "Purchase", Kind: "event"}
	case strings.HasPrefix(raw, "@"):
		return JourneyStep{Label: raw[1:], Kind: "event"}
	}
	return JourneyStep{Label: raw, Kind: "page"}
}

// aggregateJourneys applies the outcome filter and the k-threshold and
// builds the Sankey columns, top paths and exit points. It's pure so the
// privacy rules can be unit-tested.
func aggregateJourneys(rows []journeyRow, o JourneyOptions, k int, hasGoal bool) JourneyResult {
	cols := o.Depth + 1
	res := JourneyResult{Direction: o.Direction, Columns: cols, Nodes: []JourneyNode{}, Links: []JourneyLink{},
		Paths: []JourneyPath{}, Exits: []JourneyExit{}}

	// Pad each segment to its full shape: "after" ends with (exit) when the
	// visit ended early; "before" starts with (start) when it began nearer.
	type visit struct {
		cells     []string // one per column; "" where there's nothing
		converted bool
		n         uint64
	}
	var visits []visit
	var total, conv uint64
	for _, r := range rows {
		c := r.Converted > 0
		if o.Outcome == "converted" && !c || o.Outcome == "not_converted" && c || len(r.Seg) == 0 {
			continue
		}
		cells := make([]string, cols)
		if o.Direction == "after" {
			copy(cells, r.Seg)
			if len(r.Seg) < cols {
				cells[len(r.Seg)] = journeyExit
			}
		} else {
			off := cols - len(r.Seg)
			copy(cells[off:], r.Seg)
			if off > 0 {
				cells[off-1] = journeyStart
			}
		}
		visits = append(visits, visit{cells, c, r.Sessions})
		total += r.Sessions
		if c {
			conv += r.Sessions
		}
	}
	res.Sessions = total
	if !privacy.Met(total, k) {
		return JourneyResult{Direction: o.Direction, Columns: cols, Nodes: []JourneyNode{}, Links: []JourneyLink{},
			Paths: []JourneyPath{}, Exits: []JourneyExit{}, Suppressed: true}
	}
	counted := func(n uint64) *uint64 {
		if !hasGoal || o.Outcome != "all" || !privacy.Met(n, k) {
			return nil
		}
		return &n
	}
	if hasGoal {
		res.Converted = &conv
		rate := float64(conv) / float64(total)
		res.Rate = &rate
		if !privacy.Met(conv, k) && conv > 0 {
			res.Converted, res.Rate = nil, nil
		}
	}

	// Nodes: per column, the biggest steps with at least k visits; the rest
	// fold into (other), itself shown only if it reaches k.
	type tally struct{ n, conv uint64 }
	mapped := make([]map[string]string, cols) // raw -> node id ("" = hidden)
	for c := 0; c < cols; c++ {
		counts := map[string]*tally{}
		for _, v := range visits {
			if raw := v.cells[c]; raw != "" {
				t := counts[raw]
				if t == nil {
					t = &tally{}
					counts[raw] = t
				}
				t.n += v.n
				if v.converted {
					t.conv += v.n
				}
			}
		}
		keys := make([]string, 0, len(counts))
		for raw := range counts {
			keys = append(keys, raw)
		}
		sort.Slice(keys, func(i, j int) bool {
			if counts[keys[i]].n != counts[keys[j]].n {
				return counts[keys[i]].n > counts[keys[j]].n
			}
			return keys[i] < keys[j]
		})
		mapped[c] = map[string]string{}
		other := tally{}
		var folded []string
		shown := 0
		for _, raw := range keys {
			t := counts[raw]
			special := raw == journeyExit || raw == journeyStart
			if privacy.Met(t.n, k) && (special || shown < journeyMaxNodes) {
				if !special {
					shown++
				}
				id := fmt.Sprintf("%d:%s", c, raw)
				mapped[c][raw] = id
				st := journeyStep(raw)
				res.Nodes = append(res.Nodes, JourneyNode{ID: id, Column: c, Label: st.Label, Kind: st.Kind, Sessions: t.n, Converted: counted(t.conv)})
				continue
			}
			other.n += t.n
			other.conv += t.conv
			folded = append(folded, raw)
		}
		if privacy.Met(other.n, k) {
			id := fmt.Sprintf("%d:%s", c, journeyOther)
			for _, raw := range folded {
				mapped[c][raw] = id
			}
			st := journeyStep(journeyOther)
			res.Nodes = append(res.Nodes, JourneyNode{ID: id, Column: c, Label: st.Label, Kind: st.Kind, Sessions: other.n, Converted: counted(other.conv)})
		} else {
			res.Hidden += other.n
		}
	}

	// Links between consecutive columns, each needing k visits.
	links := map[[2]string]uint64{}
	for _, v := range visits {
		for c := 0; c+1 < cols; c++ {
			a, b := mapped[c][v.cells[c]], mapped[c+1][v.cells[c+1]]
			if a != "" && b != "" {
				links[[2]string{a, b}] += v.n
			}
		}
	}
	for ab, n := range links {
		if privacy.Met(n, k) {
			res.Links = append(res.Links, JourneyLink{Source: ab[0], Target: ab[1], Sessions: n})
		}
	}
	sort.Slice(res.Links, func(i, j int) bool {
		if res.Links[i].Sessions != res.Links[j].Sessions {
			return res.Links[i].Sessions > res.Links[j].Sessions
		}
		return res.Links[i].Source+res.Links[i].Target < res.Links[j].Source+res.Links[j].Target
	})

	// Whole paths (exact sequences) with at least k visits.
	paths := map[string]*tally{}
	var order []string
	for _, v := range visits {
		key := strings.Join(v.cells, "\x00")
		t := paths[key]
		if t == nil {
			t = &tally{}
			paths[key] = t
			order = append(order, key)
		}
		t.n += v.n
		if v.converted {
			t.conv += v.n
		}
	}
	sort.SliceStable(order, func(i, j int) bool { return paths[order[i]].n > paths[order[j]].n })
	for _, key := range order {
		t := paths[key]
		if !privacy.Met(t.n, k) || len(res.Paths) == journeyMaxPaths {
			continue
		}
		var steps []JourneyStep
		for _, raw := range strings.Split(key, "\x00") {
			if raw != "" {
				steps = append(steps, journeyStep(raw))
			}
		}
		p := JourneyPath{Steps: steps, Sessions: t.n, Converted: counted(t.conv)}
		if hasGoal && o.Outcome == "all" {
			r := float64(t.conv) / float64(t.n)
			if p.Converted != nil || t.conv == 0 {
				p.Rate = &r
			}
		}
		res.Paths = append(res.Paths, p)
	}

	// Exit points (after mode): steps most often followed by leaving.
	if o.Direction == "after" {
		byID := map[string]JourneyNode{}
		for _, n := range res.Nodes {
			byID[n.ID] = n
		}
		for _, l := range res.Links {
			if to := byID[l.Target]; to.Kind == "exit" {
				from := byID[l.Source]
				if from.Kind == "other" || from.Sessions == 0 {
					continue
				}
				res.Exits = append(res.Exits, JourneyExit{Label: from.Label, Kind: from.Kind, Column: from.Column,
					Exits: l.Sessions, Sessions: from.Sessions, Share: float64(l.Sessions) / float64(from.Sessions)})
			}
		}
		sort.Slice(res.Exits, func(i, j int) bool { return res.Exits[i].Exits > res.Exits[j].Exits })
		if len(res.Exits) > 5 {
			res.Exits = res.Exits[:5]
		}
	}
	return res
}
