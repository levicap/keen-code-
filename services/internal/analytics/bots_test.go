package analytics

import "testing"

func TestBotReportProtection(t *testing.T) {
	n := uint64(2)
	r := safeBotReport(18, 16, 16, []BotCrawlerRow{
		{Crawler: "GPTBot", Requests: 10}, {Crawler: "Bingbot", Requests: 6}, {Crawler: "Private", Requests: 2},
	}, []BotPageRow{{Path: "/", Requests: 10}, {Path: "/pricing", Requests: 6}, {Path: "/rare", Requests: 2}},
		[]BotPoint{{Time: "2026-10-19", Requests: &n}}, 5, false).Value()
	if r.Requests == nil || *r.Requests != 18 || r.AIRequests != nil || r.VerifiedRequests != nil {
		t.Fatalf("split revealed small complement: %+v", r)
	}
	if len(r.Crawlers.Rows) != 1 || r.Crawlers.Other == nil || r.Crawlers.Other.Requests != 8 || r.Crawlers.Other.Crawler != "Other" {
		t.Fatalf("crawler suppression: %+v", r.Crawlers)
	}
	if len(r.Pages.Rows) != 1 || r.Pages.Other == nil || r.Pages.Other.Requests != 8 || r.Series[0].Requests != nil {
		t.Fatalf("page or day suppression: %+v", r)
	}
	small := safeBotReport(2, 2, 0, []BotCrawlerRow{{Crawler: "GPTBot", Requests: 2}}, nil, nil, 5, true).Value()
	if !small.Suppressed || small.Requests != nil || !small.Crawlers.Suppressed {
		t.Fatalf("filtered small group exposed: %+v", small)
	}
	optedOut := safeBotReport(2, 2, 0, []BotCrawlerRow{{Crawler: "GPTBot", Requests: 2}}, nil, nil, 1, true).Value()
	if optedOut.Suppressed || len(optedOut.Crawlers.Rows) != 1 || *optedOut.AIRequests != 2 {
		t.Fatal("k=1 ignored")
	}
	empty := safeBotReport(0, 0, 0, nil, nil, nil, 5, false).Value()
	if empty.Requests == nil || *empty.Requests != 0 || empty.Series == nil {
		t.Fatal("empty report should have zero totals and empty arrays")
	}
	for _, category := range []string{"bogus", "search|social", "ai", "' OR 1=1"} {
		if ValidBotCategory(category) {
			t.Errorf("accepted category: %q", category)
		}
	}
}
