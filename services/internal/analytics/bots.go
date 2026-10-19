package analytics

import (
	"context"
	"fmt"
	"slices"

	"keen/internal/ch"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

var BotCategories = []string{"ai_training", "ai_search", "ai_assistant", "search", "social", "seo", "monitoring", "automation", "suspected"}

type BotCrawlerRow struct {
	Crawler  string `json:"crawler" ch:"crawler"`
	Category string `json:"category" ch:"category"`
	Verified bool   `json:"verified" ch:"verified"`
	Requests uint64 `json:"requests" ch:"requests"`
}

type BotPageRow struct {
	Path     string `json:"path" ch:"path"`
	Requests uint64 `json:"requests" ch:"requests"`
}

type BotPoint struct {
	Time     string  `json:"time" ch:"time"`
	Requests *uint64 `json:"requests" ch:"requests"`
}

type BotReport struct {
	Requests         *uint64                                `json:"requests"`
	AIRequests       *uint64                                `json:"ai_requests"`
	VerifiedRequests *uint64                                `json:"verified_requests"`
	Crawlers         privacy.BreakdownResult[BotCrawlerRow] `json:"crawlers"`
	Pages            privacy.BreakdownResult[BotPageRow]    `json:"pages"`
	Series           []BotPoint                             `json:"series"`
	Suppressed       bool                                   `json:"suppressed"`
}

// BotTraffic reads only the separate request aggregates. It never joins the
// human events or assigns a visitor/session identity to a crawler.
func (e *Engine) BotTraffic(ctx context.Context, sc tenant.Scope, q Query, category, verification, path string) (privacy.Safe[BotReport], error) {
	where := ch.SiteFilter + " AND " + timeRange
	p := ch.Params{"from": q.From.UTC().Format(chTime), "to": q.To.UTC().Format(chTime)}
	if category != "" {
		where += " AND category = {category:String}"
		p["category"] = category
	}
	if verification != "" {
		where += " AND verified = {verified:UInt8}"
		p["verified"] = "0"
		if verification == "verified" {
			p["verified"] = "1"
		}
	}
	if path != "" {
		where += " AND pathname = {path:String}"
		p["path"] = path
	}
	s := ch.For(e.conn, sc)
	var total, ai, verified uint64
	if err := s.QueryRow(ctx, `SELECT toUInt64(sum(requests)), toUInt64(sumIf(requests, startsWith(category, 'ai_'))),
		toUInt64(sumIf(requests, verified = 1)) FROM bot_requests WHERE `+where, p).Scan(&total, &ai, &verified); err != nil {
		return privacy.Safe[BotReport]{}, err
	}
	var crawlers []BotCrawlerRow
	if err := s.Select(ctx, &crawlers, `SELECT crawler, category, toBool(verified) AS verified, toUInt64(sum(requests)) AS requests
		FROM bot_requests WHERE `+where+` GROUP BY crawler, category, verified ORDER BY requests DESC, crawler`, p); err != nil {
		return privacy.Safe[BotReport]{}, err
	}
	var pages []BotPageRow
	if err := s.Select(ctx, &pages, fmt.Sprintf(`SELECT pathname AS path, toUInt64(sum(requests)) AS requests FROM bot_requests
		WHERE %s GROUP BY pathname ORDER BY requests DESC, pathname LIMIT %d`, where, maxGroups), p); err != nil {
		return privacy.Safe[BotReport]{}, err
	}
	var series []BotPoint
	if err := s.Select(ctx, &series, `SELECT formatDateTime(toStartOfDay(ts, `+q.tzLiteral()+`), '%Y-%m-%d') AS time,
		toUInt64(sum(requests)) AS requests FROM bot_requests WHERE `+where+` GROUP BY time ORDER BY time`, p); err != nil {
		return privacy.Safe[BotReport]{}, err
	}
	return safeBotReport(total, ai, verified, crawlers, pages, series, q.K, category != "" || verification != "" || path != ""), nil
}

// Small request groups are folded using the report's configured threshold.
// Counts describe requests, not unique bots or people.
func safeBotReport(total, ai, verified uint64, crawlers []BotCrawlerRow, pages []BotPageRow, series []BotPoint, k int, filtered bool) privacy.Safe[BotReport] {
	count := func(n uint64) *uint64 { return &n }
	split := func(n uint64) *uint64 {
		if (n > 0 && !privacy.Met(n, k)) || (total > n && !privacy.Met(total-n, k)) {
			return nil
		}
		return count(n)
	}
	out := BotReport{Requests: count(total), AIRequests: split(ai), VerifiedRequests: split(verified)}
	out.Crawlers = privacy.Breakdown(crawlers, k, func(r BotCrawlerRow) uint64 { return r.Requests },
		func(dst *BotCrawlerRow, src BotCrawlerRow) { dst.Requests += src.Requests },
		func() BotCrawlerRow { return BotCrawlerRow{Crawler: "Other", Category: "other"} }).Value()
	out.Pages = privacy.Breakdown(pages, k, func(r BotPageRow) uint64 { return r.Requests },
		func(dst *BotPageRow, src BotPageRow) { dst.Requests += src.Requests },
		func() BotPageRow { return BotPageRow{Path: "Other"} }).Value()
	out.Series = privacy.Series(series, k, func(p BotPoint) uint64 {
		if p.Requests == nil {
			return 0
		}
		return *p.Requests
	},
		func(p *BotPoint) { p.Requests = nil }).Value()
	if out.Series == nil {
		out.Series = []BotPoint{}
	}
	return privacy.Total(out, total, func() int {
		if filtered {
			return k
		}
		return 1
	}(), func(r *BotReport) {
		r.Requests, r.AIRequests, r.VerifiedRequests = nil, nil, nil
		r.Suppressed = true
	})
}

func ValidBotCategory(category string) bool {
	return category == "" || slices.Contains(BotCategories, category)
}
