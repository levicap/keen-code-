package billing

import (
	"testing"
	"time"

	"keen/internal/stripe"
)

func enabled(now time.Time) *Service {
	s := &Service{stripe: stripe.NewClient("sk_test", ""), Now: func() time.Time { return now },
		cfg: Config{Prices: map[string]string{"growth_month_eur": "price_g_m_eur", "pro_year_usd": "price_p_y_usd"}}}
	return s
}

func TestEffectivePlan(t *testing.T) {
	now := time.Date(2026, 10, 1, 12, 0, 0, 0, time.UTC)
	s := enabled(now)
	cases := []struct {
		name     string
		o        orgBilling
		plan     string
		status   string
		tracking bool
	}{
		{"trial running", orgBilling{plan: "trial", trialEnds: now.Add(24 * time.Hour)}, "pro", "trial", true},
		{"trial ended", orgBilling{plan: "trial", trialEnds: now.Add(-time.Hour)}, "", "expired", false},
		{"paid growth", orgBilling{plan: "growth", status: "active", trialEnds: now.Add(-time.Hour)}, "growth", "active", true},
		{"card failing", orgBilling{plan: "starter", status: "past_due", trialEnds: now.Add(-time.Hour)}, "starter", "past_due", true},
		{"cancelled after trial", orgBilling{plan: "pro", status: "canceled", trialEnds: now.Add(-time.Hour)}, "", "expired", false},
		{"cancelled during trial", orgBilling{plan: "pro", status: "canceled", trialEnds: now.Add(time.Hour)}, "pro", "trial", true},
	}
	for _, c := range cases {
		p, status, tracking := s.effective(c.o)
		if p.ID != c.plan || status != c.status || tracking != c.tracking {
			t.Errorf("%s: got %q %q %v", c.name, p.ID, status, tracking)
		}
	}
}

func TestPlansAndFeatures(t *testing.T) {
	if MinPlanFor(Revenue).ID != "pro" || MinPlanFor(AI).ID != "pro" || MinPlanFor(Team).ID != "pro" {
		t.Fatal("wrong minimum plans")
	}
	if Starter.Has(Funnels) || !Growth.Has(Share) || Growth.Has(AI) || !TrialPlan.Has(AI) {
		t.Fatal("wrong feature sets")
	}
	for i := 1; i < len(Plans); i++ {
		if Plans[i].Events <= Plans[i-1].Events || Plans[i].Sites <= Plans[i-1].Sites {
			t.Fatal("plans must grow in limits")
		}
	}
}

func TestTwoPlansWithLegacyGrowthSupport(t *testing.T) {
	if len(Plans) != 2 || Plans[0].ID != "starter" || Plans[1].ID != "pro" {
		t.Fatal("only Starter and Pro should be offered")
	}
	p, ok := PlanByID("growth")
	if !ok || p.Sites != 5 || !p.Has(Revenue) || p.Has(AI) {
		t.Fatal("existing Growth subscriptions must keep their entitlements")
	}
}

func TestPlanForPrice(t *testing.T) {
	s := enabled(time.Now())
	if p, i, c, ok := s.PlanForPrice("price_p_y_usd"); !ok || p != "pro" || i != "year" || c != "usd" {
		t.Fatalf("got %q %q %q %v", p, i, c, ok)
	}
	if _, _, _, ok := s.PlanForPrice("price_unknown"); ok {
		t.Fatal("unknown price matched")
	}
}

func TestDisabledMeansUnlimited(t *testing.T) {
	var s *Service
	if s.Enabled() {
		t.Fatal("nil service must be disabled")
	}
	d := NewService(nil, nil, Config{})
	if d.Enabled() || d.Require(t.Context(), [16]byte{}, AI) != nil || d.CheckSiteLimit(t.Context(), [16]byte{}) != nil {
		t.Fatal("without billing, everything is allowed")
	}
}
