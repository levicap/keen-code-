// Package api is the dashboard-facing HTTP API.
package api

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/ai"
	"keen/internal/analytics"
	"keen/internal/apikeys"
	"keen/internal/auth"
	"keen/internal/billing"
	"keen/internal/config"
	"keen/internal/goals"
	"keen/internal/httpx"
	"keen/internal/insights"
	"keen/internal/jobs"
	"keen/internal/milestones"
	"keen/internal/oauth"
	"keen/internal/objstore"
	"keen/internal/orgs"
	"keen/internal/ratelimit"
	"keen/internal/revenue"
	"keen/internal/searchconsole"
	"keen/internal/segments"
	"keen/internal/sites"
	"keen/internal/tenant"
)

type Deps struct {
	Config    config.Config
	Log       *slog.Logger
	Pool      *pgxpool.Pool
	Auth      *auth.Service
	Orgs      *orgs.Service
	Sites     *sites.Service
	Analytics *analytics.Engine
	Stripe    *revenue.Connections
	Goals     *goals.Service
	Jobs      *jobs.Client
	// Analyst is nil when no Anthropic API key is configured.
	Analyst  *ai.Analyst
	AITools  ai.Toolbox
	AIStore  *ai.Store
	Insights *insights.Generator
	Store    objstore.Store
	APIKeys  *apikeys.Service
	// SearchConsole holds sites' Google Search Console connections.
	SearchConsole *searchconsole.Service
	// Billing is Keen Analytics' own plans; disabled means unlimited.
	Billing *billing.Service
}

type API struct {
	cfg       config.Config
	log       *slog.Logger
	pool      *pgxpool.Pool
	auth      *auth.Service
	orgs      *orgs.Service
	sites     *sites.Service
	analytics *analytics.Engine
	stripe    *revenue.Connections
	goals     *goals.Service
	jobs      *jobs.Client
	analyst   *ai.Analyst
	aiTools   ai.Toolbox
	aiStore   *ai.Store
	insights  *insights.Generator
	store     objstore.Store
	apiKeys   *apikeys.Service
	aiLimit   ratelimit.Limiter
	refreshes ratelimit.Limiter
	cookies   cookieConfig
	billing   *billing.Service
	quests    *milestones.Service
	segments  *segments.Service
	oauth     *oauth.Service
	google    *auth.Google
	gsc       *searchconsole.Service
	hasher    *ratelimit.KeyHasher
	rt        *router
	handler   http.Handler
}

func New(d Deps) *API {
	a := &API{
		cfg:       d.Config,
		log:       d.Log,
		pool:      d.Pool,
		auth:      d.Auth,
		orgs:      d.Orgs,
		sites:     d.Sites,
		analytics: d.Analytics,
		stripe:    d.Stripe,
		goals:     d.Goals,
		jobs:      d.Jobs,
		analyst:   d.Analyst,
		aiTools:   d.AITools,
		aiStore:   d.AIStore,
		insights:  d.Insights,
		store:     d.Store,
		apiKeys:   d.APIKeys,
		billing:   d.Billing,
		quests:    &milestones.Service{Pool: d.Pool, Analytics: d.Analytics, Now: time.Now},
		segments:  segments.NewService(d.Pool),
		oauth:     &oauth.Service{Pool: d.Pool, Pepper: oauth.Pepper(d.Config.MasterKey)},
		aiLimit:   ratelimit.NewMemory(6, 3),
		refreshes: ratelimit.NewMemory(2, 2),
		cookies:   cookieConfig{domain: d.Config.CookieDomain, secure: d.Config.CookieSecure, ttl: d.Config.SessionTTL},
		google: &auth.Google{
			ClientID:     d.Config.GoogleClientID,
			ClientSecret: d.Config.GoogleClientSecret,
			RedirectURL:  d.Config.PublicAPIURL + "/api/v1/auth/google/callback",
		},
		gsc:    d.SearchConsole,
		hasher: ratelimit.NewKeyHasher(),
		rt:     &router{mux: http.NewServeMux(), log: d.Log, tenants: tenant.NewResolver(d.Pool)},
	}
	a.routes()
	a.handler = httpx.Chain(a.rt.mux,
		httpx.Recover(a.log),
		httpx.WithRequestID,
		httpx.AccessLog(a.log),
		httpx.SecureHeaders,
		httpx.CORS(a.cfg.AppOrigin),
		httpx.BodyLimit(1<<20), // JSON handlers enforce httpx.MaxJSONBody; webhooks can be larger
		a.withSession,
	)
	return a
}

// UseLLM runs the analyst on the given model client with the real toolbox.
// Integration tests use it to script the model.
func (a *API) UseLLM(llm ai.LLM) {
	a.analyst = &ai.Analyst{LLM: llm, Tools: a.aiTools, Model: a.cfg.AIModel, Log: a.log}
}

// UseBilling replaces the billing service; integration tests turn billing on
// against a fake Stripe.
func (a *API) UseBilling(b *billing.Service) { a.billing = b }

// UseGoogle replaces the Google OAuth settings; integration tests point it at
// a fake Google.
func (a *API) UseGoogle(g *auth.Google) { a.google = g }

// UseSearchConsole replaces the Google Search Console client (tests).
func (a *API) UseSearchConsole(c *searchconsole.Client) { a.gsc.UseClient(c) }

func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) { a.handler.ServeHTTP(w, r) }

// Routes lists every registered route with its access level.
func (a *API) Routes() []Route { return append([]Route(nil), a.rt.routes...) }

func (a *API) routes() {
	rt := a.rt
	rt.public("GET", "/healthz", func(w http.ResponseWriter, r *http.Request) error {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok"})
		return nil
	})
	rt.public("GET", "/readyz", a.ready)

	// Accounts
	rt.public("POST", "/api/v1/auth/signup", a.signup)
	rt.public("POST", "/api/v1/auth/signup/complete", a.completeSignup)
	rt.public("POST", "/api/v1/auth/login", a.login)
	rt.public("POST", "/api/v1/auth/password/forgot", a.forgotPassword)
	rt.public("POST", "/api/v1/auth/password/reset", a.resetPassword)
	rt.public("GET", "/api/v1/auth/providers", a.authProviders)
	rt.public("GET", "/api/v1/auth/google/start", a.googleStart)
	rt.public("GET", "/api/v1/auth/google/callback", a.googleCallback)
	rt.authed("POST", "/api/v1/auth/logout", a.logout)
	rt.authed("GET", "/api/v1/auth/me", a.me)
	rt.public("GET", "/api/v1/auth/session", a.session)
	// MCP server for AI assistants, authenticated with OAuth or a site API key.
	rt.public("POST", "/api/v1/mcp", a.mcp)
	rt.public("GET", "/api/v1/mcp", a.mcp)
	rt.public("GET", "/.well-known/oauth-protected-resource", a.protectedResource)
	rt.public("GET", "/.well-known/oauth-protected-resource/api/v1/mcp", a.protectedResource)
	rt.public("GET", "/.well-known/oauth-authorization-server", a.authServerMetadata)
	rt.public("POST", "/api/v1/oauth/register", a.oauthRegister)
	rt.public("POST", "/api/v1/oauth/token", a.oauthToken)
	rt.public("POST", "/api/v1/oauth/revoke", a.oauthRevoke)
	rt.authed("GET", "/api/v1/oauth/authorize", a.oauthAuthorizeInfo)
	rt.authed("POST", "/api/v1/oauth/authorize", a.oauthAuthorize)
	rt.authed("GET", "/api/v1/oauth/grants", a.oauthGrants)
	rt.authed("DELETE", "/api/v1/oauth/grants/{grantID}", a.oauthRevokeGrant)
	rt.authed("DELETE", "/api/v1/auth/me", a.deleteAccount)

	// Billing (per workspace)
	rt.org("GET", "/api/v1/orgs/{orgID}/billing", tenant.Viewer, a.billingState)
	rt.org("POST", "/api/v1/orgs/{orgID}/billing/checkout", tenant.Admin, a.billingCheckout)
	rt.org("POST", "/api/v1/orgs/{orgID}/billing/portal", tenant.Admin, a.billingPortal)
	rt.webhook("POST", "/api/v1/billing/webhook", a.billingWebhook)

	// Organizations
	rt.authed("GET", "/api/v1/admin/stats", a.adminStats)
	rt.authed("GET", "/api/v1/orgs", a.listOrgs)
	rt.authed("POST", "/api/v1/orgs", a.createOrg)
	rt.org("GET", "/api/v1/orgs/{orgID}", tenant.Viewer, a.getOrg)
	rt.org("PATCH", "/api/v1/orgs/{orgID}", tenant.Admin, a.renameOrg)
	rt.org("DELETE", "/api/v1/orgs/{orgID}", tenant.Owner, a.deleteOrg)
	rt.org("GET", "/api/v1/orgs/{orgID}/deletions", tenant.Admin, a.listDeletions)
	rt.org("GET", "/api/v1/orgs/{orgID}/audit-log", tenant.Admin, a.auditLog)
	rt.org("GET", "/api/v1/orgs/{orgID}/members", tenant.Viewer, a.listMembers)
	rt.org("PATCH", "/api/v1/orgs/{orgID}/members/{userID}", tenant.Owner, a.updateMember)
	rt.org("DELETE", "/api/v1/orgs/{orgID}/members/{userID}", tenant.Viewer, a.removeMember)
	rt.org("GET", "/api/v1/orgs/{orgID}/invitations", tenant.Admin, a.listInvitations)
	rt.org("POST", "/api/v1/orgs/{orgID}/invitations", tenant.Admin, a.gate(billing.Team, a.createInvitation))
	rt.org("DELETE", "/api/v1/orgs/{orgID}/invitations/{invitationID}", tenant.Admin, a.revokeInvitation)
	rt.public("POST", "/api/v1/invitations/preview", a.previewInvitation)
	rt.public("POST", "/api/v1/invitations/accept", a.acceptInvitation)

	// Sites
	rt.org("GET", "/api/v1/orgs/{orgID}/sites", tenant.Viewer, a.listSites)
	rt.org("POST", "/api/v1/orgs/{orgID}/sites", tenant.Admin, a.createSite)
	rt.site("GET", "/api/v1/sites/{siteID}", tenant.Viewer, a.getSite)
	rt.site("PATCH", "/api/v1/sites/{siteID}", tenant.Admin, a.updateSite)
	rt.site("DELETE", "/api/v1/sites/{siteID}", tenant.Admin, a.deleteSite)
	rt.site("POST", "/api/v1/sites/{siteID}/domains", tenant.Admin, a.addDomain)
	rt.site("DELETE", "/api/v1/sites/{siteID}/domains/{hostname}", tenant.Admin, a.removeDomain)

	// Analytics (read-only for every member)
	rt.site("GET", "/api/v1/sites/{siteID}/install-status", tenant.Viewer, a.installStatus)
	rt.site("GET", "/api/v1/sites/{siteID}/crawler-status", tenant.Viewer, a.crawlerStatus)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/overview", tenant.Viewer, a.statsOverview)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/timeseries", tenant.Viewer, a.statsTimeseries)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/breakdown/{dim}", tenant.Viewer, a.statsBreakdown)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/pages", tenant.Viewer, a.statsPages)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/bots", tenant.Viewer, a.statsBots)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/hourly", tenant.Viewer, a.statsHourly)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/realtime", tenant.Viewer, a.statsRealtime)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/realtime/stream", tenant.Viewer, a.statsRealtimeStream)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/realtime/visits", tenant.Viewer, a.statsLiveVisits)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/online/stream", tenant.Viewer, a.statsOnlineStream)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/goals/series", tenant.Viewer, a.statsGoalSeries)
	rt.site("GET", "/api/v1/sites/{siteID}/milestones", tenant.Viewer, a.siteMilestones)
	rt.site("GET", "/api/v1/sites/{siteID}/replay/frame", tenant.Viewer, a.replayFrame)
	rt.site("GET", "/api/v1/sites/{siteID}/favicon", tenant.Viewer, a.siteFavicon)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/people", tenant.Viewer, a.statsPeople)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/people/{key}", tenant.Viewer, a.statsPersonTimeline)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/goals/{goalID}/people", tenant.Viewer, a.statsGoalConverters)

	// Goals and funnels
	rt.site("GET", "/api/v1/sites/{siteID}/goals", tenant.Viewer, a.listGoals)
	rt.site("POST", "/api/v1/sites/{siteID}/goals", tenant.Admin, a.createGoal)
	rt.site("DELETE", "/api/v1/sites/{siteID}/goals/{goalID}", tenant.Admin, a.deleteGoal)
	rt.site("GET", "/api/v1/sites/{siteID}/funnels", tenant.Viewer, a.listFunnels)
	rt.site("POST", "/api/v1/sites/{siteID}/funnels", tenant.Admin, a.gate(billing.Funnels, a.createFunnel))
	rt.site("DELETE", "/api/v1/sites/{siteID}/funnels/{funnelID}", tenant.Admin, a.deleteFunnel)
	rt.site("GET", "/api/v1/sites/{siteID}/segments", tenant.Viewer, a.listSegments)
	rt.site("POST", "/api/v1/sites/{siteID}/segments", tenant.Admin, a.createSegment)
	rt.site("PUT", "/api/v1/sites/{siteID}/segments/{segmentID}", tenant.Admin, a.updateSegment)
	rt.site("DELETE", "/api/v1/sites/{siteID}/segments/{segmentID}", tenant.Admin, a.deleteSegment)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/goals", tenant.Viewer, a.statsGoals)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/funnels/{funnelID}", tenant.Viewer, a.gate(billing.Funnels, a.statsFunnel))
	rt.site("GET", "/api/v1/sites/{siteID}/stats/journeys", tenant.Viewer, a.gate(billing.Funnels, a.statsJourneys))
	rt.site("GET", "/api/v1/sites/{siteID}/stats/geo-flows", tenant.Viewer, a.gate(billing.Geo, a.statsGeoFlows))

	// Public dashboards (read-only share links)
	rt.site("PUT", "/api/v1/sites/{siteID}/share", tenant.Admin, a.gate(billing.Share, a.setShare))
	rt.public("GET", "/api/v1/badge/{file}", a.liveBadge)
	rt.shared(a, "/api/v1/share/{token}", false, a.shareInfo)
	rt.shared(a, "/api/v1/share/{token}/stats/overview", false, a.statsOverview)
	rt.shared(a, "/api/v1/share/{token}/stats/timeseries", false, a.statsTimeseries)
	rt.shared(a, "/api/v1/share/{token}/stats/breakdown/{dim}", false, a.statsBreakdown)
	rt.shared(a, "/api/v1/share/{token}/stats/pages", false, a.statsPages)
	rt.shared(a, "/api/v1/share/{token}/stats/hourly", false, a.statsHourly)
	rt.shared(a, "/api/v1/share/{token}/stats/realtime", false, a.statsRealtime)
	rt.shared(a, "/api/v1/share/{token}/stats/online/stream", false, a.statsOnlineStream)
	rt.shared(a, "/api/v1/share/{token}/stats/revenue", true, a.statsRevenue)
	rt.shared(a, "/api/v1/share/{token}/stats/revenue/timeseries", true, a.statsRevenueTimeseries)
	rt.shared(a, "/api/v1/share/{token}/stats/revenue/breakdown/{dim}", true, a.statsRevenueBreakdown)

	// Core Web Vitals
	rt.site("GET", "/api/v1/sites/{siteID}/stats/heatmap", tenant.Viewer, a.statsHeatmap)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/heatmap/pages", tenant.Viewer, a.statsHeatmapPages)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/vitals", tenant.Viewer, a.statsVitals)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/vitals/breakdown/{dim}", tenant.Viewer, a.statsVitalsBreakdown)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/vitals/conversion", tenant.Viewer, a.statsVitalsConversion)

	// Revenue
	rt.site("GET", "/api/v1/sites/{siteID}/stripe", tenant.Viewer, a.stripeStatus)
	rt.site("PUT", "/api/v1/sites/{siteID}/stripe", tenant.Admin, a.gate(billing.Revenue, a.stripeConnect))
	rt.site("DELETE", "/api/v1/sites/{siteID}/stripe", tenant.Admin, a.stripeDisconnect)
	rt.webhook("POST", "/api/v1/stripe/webhook/{siteID}", a.stripeWebhook)
	rt.site("GET", "/api/v1/sites/{siteID}/search-console", tenant.Viewer, a.gscStatus)
	rt.site("GET", "/api/v1/sites/{siteID}/search-console/connect", tenant.Admin, a.gscConnect)
	rt.site("PUT", "/api/v1/sites/{siteID}/search-console", tenant.Admin, a.gscSetProperty)
	rt.site("DELETE", "/api/v1/sites/{siteID}/search-console", tenant.Admin, a.gscDisconnect)
	rt.authed("GET", "/api/v1/search-console/callback", a.gscCallback)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/search", tenant.Viewer, a.statsSearch)
	rt.site("GET", "/api/v1/sites/{siteID}/revenuecat", tenant.Viewer, a.revenueCatStatus)
	rt.site("PUT", "/api/v1/sites/{siteID}/revenuecat", tenant.Admin, a.gate(billing.Revenue, a.revenueCatConnect))
	rt.site("DELETE", "/api/v1/sites/{siteID}/revenuecat", tenant.Admin, a.revenueCatDisconnect)
	rt.webhook("POST", "/api/v1/revenuecat/webhook/{siteID}", a.revenueCatWebhook)
	rt.site("GET", "/api/v1/sites/{siteID}/stats/revenue", tenant.Viewer, a.gate(billing.Revenue, a.statsRevenue))
	rt.site("GET", "/api/v1/sites/{siteID}/stats/revenue/timeseries", tenant.Viewer, a.gate(billing.Revenue, a.statsRevenueTimeseries))
	rt.site("GET", "/api/v1/sites/{siteID}/stats/revenue/breakdown/{dim}", tenant.Viewer, a.gate(billing.Revenue, a.statsRevenueBreakdown))

	// AI analyst and insights
	rt.site("GET", "/api/v1/sites/{siteID}/ai/status", tenant.Viewer, a.aiStatus)
	rt.site("POST", "/api/v1/sites/{siteID}/ai/ask", tenant.Viewer, a.gate(billing.AI, a.aiAsk))
	rt.site("GET", "/api/v1/sites/{siteID}/ai/conversations", tenant.Viewer, a.aiConversations)
	rt.site("GET", "/api/v1/sites/{siteID}/ai/conversations/{conversationID}", tenant.Viewer, a.aiConversation)
	rt.site("DELETE", "/api/v1/sites/{siteID}/ai/conversations/{conversationID}", tenant.Viewer, a.aiDeleteConversation)
	rt.site("GET", "/api/v1/sites/{siteID}/insights", tenant.Viewer, a.gate(billing.Insights, a.listInsights))
	rt.site("POST", "/api/v1/sites/{siteID}/insights/refresh", tenant.Admin, a.gate(billing.Insights, a.refreshInsights))

	// Data lifecycle: exports, deletion, API keys
	rt.site("GET", "/api/v1/sites/{siteID}/exports", tenant.Admin, a.listExports)
	rt.site("POST", "/api/v1/sites/{siteID}/exports", tenant.Admin, a.createExport)
	rt.site("GET", "/api/v1/sites/{siteID}/exports/{exportID}/download", tenant.Admin, a.downloadExport)
	rt.site("POST", "/api/v1/sites/{siteID}/data/delete", tenant.Admin, a.deleteSiteData)
	rt.site("GET", "/api/v1/sites/{siteID}/api-keys", tenant.Admin, a.listAPIKeys)
	rt.site("POST", "/api/v1/sites/{siteID}/api-keys", tenant.Admin, a.gate(billing.API, a.createAPIKey))
	rt.site("DELETE", "/api/v1/sites/{siteID}/api-keys/{keyID}", tenant.Admin, a.revokeAPIKey)
}

func (a *API) ready(w http.ResponseWriter, r *http.Request) error {
	if err := a.pool.Ping(r.Context()); err != nil {
		httpx.JSON(w, http.StatusServiceUnavailable, map[string]string{"status": "postgres unavailable"})
		return nil
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"status": "ready"})
	return nil
}
