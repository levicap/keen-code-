package analytics

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"sort"
	"strings"

	"keen/internal/ch"
)

// Op is how a filter compares a dimension with its values.
type Op string

const (
	OpIs          Op = "is"           // equals one of the values
	OpIsNot       Op = "is_not"       // equals none of the values
	OpContains    Op = "contains"     // contains one of the values (case-insensitive)
	OpNotContains Op = "not_contains" // contains none of the values (case-insensitive)
	OpStartsWith  Op = "starts_with"  // starts with one of the values
)

var Ops = []Op{OpIs, OpIsNot, OpContains, OpNotContains, OpStartsWith}

func (o Op) Valid() bool { return slices.Contains(Ops, o) }

// negated reports whether the op excludes matches, and the op that selects them.
func (o Op) negated() (bool, Op) {
	switch o {
	case OpIsNot:
		return true, OpIs
	case OpNotContains:
		return true, OpContains
	}
	return false, o
}

// Filter narrows a query to the visits whose dimension matches.
type Filter struct {
	Dim    string   `json:"dim"`
	Op     Op       `json:"op"`
	Values []string `json:"values"`
}

// Filters are combined with AND; a filter's values with OR (or, for the
// negated operators, NOR).
type Filters []Filter

const (
	MaxFilters     = 10
	maxFilterVals  = 20
	maxFilterValue = 512
)

// Derived dimensions are computed from each event's time in the site's
// timezone. hour_of_day is 0-23; weekday is 1 (Monday) to 7 (Sunday).
var timeDims = map[string]string{
	"hour_of_day": "toString(toHour(ts, %s))",
	"weekday":     "toString(toDayOfWeek(ts, 0, %s))",
}

// Visit dimensions describe a whole visit. Filtering on them selects the
// visits (sessions) that match, with all their events.
var visitDims = map[string]bool{
	"entry_page": true, // the visit's first page
	"exit_page":  true, // the visit's last page
	"event":      true, // the visit sent this custom event
	"goal":       true, // the visit reached this goal (value: goal ID)
}

// FilterDims lists every dimension a filter can use.
func FilterDims() []string {
	out := make([]string, 0, len(Dimensions)+len(timeDims)+len(visitDims))
	for k := range Dimensions {
		out = append(out, k)
	}
	for k := range timeDims {
		out = append(out, k)
	}
	for k := range visitDims {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// BreakdownDims lists every dimension traffic can be grouped by.
func BreakdownDims() []string {
	out := make([]string, 0, len(Dimensions)+len(timeDims)+2)
	for k := range Dimensions {
		out = append(out, k)
	}
	for k := range timeDims {
		out = append(out, k)
	}
	out = append(out, "entry_page", "exit_page")
	sort.Strings(out)
	return out
}

// IsBreakdownDim reports whether traffic can be grouped by dim.
func IsBreakdownDim(dim string) bool {
	_, col := Dimensions[dim]
	_, t := timeDims[dim]
	return col || t || dim == "entry_page" || dim == "exit_page"
}

func isFilterDim(dim string) bool {
	_, col := Dimensions[dim]
	_, t := timeDims[dim]
	return col || t || visitDims[dim]
}

// ErrBadFilter describes an invalid filter in words fit for the user.
type ErrBadFilter struct{ msg string }

func (e ErrBadFilter) Error() string { return e.msg }

func badFilter(format string, a ...any) error { return ErrBadFilter{fmt.Sprintf(format, a...)} }

// Validate normalizes fs (default op, trimmed values) and checks limits.
func (fs Filters) Validate() (Filters, error) {
	if len(fs) > MaxFilters {
		return nil, badFilter("Use at most %d filters.", MaxFilters)
	}
	out := make(Filters, 0, len(fs))
	for _, f := range fs {
		if !isFilterDim(f.Dim) {
			return nil, badFilter("Unknown filter dimension %q. Use one of: %s.", f.Dim, strings.Join(FilterDims(), ", "))
		}
		if f.Op == "" {
			f.Op = OpIs
		}
		if !f.Op.Valid() {
			return nil, badFilter("Unknown filter operator %q. Use one of: is, is_not, contains, not_contains, starts_with.", f.Op)
		}
		if f.Dim == "goal" && f.Op != OpIs && f.Op != OpIsNot {
			return nil, badFilter("Goal filters support is and is_not only.")
		}
		if len(f.Values) == 0 {
			return nil, badFilter("The %s filter needs a value.", f.Dim)
		}
		if len(f.Values) > maxFilterVals {
			return nil, badFilter("A filter can match at most %d values.", maxFilterVals)
		}
		vals := make([]string, 0, len(f.Values))
		for _, v := range f.Values {
			if len(v) > maxFilterValue {
				return nil, badFilter("Filter values can be at most %d characters.", maxFilterValue)
			}
			if f.Op != OpIs && f.Op != OpIsNot {
				if v = strings.TrimSpace(v); v == "" {
					continue
				}
			}
			vals = append(vals, v)
		}
		if len(vals) == 0 {
			return nil, badFilter("The %s filter needs a value.", f.Dim)
		}
		f.Values = vals
		out = append(out, f)
	}
	return out, nil
}

// Has reports whether any filter uses dim.
func (fs Filters) Has(dim string) bool {
	return slices.ContainsFunc(fs, func(f Filter) bool { return f.Dim == dim })
}

// Without returns the filters on other dimensions.
func (fs Filters) Without(dims ...string) Filters {
	out := make(Filters, 0, len(fs))
	for _, f := range fs {
		if !slices.Contains(dims, f.Dim) {
			out = append(out, f)
		}
	}
	return out
}

// Equal returns the value of a single-value "is" filter on dim.
func (fs Filters) Equal(dim string) (string, bool) {
	for _, f := range fs {
		if f.Dim == dim && f.Op == OpIs && len(f.Values) == 1 {
			return f.Values[0], true
		}
	}
	return "", false
}

// GoalIDs lists the goal IDs that goal filters refer to.
func (fs Filters) GoalIDs() []string {
	var out []string
	for _, f := range fs {
		if f.Dim == "goal" {
			out = append(out, f.Values...)
		}
	}
	return out
}

// opCond renders expr <op> values with each value bound as a parameter
// named <name>_<i>.
func opCond(expr string, op Op, values []string, name string, p ch.Params) string {
	ph := make([]string, len(values))
	for i, v := range values {
		key := fmt.Sprintf("%s_%d", name, i)
		p[key] = v
		ph[i] = "{" + key + ":String}"
	}
	anyOf := func(format string) string {
		parts := make([]string, len(ph))
		for i, x := range ph {
			parts[i] = fmt.Sprintf(format, expr, x)
		}
		return "(" + strings.Join(parts, " OR ") + ")"
	}
	switch op {
	case OpIsNot:
		if len(ph) == 1 {
			return expr + " != " + ph[0]
		}
		return expr + " NOT IN (" + strings.Join(ph, ", ") + ")"
	case OpContains:
		return anyOf("positionCaseInsensitiveUTF8(%s, %s) > 0")
	case OpNotContains:
		return "NOT " + anyOf("positionCaseInsensitiveUTF8(%s, %s) > 0")
	case OpStartsWith:
		return anyOf("startsWith(%s, %s)")
	default:
		if len(ph) == 1 {
			return expr + " = " + ph[0]
		}
		return expr + " IN (" + strings.Join(ph, ", ") + ")"
	}
}

// filterCond renders one filter as a condition on events.
func (q Query) filterCond(f Filter, name string, p ch.Params) string {
	if col, ok := Dimensions[f.Dim]; ok {
		return opCond(col, f.Op, f.Values, name, p)
	}
	if expr, ok := timeDims[f.Dim]; ok {
		return opCond(fmt.Sprintf(expr, q.tzLiteral()), f.Op, f.Values, name, p)
	}
	neg, pos := f.Op.negated()
	var sub string
	switch f.Dim {
	case "entry_page", "exit_page":
		agg := "argMin(pathname, ts)"
		if f.Dim == "exit_page" {
			agg = "argMax(pathname, ts)"
		}
		sub = "SELECT session_id FROM events WHERE " + ch.SiteFilter + " AND " + timeRange +
			" AND name = 'pageview' GROUP BY session_id HAVING " + opCond(agg, pos, f.Values, name, p)
	case "event":
		sub = "SELECT session_id FROM events WHERE " + ch.SiteFilter + " AND " + timeRange +
			" AND name NOT IN ('pageview', '$scroll') AND " + opCond("name", pos, f.Values, name, p)
	case "goal":
		var conds []string
		for i, id := range f.Values {
			if m, ok := q.Goals[id]; ok {
				conds = append(conds, matchSQL(m, fmt.Sprintf("%s_%d", name, i), p))
			}
		}
		if len(conds) == 0 {
			conds = []string{"0"} // unknown goals match nothing
		}
		sub = "SELECT session_id FROM events WHERE " + ch.SiteFilter + " AND " + timeRange +
			" AND (" + strings.Join(conds, " OR ") + ")"
	default:
		return ""
	}
	if neg {
		return "session_id NOT IN (" + sub + ")"
	}
	return "session_id IN (" + sub + ")"
}

// ParseFilters reads filters from query parameters:
//
//	f.<dim>=value            is (repeat the parameter to match any of several values)
//	f.<dim>.<op>=value       with op one of is, is_not, contains, not_contains, starts_with
//
// Unknown dimensions are ignored, as before; invalid operators or values are errors.
func ParseFilters(v url.Values) (Filters, error) {
	keys := make([]string, 0, len(v))
	for key := range v {
		if strings.HasPrefix(key, "f.") {
			keys = append(keys, key)
		}
	}
	sort.Strings(keys)
	var fs Filters
	for _, key := range keys {
		rest := strings.TrimPrefix(key, "f.")
		dim, op, _ := strings.Cut(rest, ".")
		if !isFilterDim(dim) {
			continue
		}
		f := Filter{Dim: dim, Op: Op(op), Values: v[key]}
		if f.Op == "" {
			f.Op = OpIs
		}
		fs = append(fs, f)
	}
	return fs.Validate()
}

// Encode writes fs back as query parameters (the inverse of ParseFilters).
func (fs Filters) Encode(v url.Values) {
	for _, f := range fs {
		key := "f." + f.Dim
		if f.Op != OpIs && f.Op != "" {
			key += "." + string(f.Op)
		}
		for _, val := range f.Values {
			v.Add(key, val)
		}
	}
}

// ParseFilterArgs reads filters given as JSON by tools: either a list of
// {"dim", "op", "values"} (or "value") objects, or the older form, an object
// mapping dimensions to one value each.
func ParseFilterArgs(raw any) (Filters, error) {
	if raw == nil {
		return nil, nil
	}
	b, err := json.Marshal(raw)
	if err != nil {
		return nil, err
	}
	var list []struct {
		Dim    string   `json:"dim"`
		Op     Op       `json:"op"`
		Value  *string  `json:"value"`
		Values []string `json:"values"`
	}
	if err := json.Unmarshal(b, &list); err == nil {
		fs := make(Filters, 0, len(list))
		for _, it := range list {
			f := Filter{Dim: it.Dim, Op: it.Op, Values: it.Values}
			if it.Value != nil {
				f.Values = append(f.Values, *it.Value)
			}
			fs = append(fs, f)
		}
		return fs.Validate()
	}
	var obj map[string]string
	if err := json.Unmarshal(b, &obj); err != nil {
		return nil, errors.New(`filters must be a list like [{"dim": "country", "op": "is", "values": ["FR"]}]`)
	}
	keys := make([]string, 0, len(obj))
	for k := range obj {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	fs := make(Filters, 0, len(obj))
	for _, k := range keys {
		fs = append(fs, Filter{Dim: k, Op: OpIs, Values: []string{obj[k]}})
	}
	return fs.Validate()
}
