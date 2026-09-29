// Package privacy enforces minimum group sizes ("k-thresholds") on analytics
// results so that small segments — which could describe a single person —
// are never exposed.
//
// Analytics results reach clients (dashboard, AI analyst, insights) only as
// Safe[T], which only this package can construct. The constructors encode
// the rules:
//
//   - Unsegmented: whole-site totals with no filter applied. Not a segment.
//   - Total / Series: a filtered total or time series; values from fewer than
//     k visitors are redacted.
//   - Breakdown: rows grouped by a dimension (country, page, campaign, ...).
//     Rows under k are folded into one "Other" row. If that row would itself
//     be under k, the smallest visible rows are folded in too (complementary
//     suppression), so hidden rows can't be recovered by subtracting the
//     visible rows from the total. If everything is under k, the whole
//     breakdown is suppressed.
package privacy

import (
	"encoding/json"
	"sort"
)

// Safe marks a value that has passed suppression.
type Safe[T any] struct{ v T }

func (s Safe[T]) Value() T                     { return s.v }
func (s Safe[T]) MarshalJSON() ([]byte, error) { return json.Marshal(s.v) }

// Unsegmented wraps whole-site, unfiltered aggregates.
func Unsegmented[T any](v T) Safe[T] { return Safe[T]{v: v} }

// Grouped wraps a result whose builder checked Met for every group it emits
// (each node, link and path of a journey). Use it only with such a builder,
// kept pure and unit-tested next to it.
func Grouped[T any](v T) Safe[T] { return Safe[T]{v: v} }

// OptedOut wraps per-visit data served only because the site owner turned
// small-group hiding off (minimum group size 1). The caller must check that
// setting, and must never use it on public dashboards.
func OptedOut[T any](v T) Safe[T] { return Safe[T]{v: v} }

// Map derives a new value from a safe one. f must only use its input.
func Map[A, B any](a Safe[A], f func(A) B) Safe[B] { return Safe[B]{v: f(a.v)} }

// Join combines two safe values into one.
func Join[A, B, C any](a Safe[A], b Safe[B], f func(A, B) C) Safe[C] { return Safe[C]{v: f(a.v, b.v)} }

// Met reports whether count satisfies threshold k.
func Met(count uint64, k int) bool { return k <= 1 || count >= uint64(k) }

// Total returns v, redacted by redact if fewer than k visitors contributed.
func Total[T any](v T, count uint64, k int, redact func(*T)) Safe[T] {
	if !Met(count, k) {
		redact(&v)
	}
	return Safe[T]{v: v}
}

// Series redacts each point whose count is under k.
func Series[P any](points []P, k int, count func(P) uint64, redact func(*P)) Safe[[]P] {
	out := make([]P, len(points))
	for i, p := range points {
		if !Met(count(p), k) {
			redact(&p)
		}
		out[i] = p
	}
	return Safe[[]P]{v: out}
}

// BreakdownResult is a dimension breakdown after suppression.
type BreakdownResult[R any] struct {
	Rows []R `json:"rows"`
	// Other aggregates the folded groups; nil if nothing was folded.
	Other *R `json:"other,omitempty"`
	// OtherGroups is how many groups were folded into Other.
	OtherGroups int `json:"other_groups,omitempty"`
	// Suppressed is true when every group was under the threshold.
	Suppressed bool `json:"suppressed"`
}

// Breakdown applies the threshold to rows. count gives each row's visitor
// count; merge adds src's metrics into dst. Visible rows keep their input order.
func Breakdown[R any](rows []R, k int, count func(R) uint64, merge func(dst *R, src R), zero func() R) Safe[BreakdownResult[R]] {
	type item struct {
		row   R
		n     uint64
		order int
	}
	var visible, small []item
	for i, r := range rows {
		it := item{row: r, n: count(r), order: i}
		if Met(it.n, k) {
			visible = append(visible, it)
		} else {
			small = append(small, it)
		}
	}

	var otherSum uint64
	for _, s := range small {
		otherSum += s.n
	}
	if len(small) > 0 && !Met(otherSum, k) {
		// Complementary suppression: fold the smallest visible rows into Other.
		sort.SliceStable(visible, func(i, j int) bool { return visible[i].n > visible[j].n })
		for len(visible) > 0 && !Met(otherSum, k) {
			last := visible[len(visible)-1]
			visible = visible[:len(visible)-1]
			small = append(small, last)
			otherSum += last.n
		}
		sort.SliceStable(visible, func(i, j int) bool { return visible[i].order < visible[j].order })
	}

	res := BreakdownResult[R]{Rows: make([]R, 0, len(visible))}
	for _, v := range visible {
		res.Rows = append(res.Rows, v.row)
	}
	if len(small) > 0 {
		if !Met(otherSum, k) {
			// Only possible when no visible rows remain.
			res.Suppressed = true
			return Safe[BreakdownResult[R]]{v: res}
		}
		other := zero()
		for _, s := range small {
			merge(&other, s.row)
		}
		res.Other = &other
		res.OtherGroups = len(small)
	}
	return Safe[BreakdownResult[R]]{v: res}
}
