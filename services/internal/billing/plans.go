// Package billing handles plans, trials and subscriptions for Keen Analytics
// workspaces (organizations), billed through Keen Analytics' own Stripe
// account (not the site owners' Stripe connections used for revenue
// attribution). When billing isn't configured, every workspace is unlimited,
// which is what self-hosted installations and tests get.
package billing

// Feature is a capability that depends on the plan.
type Feature string

const (
	Revenue  Feature = "revenue"  // Stripe revenue attribution
	Funnels  Feature = "funnels"  // funnels and journeys
	Geo      Feature = "geo"      // geographic flows
	Share    Feature = "share"    // public dashboards
	AI       Feature = "ai"       // AI analyst
	Insights Feature = "insights" // automatic insights
	API      Feature = "api"      // server-side events API keys
	Team     Feature = "team"     // inviting team members
)

// FeatureNames are shown in upgrade messages.
var FeatureNames = map[Feature]string{
	Revenue: "Revenue attribution", Funnels: "Funnels and journeys", Geo: "Geography",
	Share: "Public dashboards", AI: "The AI analyst", Insights: "Insights",
	API: "The server-side events API", Team: "Team members",
}

// Plan is a paid tier. Prices live in Stripe (see Config.Prices).
type Plan struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Rank     int       `json:"-"`
	Events   int64     `json:"events"` // per calendar month
	Sites    int       `json:"sites"`
	Features []Feature `json:"features"`
}

func (p Plan) Has(f Feature) bool {
	for _, x := range p.Features {
		if x == f {
			return true
		}
	}
	return false
}

var (
	Starter = Plan{ID: "starter", Name: "Starter", Rank: 1, Events: 10_000, Sites: 1}
	// Growth is retained for existing subscriptions and their Stripe webhooks.
	Growth = Plan{ID: "growth", Name: "Growth", Rank: 2, Events: 100_000, Sites: 5,
		Features: []Feature{Revenue, Funnels, Geo, Share}}
	Pro = Plan{ID: "pro", Name: "Pro", Rank: 3, Events: 1_000_000, Sites: 20,
		Features: []Feature{Revenue, Funnels, Geo, Share, AI, Insights, API, Team}}
	// Plans currently offered, in upgrade order.
	Plans = []Plan{Starter, Pro}
)

// TrialPlan is what a workspace gets during its free trial.
var TrialPlan = Pro

// TrialDays is the length of the free trial.
const TrialDays = 14

// PlanByID finds a paid plan.
func PlanByID(id string) (Plan, bool) {
	if id == Growth.ID {
		return Growth, true
	}
	for _, p := range Plans {
		if p.ID == id {
			return p, true
		}
	}
	return Plan{}, false
}

// MinPlanFor is the cheapest plan that includes f.
func MinPlanFor(f Feature) Plan {
	for _, p := range Plans {
		if p.Has(f) {
			return p
		}
	}
	return Pro
}
