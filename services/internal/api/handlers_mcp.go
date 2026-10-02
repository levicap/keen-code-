package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"keen/internal/analytics"
	"keen/internal/apikeys"
	"keen/internal/billing"
	"keen/internal/httpx"
	"keen/internal/ratelimit"
	"keen/internal/sites"
	"keen/internal/tenant"
)

// MCP server: lets AI assistants (Claude, Cursor, ChatGPT…) read a site's
// analytics with the Model Context Protocol, over its Streamable HTTP
// transport (POST /api/v1/mcp, one JSON-RPC message per request, JSON
// responses). Authentication is a site API key (Authorization: Bearer
// keen_sk_…); every tool reads that site only, read-only, through the same
// privacy layer as the dashboard, so small groups stay hidden.

var mcpVersions = []string{"2025-06-18", "2025-03-26", "2024-11-05"}

var mcpLimit = ratelimit.NewMemory(120, 30) // per key: tool calls are dashboard-sized queries

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func writeRPC(w http.ResponseWriter, id json.RawMessage, result any, rerr *rpcError) {
	resp := map[string]any{"jsonrpc": "2.0", "id": id}
	if rerr != nil {
		resp["error"] = rerr
	} else {
		resp["result"] = result
	}
	httpx.JSON(w, http.StatusOK, resp)
}

func (a *API) mcp(w http.ResponseWriter, r *http.Request) error {
	if r.Method != http.MethodPost {
		// No server-initiated stream: this server only answers requests.
		w.Header().Set("Allow", "POST")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return nil
	}
	key, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	sc, hash, err := a.apiKeys.Resolve(r.Context(), strings.TrimSpace(key))
	if errors.Is(err, apikeys.ErrInvalid) {
		w.Header().Set("WWW-Authenticate", `Bearer realm="keen-analytics"`)
		return httpx.NewError(http.StatusUnauthorized, "unauthorized", "Send a site API key as: Authorization: Bearer keen_sk_… (create one in the site's settings).")
	}
	if err != nil {
		return err
	}
	if !mcpLimit.Allow(string(hash)) {
		return httpx.ErrRateLimited
	}
	if err := a.billing.Require(r.Context(), sc.OrgID, billing.API); err != nil {
		return err
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil {
		return httpx.NewError(http.StatusRequestEntityTooLarge, "too_large", "Request too large.")
	}
	var req rpcRequest
	if err := json.Unmarshal(body, &req); err != nil || req.JSONRPC != "2.0" || req.Method == "" {
		writeRPC(w, nil, nil, &rpcError{Code: -32700, Message: "Send one JSON-RPC 2.0 message."})
		return nil
	}
	// Notifications (no id) get no response body.
	if len(req.ID) == 0 {
		w.WriteHeader(http.StatusAccepted)
		return nil
	}

	switch req.Method {
	case "initialize":
		var p struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(req.Params, &p)
		version := mcpVersions[0]
		for _, v := range mcpVersions {
			if v == p.ProtocolVersion {
				version = v
			}
		}
		writeRPC(w, req.ID, map[string]any{
			"protocolVersion": version,
			"capabilities":    map[string]any{"tools": map[string]any{"listChanged": false}},
			"serverInfo":      map[string]any{"name": "keen-analytics", "title": "Keen Analytics", "version": "1.0.0"},
			"instructions": "Read-only, privacy-first web analytics for one website (the API key's site). " +
				"Start with get_site, then get_overview. Periods: today, yesterday, 7d, 30d, 90d, 12m, or custom with from/to dates. " +
				"Counts below the site's minimum group size are hidden and come back as null: say there isn't enough data, never guess.",
		}, nil)
	case "ping":
		writeRPC(w, req.ID, map[string]any{}, nil)
	case "tools/list":
		writeRPC(w, req.ID, map[string]any{"tools": mcpTools}, nil)
	case "tools/call":
		var p struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &p); err != nil {
			writeRPC(w, req.ID, nil, &rpcError{Code: -32602, Message: "Invalid params."})
			return nil
		}
		out, err := a.mcpCall(r, sc, p.Name, p.Arguments)
		if errors.Is(err, errUnknownTool) {
			writeRPC(w, req.ID, nil, &rpcError{Code: -32602, Message: "Unknown tool: " + p.Name})
			return nil
		}
		if err != nil {
			// Tool errors go back to the model as results it can read.
			writeRPC(w, req.ID, map[string]any{"content": []any{map[string]any{"type": "text", "text": err.Error()}}, "isError": true}, nil)
			return nil
		}
		text, _ := json.Marshal(out)
		writeRPC(w, req.ID, map[string]any{
			"content":           []any{map[string]any{"type": "text", "text": string(text)}},
			"structuredContent": out,
		}, nil)
	default:
		writeRPC(w, req.ID, nil, &rpcError{Code: -32601, Message: "Method not found: " + req.Method})
	}
	return nil
}

var errUnknownTool = errors.New("unknown tool")

// --- Tools ---

var periodSchema = map[string]any{
	"period": map[string]any{"type": "string", "enum": []string{"today", "yesterday", "7d", "30d", "90d", "12m", "custom"},
		"description": "Time range, in the site's timezone. Default 30d. Use custom with from and to."},
	"from": map[string]any{"type": "string", "description": "Start date (YYYY-MM-DD) when period is custom."},
	"to":   map[string]any{"type": "string", "description": "End date (YYYY-MM-DD, inclusive) when period is custom."},
	"filters": map[string]any{"type": "object", "description": "Only count visits matching all of these, e.g. {\"source\": \"Google\", \"country\": \"FR\"}. Keys: " + strings.Join(dimensionNames(), ", ") + ".",
		"additionalProperties": map[string]any{"type": "string"}},
}

func dimensionNames() []string {
	out := make([]string, 0, len(analytics.Dimensions))
	for k := range analytics.Dimensions {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func withProps(extra map[string]any, required ...string) map[string]any {
	props := map[string]any{}
	for k, v := range periodSchema {
		props[k] = v
	}
	for k, v := range extra {
		props[k] = v
	}
	s := map[string]any{"type": "object", "properties": props, "additionalProperties": false}
	if len(required) > 0 {
		s["required"] = required
	}
	return s
}

var readOnly = map[string]any{"readOnlyHint": true, "openWorldHint": false}

var mcpTools = []map[string]any{
	{"name": "get_site", "title": "Site", "annotations": readOnly,
		"description": "The site these analytics are for: name, domains, timezone, currency, minimum group size, and whether revenue is connected.",
		"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}, "additionalProperties": false}},
	{"name": "get_overview", "title": "Overview", "annotations": readOnly,
		"description": "Headline numbers for a period and the period before it: visitors, visits, pageviews, bounce rate, average visit duration (seconds).",
		"inputSchema": withProps(nil)},
	{"name": "get_timeseries", "title": "Visitors over time", "annotations": readOnly,
		"description": "Visitors and pageviews per day (or per hour) across a period.",
		"inputSchema": withProps(map[string]any{"interval": map[string]any{"type": "string", "enum": []string{"day", "hour"}, "description": "Default: hour for today/yesterday, else day."}})},
	{"name": "get_breakdown", "title": "Breakdown", "annotations": readOnly,
		"description": "Top values of one dimension by visitors: traffic sources, campaigns, referrers, landing pages, countries, devices, browsers… Small groups are folded into \"other\".",
		"inputSchema": withProps(map[string]any{
			"dimension": map[string]any{"type": "string", "enum": dimensionNames()},
			"limit":     map[string]any{"type": "integer", "minimum": 1, "maximum": 100, "description": "Default 10."},
		}, "dimension")},
	{"name": "get_pages", "title": "Pages", "annotations": readOnly,
		"description": "Top pages: visitors, pageviews, entries, exits and average scroll depth.",
		"inputSchema": withProps(map[string]any{"limit": map[string]any{"type": "integer", "minimum": 1, "maximum": 100}})},
	{"name": "get_goals", "title": "Goals", "annotations": readOnly,
		"description": "Every goal (signups, purchases, pages, scroll depth…) with the visitors who reached it, completions and conversion rate.",
		"inputSchema": withProps(nil)},
	{"name": "get_realtime", "title": "Realtime", "annotations": readOnly,
		"description": "Visitors on the site in the last 5 minutes, with their current pages, sources and locations.",
		"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}, "additionalProperties": false}},
	{"name": "get_revenue", "title": "Revenue", "annotations": readOnly,
		"description": "Revenue for a period and the period before (from Stripe or RevenueCat): revenue, refunds, payments, customers, conversion rate, revenue per visitor, subscribers and MRR. Amounts are in minor units (cents) of the currency.",
		"inputSchema": withProps(nil)},
	{"name": "get_revenue_breakdown", "title": "Revenue by source", "annotations": readOnly,
		"description": "Revenue credited to the traffic that first brought each customer, by source, campaign, landing page, country… (or by product). Amounts in minor units.",
		"inputSchema": withProps(map[string]any{
			"dimension": map[string]any{"type": "string", "enum": []string{"source", "medium", "campaign", "referrer", "landing_page", "country", "region", "device", "product"}},
			"limit":     map[string]any{"type": "integer", "minimum": 1, "maximum": 100},
		}, "dimension")},
}

// mcpQuery turns tool arguments into the dashboard's query parameters, so
// periods, filters and limits behave exactly like the dashboard's.
func mcpQuery(r *http.Request, site sites.Site, args map[string]any) (analytics.Query, string, error) {
	v := url.Values{}
	for _, k := range []string{"period", "from", "to"} {
		if s, ok := args[k].(string); ok && s != "" {
			v.Set(k, s)
		}
	}
	if f, ok := args["filters"].(map[string]any); ok {
		for dim, val := range f {
			if s, ok := val.(string); ok {
				v.Set("f."+dim, s)
			}
		}
	}
	r2 := r.Clone(r.Context())
	u := *r.URL
	u.RawQuery = v.Encode()
	r2.URL = &u
	q, interval, err := parseQuery(r2, site, time.Now())
	if err != nil {
		var he *httpx.Error
		if errors.As(err, &he) {
			return q, interval, errors.New("invalid period: " + he.Message)
		}
	}
	return q, interval, err
}

func intArg(args map[string]any, name string, def, max int) int {
	if f, ok := args[name].(float64); ok && f >= 1 {
		return min(int(f), max)
	}
	return def
}

func (a *API) mcpCall(r *http.Request, sc tenant.Scope, name string, args map[string]any) (any, error) {
	ctx := r.Context()
	if args == nil {
		args = map[string]any{}
	}
	site, err := a.sites.Get(ctx, sc)
	if err != nil {
		return nil, err
	}
	switch name {
	case "get_site":
		revenue, err := a.revenueConnected(ctx, sc.SiteID)
		if err != nil {
			return nil, err
		}
		return map[string]any{"name": site.Name, "domains": site.Domains, "timezone": site.Timezone, "currency": site.Currency,
			"min_group_size": site.KThreshold, "revenue_connected": revenue}, nil
	case "get_overview":
		q, _, err := mcpQuery(r, site, args)
		if err != nil {
			return nil, err
		}
		res, err := a.analytics.Overview(ctx, sc, q)
		return res.Value(), err
	case "get_timeseries":
		q, interval, err := mcpQuery(r, site, args)
		if err != nil {
			return nil, err
		}
		if s, ok := args["interval"].(string); ok && (s == "day" || s == "hour") {
			interval = s
		}
		res, err := a.analytics.Timeseries(ctx, sc, q, interval)
		return map[string]any{"interval": interval, "points": res.Value()}, err
	case "get_breakdown":
		dim, _ := args["dimension"].(string)
		if _, ok := analytics.Dimensions[dim]; !ok {
			return nil, fmt.Errorf("dimension must be one of: %s", strings.Join(dimensionNames(), ", "))
		}
		q, _, err := mcpQuery(r, site, args)
		if err != nil {
			return nil, err
		}
		res, err := a.analytics.Breakdown(ctx, sc, q, dim, intArg(args, "limit", 10, 100))
		return res.Value(), err
	case "get_pages":
		q, _, err := mcpQuery(r, site, args)
		if err != nil {
			return nil, err
		}
		res, err := a.analytics.Pages(ctx, sc, q, intArg(args, "limit", 10, 100))
		return res.Value(), err
	case "get_goals":
		q, _, err := mcpQuery(r, site, args)
		if err != nil {
			return nil, err
		}
		list, err := a.goals.Goals(ctx, sc)
		if err != nil {
			return nil, err
		}
		res, err := a.analytics.Goals(ctx, sc, q, list)
		return map[string]any{"goals": res.Value()}, err
	case "get_realtime":
		res, err := a.analytics.Realtime(ctx, sc, site.KThreshold, time.Now())
		return res.Value(), err
	case "get_revenue", "get_revenue_breakdown":
		connected, err := a.revenueConnected(ctx, sc.SiteID)
		if err != nil {
			return nil, err
		}
		if !connected {
			return nil, errors.New("no revenue source is connected to this site (Stripe or RevenueCat, in the site's settings)")
		}
		if err := a.billing.Require(ctx, sc.OrgID, billing.Revenue); err != nil {
			return nil, errors.New("revenue reports aren't included in this workspace's plan")
		}
		q, _, err := mcpQuery(r, site, args)
		if err != nil {
			return nil, err
		}
		if name == "get_revenue" {
			res, err := a.analytics.RevenueOverview(ctx, sc, q, site.Currency)
			return res.Value(), err
		}
		dim, _ := args["dimension"].(string)
		if _, ok := analytics.AttributionDims[dim]; !ok && dim != "product" {
			return nil, errors.New("dimension must be one of: source, medium, campaign, referrer, landing_page, country, region, device, product")
		}
		res, err := a.analytics.RevenueBreakdown(ctx, sc, q, dim, site.Currency, intArg(args, "limit", 10, 100))
		return res.Value(), err
	}
	return nil, errUnknownTool
}

// revenueConnected reports whether the site has a revenue source (Stripe or RevenueCat).
func (a *API) revenueConnected(ctx context.Context, siteID uuid.UUID) (bool, error) {
	var ok bool
	err := a.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM stripe_connections WHERE site_id = $1)
		OR EXISTS (SELECT 1 FROM revenuecat_connections WHERE site_id = $1)`, siteID).Scan(&ok)
	return ok, err
}
