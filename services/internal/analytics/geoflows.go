package analytics

import (
	"context"
	"fmt"
	"sort"

	"keen/internal/ch"
	"keen/internal/goals"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// Geographic flows, all aggregate and at country (or region) level:
//
//   - Places: where visitors browse from (drawn as flows into the site).
//   - Sources: traffic source -> visitor country.
//   - Payments: a customer's first-visit country -> their payment country.
//
// No route follows a person: a flow is a count of visitors or customers who
// share two attributes. Every row needs at least max(k, min) visitors or
// customers; conversion counts additionally need k.

type GeoOptions struct {
	Region bool           // regions instead of countries for places
	Goal   *goals.Matcher // what counts as a conversion; nil: a purchase
	Min    int            // user-chosen minimum group size (never below k)
}

type GeoPlace struct {
	Country     string   `json:"country"`
	Region      string   `json:"region,omitempty"`
	Visitors    uint64   `json:"visitors"`
	Conversions *uint64  `json:"conversions"`
	Rate        *float64 `json:"rate"`
}

type SourceRoute struct {
	Source      string   `json:"source"`
	Country     string   `json:"country"`
	Visitors    uint64   `json:"visitors"`
	Conversions *uint64  `json:"conversions"`
	Rate        *float64 `json:"rate"`
}

type PaymentRoute struct {
	From      string `json:"from"` // first-visit country
	To        string `json:"to"`   // payment country
	Customers uint64 `json:"customers"`
	Payments  uint64 `json:"payments"`
	Revenue   int64  `json:"revenue"` // minor units, site currency, net of refunds
}

type GeoHidden struct {
	Places   int `json:"places"`
	Sources  int `json:"sources"`
	Payments int `json:"payments"`
}

type GeoFlows struct {
	Visitors    *uint64        `json:"visitors"`
	Conversions *uint64        `json:"conversions"`
	Rate        *float64       `json:"rate"`
	Currency    string         `json:"currency"`
	Threshold   int            `json:"threshold"`
	Places      []GeoPlace     `json:"places"`
	Sources     []SourceRoute  `json:"sources"`
	Payments    []PaymentRoute `json:"payments"`
	Hidden      GeoHidden      `json:"hidden"` // rows left out for privacy
	Suppressed  bool           `json:"suppressed"`
}

type pairCount struct {
	A           string `ch:"a"`
	B           string `ch:"b"`
	Visitors    uint64 `ch:"visitors"`
	Conversions uint64 `ch:"conversions"`
}

type payRow struct {
	From      string `ch:"vc"`
	To        string `ch:"pc"`
	Customers uint64 `ch:"customers"`
	Payments  uint64 `ch:"payments"`
	Revenue   int64  `ch:"revenue"`
}

const geoMaxSources = 60

func (e *Engine) GeoFlows(ctx context.Context, sc tenant.Scope, q Query, currency string, o GeoOptions) (privacy.Safe[GeoFlows], error) {
	goal := goals.Matcher{Kind: "purchase"}
	if o.Goal != nil {
		goal = *o.Goal
	}
	where, p := q.where("country != ''")
	conv := matchSQL(goal, "goal", p)
	s := ch.For(e.conn, sc)

	var visitors, conversions uint64
	if err := s.QueryRow(ctx, fmt.Sprintf(`
		SELECT uniq(visitor_id), uniqIf(visitor_id, %s) FROM events WHERE %s`, conv, where), p).Scan(&visitors, &conversions); err != nil {
		return privacy.Safe[GeoFlows]{}, err
	}
	region := "''"
	if o.Region {
		region = "region"
	}
	var places, srcs []pairCount
	if err := s.Select(ctx, &places, fmt.Sprintf(`
		SELECT country AS a, %s AS b, uniq(visitor_id) AS visitors, uniqIf(visitor_id, %s) AS conversions
		FROM events WHERE %s GROUP BY a, b`, region, conv, where), p); err != nil {
		return privacy.Safe[GeoFlows]{}, err
	}
	if err := s.Select(ctx, &srcs, fmt.Sprintf(`
		SELECT if(source = '', 'Direct', source) AS a, country AS b, uniq(visitor_id) AS visitors,
			uniqIf(visitor_id, %s) AS conversions
		FROM events WHERE %s GROUP BY a, b ORDER BY visitors DESC LIMIT 1000`, conv, where), p); err != nil {
		return privacy.Safe[GeoFlows]{}, err
	}
	src, rp := q.revenueFrom(currency, "country")
	var pays []payRow
	if err := s.Select(ctx, &pays, fmt.Sprintf(`
		SELECT vc, pc, uniqExact(cr) AS customers, countIf(t = 'payment') AS payments, sum(amt) AS revenue FROM (
			SELECT a.country AS vc, r.payment_country AS pc, r.customer_ref AS cr, r.type AS t, r.amount_minor AS amt FROM %s
		) WHERE vc != '' AND pc != '' GROUP BY vc, pc`, src), rp); err != nil {
		return privacy.Safe[GeoFlows]{}, err
	}
	res := buildGeoFlows(visitors, conversions, places, srcs, pays, q.K, o.Min, q.Filtered())
	res.Currency = currency
	return privacy.Grouped(res), nil
}

// buildGeoFlows applies the thresholds. Pure, so the rules are unit-tested.
func buildGeoFlows(visitors, conversions uint64, places, srcs []pairCount, pays []payRow, k, minSize int, filtered bool) GeoFlows {
	t := max(k, minSize, 1)
	res := GeoFlows{Threshold: t, Places: []GeoPlace{}, Sources: []SourceRoute{}, Payments: []PaymentRoute{}}
	if filtered && !privacy.Met(visitors, k) {
		res.Suppressed = true
		return res
	}
	res.Visitors = &visitors
	if privacy.Met(conversions, k) || conversions == 0 {
		res.Conversions = &conversions
		if visitors > 0 {
			r := float64(conversions) / float64(visitors)
			res.Rate = &r
		}
	}
	conv := func(n, of uint64) (*uint64, *float64) {
		if !privacy.Met(n, k) && n != 0 {
			return nil, nil
		}
		r := float64(n) / float64(of)
		return &n, &r
	}

	// Places. Regions under the threshold fold into their country's
	// remainder ("elsewhere in the country"), shown only if that reaches it.
	rest := map[string]*pairCount{}
	for _, g := range places {
		if g.B != "" && !privacy.Met(g.Visitors, t) {
			r := rest[g.A]
			if r == nil {
				r = &pairCount{A: g.A}
				rest[g.A] = r
			}
			r.Visitors += g.Visitors
			r.Conversions += g.Conversions
			continue
		}
		if g.B == "" {
			if r := rest[g.A]; r != nil { // merge an unknown-region row with the remainder
				r.Visitors += g.Visitors
				r.Conversions += g.Conversions
				continue
			}
			rest[g.A] = &pairCount{A: g.A, Visitors: g.Visitors, Conversions: g.Conversions}
			continue
		}
		res.Places = append(res.Places, place(g, conv))
	}
	for _, r := range rest {
		if privacy.Met(r.Visitors, t) {
			res.Places = append(res.Places, place(*r, conv))
		} else {
			res.Hidden.Places++
		}
	}
	sort.Slice(res.Places, func(i, j int) bool {
		a, b := res.Places[i], res.Places[j]
		if a.Visitors != b.Visitors {
			return a.Visitors > b.Visitors
		}
		return a.Country+a.Region < b.Country+b.Region
	})

	for _, g := range srcs {
		if !privacy.Met(g.Visitors, t) || len(res.Sources) == geoMaxSources {
			res.Hidden.Sources++
			continue
		}
		c, r := conv(g.Conversions, g.Visitors)
		res.Sources = append(res.Sources, SourceRoute{Source: g.A, Country: g.B, Visitors: g.Visitors, Conversions: c, Rate: r})
	}

	for _, p := range pays {
		if !privacy.Met(p.Customers, t) {
			res.Hidden.Payments++
			continue
		}
		res.Payments = append(res.Payments, PaymentRoute(p))
	}
	sort.Slice(res.Payments, func(i, j int) bool {
		if res.Payments[i].Customers != res.Payments[j].Customers {
			return res.Payments[i].Customers > res.Payments[j].Customers
		}
		return res.Payments[i].From+res.Payments[i].To < res.Payments[j].From+res.Payments[j].To
	})
	return res
}

func place(g pairCount, conv func(n, of uint64) (*uint64, *float64)) GeoPlace {
	c, r := conv(g.Conversions, g.Visitors)
	return GeoPlace{Country: g.A, Region: g.B, Visitors: g.Visitors, Conversions: c, Rate: r}
}
