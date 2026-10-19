package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"

	"keen/internal/ai"
	"keen/internal/analytics"
	"keen/internal/apikeys"
	"keen/internal/audit"
	"keen/internal/auth"
	"keen/internal/billing"
	"keen/internal/httpx"
	"keen/internal/oauth"
	"keen/internal/ratelimit"
	"keen/internal/sites"
	"keen/internal/tenant"
)

// MCP server: lets AI assistants (Claude, ChatGPT, Cursor…) read and manage
// a workspace's analytics with the Model Context Protocol, over its
// Streamable HTTP transport (POST /api/v1/mcp, one JSON-RPC message per
// request, JSON responses).
//
// Two kinds of credentials are accepted:
//   - an OAuth access token (keen_at_…) from the OAuth flow in
//     handlers_oauth.go: acts as the member who approved it, for every site of
//     one workspace, with the read and possibly write scopes;
//   - a site API key (keen_sk_…): read-only, for that one site.
//
// Every tool runs the same handler as the dashboard (same parameters,
// validation, plan gates and privacy layer), so small groups stay hidden.

var mcpVersions = []string{"2025-06-18", "2025-03-26", "2024-11-05"}

var mcpLimit = ratelimit.NewMemory(120, 30) // per credential: tool calls are dashboard-sized queries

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

// mcpCaller is who a request acts for.
type mcpCaller struct {
	key     *tenant.Scope // site API key: read-only, one site
	keyHash []byte
	oauth   *oauth.Caller
}

func (c mcpCaller) rateKey() string {
	if c.oauth != nil {
		return "grant:" + c.oauth.GrantID.String()
	}
	return "key:" + string(c.keyHash)
}

func (c mcpCaller) orgID() uuid.UUID {
	if c.oauth != nil {
		return c.oauth.OrgID
	}
	return c.key.OrgID
}

func (c mcpCaller) canWrite() bool { return c.oauth != nil && c.oauth.Can(oauth.ScopeWrite) }

// mcpResource is the MCP server's URL, the audience of its access tokens.
func (a *API) mcpResource() string { return a.cfg.PublicAPIURL + "/api/v1/mcp" }

func (a *API) mcpUnauthorized(w http.ResponseWriter, invalid bool) error {
	v := `Bearer realm="keen-analytics", resource_metadata="` + a.cfg.PublicAPIURL + `/.well-known/oauth-protected-resource"`
	if invalid {
		v += `, error="invalid_token"`
	}
	w.Header().Set("WWW-Authenticate", v)
	return httpx.NewError(http.StatusUnauthorized, "unauthorized",
		"Connect with OAuth, or send a site API key as: Authorization: Bearer keen_sk_… (create one in the site's settings).")
}

func (a *API) mcpAuth(w http.ResponseWriter, r *http.Request) (mcpCaller, error) {
	token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	token = strings.TrimSpace(token)
	switch {
	case token == "":
		return mcpCaller{}, a.mcpUnauthorized(w, false)
	case strings.HasPrefix(token, oauth.AccessPrefix):
		c, err := a.oauth.Resolve(r.Context(), token)
		if errors.Is(err, oauth.ErrInvalidToken) || (err == nil && c.Resource != "" && c.Resource != a.mcpResource()) {
			return mcpCaller{}, a.mcpUnauthorized(w, true)
		}
		if err != nil {
			return mcpCaller{}, err
		}
		return mcpCaller{oauth: &c}, nil
	default:
		sc, hash, err := a.apiKeys.Resolve(r.Context(), token)
		if errors.Is(err, apikeys.ErrInvalid) {
			return mcpCaller{}, a.mcpUnauthorized(w, true)
		}
		if err != nil {
			return mcpCaller{}, err
		}
		return mcpCaller{key: &sc, keyHash: hash}, nil
	}
}

func (a *API) mcp(w http.ResponseWriter, r *http.Request) error {
	if r.Method != http.MethodPost {
		// No server-initiated stream: this server only answers requests.
		w.Header().Set("Allow", "POST")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return nil
	}
	caller, err := a.mcpAuth(w, r)
	if err != nil {
		return err
	}
	if !mcpLimit.Allow(caller.rateKey()) {
		return httpx.ErrRateLimited
	}
	if err := a.billing.Require(r.Context(), caller.orgID(), billing.API); err != nil {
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
			"capabilities":    map[string]any{"tools": map[string]any{"listChanged": false}, "prompts": map[string]any{"listChanged": false}},
			"serverInfo":      map[string]any{"name": "keen-analytics", "title": "Keen Analytics", "version": "2.0.0"},
			"instructions":    mcpInstructions(caller),
		}, nil)
	case "ping":
		writeRPC(w, req.ID, map[string]any{}, nil)
	case "tools/list":
		list := []map[string]any{}
		for _, t := range a.mcpTools() {
			if !t.Write || caller.canWrite() {
				list = append(list, t.describe(caller.oauth != nil))
			}
		}
		writeRPC(w, req.ID, map[string]any{"tools": list}, nil)
	case "tools/call":
		var p struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &p); err != nil {
			writeRPC(w, req.ID, nil, &rpcError{Code: -32602, Message: "Invalid params."})
			return nil
		}
		t, ok := a.mcpTool(p.Name)
		if !ok {
			writeRPC(w, req.ID, nil, &rpcError{Code: -32602, Message: "Unknown tool: " + p.Name})
			return nil
		}
		out, err := a.runTool(r, caller, t, p.Arguments)
		if err != nil {
			// Tool errors go back to the model as results it can read.
			writeRPC(w, req.ID, map[string]any{"content": []any{map[string]any{"type": "text", "text": err.Error()}}, "isError": true}, nil)
			return nil
		}
		text, _ := json.Marshal(out)
		result := map[string]any{"content": []any{map[string]any{"type": "text", "text": string(text)}}}
		if _, isObject := out.(map[string]any); isObject {
			result["structuredContent"] = out
		}
		writeRPC(w, req.ID, result, nil)
	case "prompts/list":
		writeRPC(w, req.ID, map[string]any{"prompts": mcpPromptList()}, nil)
	case "prompts/get":
		var p struct {
			Name      string            `json:"name"`
			Arguments map[string]string `json:"arguments"`
		}
		_ = json.Unmarshal(req.Params, &p)
		msg, ok := mcpPrompt(p.Name, p.Arguments)
		if !ok {
			writeRPC(w, req.ID, nil, &rpcError{Code: -32602, Message: "Unknown prompt: " + p.Name})
			return nil
		}
		writeRPC(w, req.ID, msg, nil)
	default:
		writeRPC(w, req.ID, nil, &rpcError{Code: -32601, Message: "Method not found: " + req.Method})
	}
	return nil
}

func mcpInstructions(c mcpCaller) string {
	var b strings.Builder
	b.WriteString("Privacy-first web analytics. ")
	if c.oauth != nil {
		b.WriteString("This connection covers every site of one workspace: call list_sites first and pass site_id to the other tools. ")
		if c.canWrite() {
			b.WriteString("It can also create and delete goals, funnels and segments; confirm with the user before changing anything. ")
		} else {
			b.WriteString("It is read-only. ")
		}
	} else {
		b.WriteString("This connection is read-only and covers one site (the API key's): start with get_site. ")
	}
	b.WriteString("Periods: today, yesterday, 7d, 30d, 90d, 12m, or custom with from/to dates (YYYY-MM-DD). " +
		"Filters are a list of {dim, op, values}: ops is, is_not, contains, not_contains, starts_with; several values mean any of them. " +
		"Add compare (previous, year, or custom with compare_from/compare_to) to compare periods. " +
		"Counts below the site's minimum group size are hidden and come back as null: say there isn't enough data, never guess.")
	return b.String()
}

// --- Tool registry ---

// mcpToolDef is one MCP tool: its schema, who may call it, and how it runs.
type mcpToolDef struct {
	Name, Title, Description string
	Props                    map[string]any
	Required                 []string
	// Write tools change the site's configuration; they need the write scope
	// and MinRole (Admin), and are recorded in the audit log.
	Write, Destructive bool
	NoSite             bool        // runs without a site (list_sites)
	MinRole            tenant.Role // default Viewer
	Run                func(c *toolCall) (any, error)
}

func (t mcpToolDef) describe(oauthCaller bool) map[string]any {
	props := map[string]any{}
	for k, v := range t.Props {
		props[k] = v
	}
	if oauthCaller && !t.NoSite {
		props["site_id"] = map[string]any{"type": "string", "description": "The site's ID, from list_sites. Optional when the workspace has one site."}
	}
	schema := map[string]any{"type": "object", "properties": props, "additionalProperties": false}
	if len(t.Required) > 0 {
		schema["required"] = t.Required
	}
	ann := map[string]any{"readOnlyHint": !t.Write, "openWorldHint": false}
	if t.Write {
		ann["destructiveHint"] = t.Destructive
		ann["idempotentHint"] = false
	}
	return map[string]any{"name": t.Name, "title": t.Title, "description": t.Description, "inputSchema": schema, "annotations": ann}
}

func (a *API) mcpTool(name string) (mcpToolDef, bool) {
	for _, t := range a.mcpTools() {
		if t.Name == name {
			return t, true
		}
	}
	return mcpToolDef{}, false
}

// toolCall is one tool invocation, bound to a site the caller may read.
type toolCall struct {
	a      *API
	r      *http.Request
	ctx    context.Context
	caller mcpCaller
	sc     tenant.Scope
	site   sites.Site
	args   map[string]any
}

var errNoSite = errors.New("pass site_id: this workspace has several sites (see list_sites)")

// runTool authorizes the call, binds its site and runs it.
func (a *API) runTool(r *http.Request, caller mcpCaller, t mcpToolDef, args map[string]any) (any, error) {
	ctx := r.Context()
	if args == nil {
		args = map[string]any{}
	}
	if t.Write && !caller.canWrite() {
		return nil, errors.New("this connection is read-only: reconnect and allow changes to use " + t.Name)
	}
	c := &toolCall{a: a, r: r, ctx: ctx, caller: caller, args: args}
	if !t.NoSite {
		sc, err := a.toolScope(ctx, caller, args, t.MinRole)
		if err != nil {
			return nil, err
		}
		site, err := a.sites.Get(ctx, sc)
		if err != nil {
			return nil, err
		}
		c.sc, c.site = sc, site
	}
	out, err := t.Run(c)
	if err != nil {
		return nil, err
	}
	if t.Write {
		meta := map[string]any{"tool": t.Name, "client_id": caller.oauth.ClientID, "client_name": caller.oauth.ClientName}
		if err := audit.Record(ctx, a.pool, audit.Entry{OrgID: c.sc.OrgID, ActorID: c.sc.UserID, Action: "mcp.tool_call",
			TargetType: "site", TargetID: c.sc.SiteID.String(), Metadata: meta}); err != nil {
			a.log.Error("mcp audit", "err", err)
		}
	}
	return out, nil
}

// toolScope resolves the site a call works on. API keys are bound to one
// site; OAuth callers act as their member in their workspace.
func (a *API) toolScope(ctx context.Context, caller mcpCaller, args map[string]any, minRole tenant.Role) (tenant.Scope, error) {
	if minRole == "" {
		minRole = tenant.Viewer
	}
	if caller.key != nil {
		return *caller.key, nil
	}
	o := caller.oauth
	raw, _ := args["site_id"].(string)
	var siteID uuid.UUID
	if raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			return tenant.Scope{}, errors.New("site_id is not a site ID (see list_sites)")
		}
		siteID = id
	} else {
		var ids []uuid.UUID
		rows, err := a.pool.Query(ctx, `SELECT id FROM sites WHERE organization_id = $1 AND deleted_at IS NULL LIMIT 2`, o.OrgID)
		if err != nil {
			return tenant.Scope{}, err
		}
		for rows.Next() {
			var id uuid.UUID
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return tenant.Scope{}, err
			}
			ids = append(ids, id)
		}
		rows.Close()
		if len(ids) != 1 {
			return tenant.Scope{}, errNoSite
		}
		siteID = ids[0]
	}
	sc, err := a.rt.tenants.Site(ctx, o.UserID, siteID, minRole)
	if errors.Is(err, httpx.ErrForbidden) {
		return tenant.Scope{}, fmt.Errorf("this needs the %s role in the workspace", minRole)
	}
	if err != nil || sc.OrgID != o.OrgID {
		return tenant.Scope{}, errors.New("no such site in this workspace (see list_sites)")
	}
	return sc, nil
}

// handler runs a dashboard handler for the call's site and returns its JSON.
func (c *toolCall) handler(method string, h scopedHandler, path map[string]string, q url.Values, body any) (any, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(c.ctx, method, "/mcp-tool?"+q.Encode(), rd)
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.SetPathValue("siteID", c.sc.SiteID.String())
	for k, v := range path {
		req.SetPathValue(k, v)
	}
	rec := httptest.NewRecorder()
	if err := h(rec, req, nil, c.sc); err != nil {
		return nil, toolError(err)
	}
	if rec.Code == http.StatusNoContent {
		return map[string]any{"ok": true}, nil
	}
	var out any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		return nil, err
	}
	if rec.Code >= 400 {
		return nil, errors.New(rec.Body.String())
	}
	return out, nil
}

// toolError turns an API error into a message for the model.
func toolError(err error) error {
	var he *httpx.Error
	if errors.As(err, &he) {
		msg := he.Message
		for k, v := range he.Fields {
			msg += " " + k + ": " + v
		}
		if he.Status == http.StatusNotFound && msg == "" {
			msg = "not found"
		}
		return errors.New(strings.TrimSpace(msg))
	}
	return err
}

func (c *toolCall) str(name string) string {
	s, _ := c.args[name].(string)
	return strings.TrimSpace(s)
}

// query maps the common arguments to the dashboard's query parameters.
func (c *toolCall) query(extra ...string) (url.Values, error) {
	v := url.Values{}
	for _, k := range append([]string{"period", "from", "to", "interval", "compare", "compare_from", "compare_to"}, extra...) {
		switch x := c.args[k].(type) {
		case string:
			if x != "" {
				v.Set(k, x)
			}
		case float64:
			v.Set(k, fmt.Sprint(int(x)))
		case bool:
			v.Set(k, fmt.Sprint(x))
		}
	}
	if raw, ok := c.args["filters"]; ok {
		fs, err := analytics.ParseFilterArgs(raw)
		if err != nil {
			return nil, err
		}
		fs.Encode(v)
	}
	return v, nil
}

// get runs a read handler with the common arguments plus extra ones.
func (c *toolCall) get(h scopedHandler, path map[string]string, extra ...string) (any, error) {
	q, err := c.query(extra...)
	if err != nil {
		return nil, err
	}
	return c.handler("GET", h, path, q, nil)
}

// --- Schemas ---

func filterSchema() map[string]any {
	ops := make([]string, len(analytics.Ops))
	for i, o := range analytics.Ops {
		ops[i] = string(o)
	}
	return map[string]any{
		"type": "array", "maxItems": analytics.MaxFilters,
		"description": "Only count visits matching all of these. Each filter: {dim, op, values}; values match any of them " +
			"(for is_not/not_contains: none of them). hour_of_day is 0-23 and weekday 1 (Mon) to 7 (Sun), in the site's timezone; " +
			"entry_page, exit_page, event (a custom event name) and goal (a goal ID from list_goals) select whole visits.",
		"items": map[string]any{"type": "object", "additionalProperties": false, "required": []string{"dim", "values"},
			"properties": map[string]any{
				"dim":    map[string]any{"type": "string", "enum": analytics.FilterDims()},
				"op":     map[string]any{"type": "string", "enum": ops, "default": "is"},
				"values": map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "minItems": 1, "maxItems": 20},
			}},
	}
}

func periodProps(compare bool) map[string]any {
	p := map[string]any{
		"period": map[string]any{"type": "string", "enum": []string{"today", "yesterday", "7d", "30d", "90d", "12m", "custom"},
			"description": "Time range in the site's timezone. Default 30d. Use custom with from and to."},
		"from":    map[string]any{"type": "string", "description": "First day (YYYY-MM-DD) when period is custom."},
		"to":      map[string]any{"type": "string", "description": "Last day (YYYY-MM-DD, inclusive) when period is custom."},
		"filters": filterSchema(),
	}
	if compare {
		p["compare"] = map[string]any{"type": "string", "enum": []string{"previous", "year", "custom"},
			"description": "Compare with the previous period of the same length, the same dates a year earlier, or a custom period. " +
				"Periods older than the site's raw data keep only unfiltered totals (or one \"is\" filter); compare.available tells."}
		p["compare_from"] = map[string]any{"type": "string", "description": "First day of the custom comparison period."}
		p["compare_to"] = map[string]any{"type": "string", "description": "Last day of the custom comparison period (inclusive)."}
	}
	return p
}

func with(base map[string]any, extra map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range base {
		out[k] = v
	}
	for k, v := range extra {
		out[k] = v
	}
	return out
}

var limitProp = map[string]any{"type": "integer", "minimum": 1, "maximum": 100, "description": "Rows to return (default 10)."}

func enumProp(desc string, values ...string) map[string]any {
	return map[string]any{"type": "string", "enum": values, "description": desc}
}

func strProp(desc string) map[string]any {
	return map[string]any{"type": "string", "description": desc}
}

func (c *toolCall) id(name string) (string, error) {
	s := c.str(name)
	if _, err := uuid.Parse(s); err != nil {
		return "", fmt.Errorf("%s must be an ID", name)
	}
	return s, nil
}

// --- Tools ---

func (a *API) mcpTools() []mcpToolDef {
	analyst := func(name string) func(c *toolCall) (any, error) {
		return func(c *toolCall) (any, error) {
			if a.aiTools == nil {
				return nil, errors.New("not available on this server")
			}
			tz, err := time.LoadLocation(c.site.Timezone)
			if err != nil {
				tz = time.UTC
			}
			args := map[string]any{}
			for k, v := range c.args {
				if k != "site_id" {
					args[k] = v
				}
			}
			if _, ok := args["period"]; !ok && name != "detect_anomalies" {
				args["period"] = "30d"
			}
			raw, _ := json.Marshal(args)
			return a.aiTools.Run(c.ctx, aiSiteContext(c.sc, c.site, tz), name, raw)
		}
	}
	gated := func(f billing.Feature, h scopedHandler) scopedHandler { return a.gate(f, h) }
	revenue := func(h scopedHandler) scopedHandler { return a.requireRevenue(gated(billing.Revenue, h)) }
	dims := analytics.BreakdownDims()
	botProps := periodProps(false)
	delete(botProps, "filters")
	botProps["category"] = enumProp("Crawler category.", analytics.BotCategories...)
	botProps["verification"] = enumProp("IP-verified, or unverified user-agent claims and heuristics (ua_only).", "verified", "ua_only")
	botProps["page"] = strProp("Exact page path, without query parameters.")

	return []mcpToolDef{
		// Sites
		{Name: "list_sites", Title: "Sites", NoSite: true,
			Description: "The sites this connection can read: ID, name, domains, timezone and currency.",
			Props:       map[string]any{},
			Run:         func(c *toolCall) (any, error) { return a.toolSites(c) }},
		{Name: "get_site", Title: "Site",
			Description: "One site's settings: name, domains, timezone, currency, minimum group size, raw data retention and whether revenue is connected.",
			Props:       map[string]any{},
			Run: func(c *toolCall) (any, error) {
				revenue, err := a.revenueConnected(c.ctx, c.sc.SiteID)
				if err != nil {
					return nil, err
				}
				s := c.site
				return map[string]any{"id": s.ID, "name": s.Name, "domains": s.Domains, "timezone": s.Timezone, "currency": s.Currency,
					"min_group_size": s.KThreshold, "raw_retention_days": s.RawRetentionDays, "identity_mode": s.IdentityMode,
					"revenue_connected": revenue}, nil
			}},

		// Traffic
		{Name: "get_overview", Title: "Overview",
			Description: "Headline numbers for a period and a comparison period (by default the one before): visitors, visits, pageviews, bounce rate, average visit duration (seconds), views per visit.",
			Props:       periodProps(true),
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsOverview, nil) }},
		{Name: "get_timeseries", Title: "Visitors over time",
			Description: "Visitors and pageviews per hour, day, week or month across a period, optionally with the comparison period's points (aligned by position).",
			Props: with(periodProps(true), map[string]any{
				"interval": enumProp("Bucket size. Default: hour for today/yesterday, else day. Hourly needs a range of 31 days at most.", analytics.Intervals...)}),
			Run: func(c *toolCall) (any, error) { return c.get(a.statsTimeseries, nil) }},
		{Name: "get_breakdown", Title: "Breakdown",
			Description: "Top values of one dimension by visitors: sources, campaigns, referrers, pages, entry and exit pages, countries, regions, devices, browsers, hour of day, weekday… With compare, each row has the comparison period's numbers. Small groups are folded into \"other\".",
			Props:       with(periodProps(true), map[string]any{"dimension": enumProp("What to group by.", dims...), "limit": limitProp}),
			Required:    []string{"dimension"},
			Run: func(c *toolCall) (any, error) {
				dim := c.str("dimension")
				if !analytics.IsBreakdownDim(dim) {
					return nil, fmt.Errorf("dimension must be one of: %s", strings.Join(dims, ", "))
				}
				return c.get(a.statsBreakdown, map[string]string{"dim": dim}, "limit")
			}},
		{Name: "get_pages", Title: "Pages",
			Description: "Top pages: visitors, pageviews, entries, exits and average scroll depth.",
			Props:       with(periodProps(false), map[string]any{"limit": limitProp}),
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsPages, nil, "limit") }},
		{Name: "get_hourly_heatmap", Title: "Visitors by hour and weekday",
			Description: "Visitors and pageviews for each hour (0-23) of each weekday (1 = Monday) in the site's timezone, to see when people visit.",
			Props:       periodProps(false),
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsHourly, nil) }},
		{Name: "get_realtime", Title: "Realtime",
			Description: "Visitors on the site in the last 5 minutes, with their current pages, sources and locations.",
			Props:       map[string]any{},
			Run:         func(c *toolCall) (any, error) { return c.handler("GET", a.statsRealtime, nil, url.Values{}, nil) }},
		{Name: "get_journeys", Title: "Journeys",
			Description: "The paths visits take after (or before) a starting point: a page, a custom event or a purchase.",
			Props: with(periodProps(false), map[string]any{
				"direction":   enumProp("Paths after the anchor (default) or leading to it.", "after", "before"),
				"depth":       map[string]any{"type": "integer", "minimum": 1, "maximum": 5},
				"anchor_kind": enumProp("What the paths start from (default: the visit's entry).", "page", "event", "purchase"),
				"anchor":      strProp("The page path or event name for anchor_kind."),
				"goal":        strProp("Goal ID: split paths by whether the visit converted."),
				"outcome":     enumProp("With goal: which visits to show.", "all", "converted", "not_converted"),
			}),
			Run: func(c *toolCall) (any, error) {
				return c.get(gated(billing.Funnels, a.statsJourneys), nil, "direction", "depth", "anchor_kind", "anchor", "goal", "outcome")
			}},
		{Name: "get_geo_flows", Title: "Geography",
			Description: "Visitors by country and region, with how traffic moves between locations.",
			Props:       periodProps(false),
			Run:         func(c *toolCall) (any, error) { return c.get(gated(billing.Geo, a.statsGeoFlows), nil) }},
		{Name: "get_visitors", Title: "Visitors",
			Description: "Individual visitors of the period, one row each. Only available when the site owner has turned small-group hiding off; otherwise reports enabled: false.",
			Props:       periodProps(false),
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsPeople, nil) }},

		// Goals, funnels, segments
		{Name: "list_goals", Title: "Goal definitions",
			Description: "The site's goals (what counts as a conversion: a page, a custom event, a purchase or a scroll depth), with their IDs.",
			Props:       map[string]any{},
			Run:         func(c *toolCall) (any, error) { return c.handler("GET", a.listGoals, nil, url.Values{}, nil) }},
		{Name: "get_goals", Title: "Goal conversions",
			Description: "Every goal with the visitors who reached it, completions and conversion rate.",
			Props:       periodProps(false),
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsGoals, nil) }},
		{Name: "get_goal_series", Title: "Goal conversions over time",
			Description: "Each goal's converting visitors per day across the period.",
			Props:       periodProps(false),
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsGoalSeries, nil) }},
		{Name: "list_funnels", Title: "Funnel definitions",
			Description: "The site's funnels and their steps, with IDs.",
			Props:       map[string]any{},
			Run:         func(c *toolCall) (any, error) { return c.handler("GET", a.listFunnels, nil, url.Values{}, nil) }},
		{Name: "get_funnel", Title: "Funnel",
			Description: "Visitors reaching each step of a funnel, in order within its window, with step-to-step conversion.",
			Props:       with(periodProps(false), map[string]any{"funnel_id": strProp("Funnel ID from list_funnels.")}),
			Required:    []string{"funnel_id"},
			Run: func(c *toolCall) (any, error) {
				id, err := c.id("funnel_id")
				if err != nil {
					return nil, err
				}
				return c.get(gated(billing.Funnels, a.statsFunnel), map[string]string{"funnelID": id})
			}},
		{Name: "list_segments", Title: "Segments",
			Description: "Saved segments: named sets of filters. Pass a segment's filters to any tool.",
			Props:       map[string]any{},
			Run:         func(c *toolCall) (any, error) { return c.handler("GET", a.listSegments, nil, url.Values{}, nil) }},

		// Revenue
		{Name: "get_revenue", Title: "Revenue",
			Description: "Revenue for a period and an optional selected comparison period (from Stripe or RevenueCat): revenue, refunds, payments, customers, conversion rate, revenue per visitor, subscribers and MRR. Defaults to the previous period. Amounts are in minor units (cents) of the currency.",
			Props:       periodProps(true),
			Run:         func(c *toolCall) (any, error) { return c.get(revenue(a.statsRevenue), nil) }},
		{Name: "get_revenue_timeseries", Title: "Revenue over time",
			Description: "Revenue and payments per day across the period. Amounts in minor units.",
			Props:       periodProps(false),
			Run:         func(c *toolCall) (any, error) { return c.get(revenue(a.statsRevenueTimeseries), nil) }},
		{Name: "get_revenue_breakdown", Title: "Revenue by source",
			Description: "Revenue credited to the traffic that first brought each customer, by source, campaign, landing page, country… (or by product). Amounts in minor units.",
			Props: with(periodProps(false), map[string]any{
				"dimension": enumProp("What to group by.", "source", "medium", "campaign", "referrer", "landing_page", "country", "region", "device", "product"),
				"limit":     limitProp,
			}),
			Required: []string{"dimension"},
			Run: func(c *toolCall) (any, error) {
				dim := c.str("dimension")
				if _, ok := analytics.AttributionDims[dim]; !ok && dim != "product" {
					return nil, errors.New("dimension must be one of: source, medium, campaign, referrer, landing_page, country, region, device, product")
				}
				return c.get(revenue(a.statsRevenueBreakdown), map[string]string{"dim": dim}, "limit")
			}},
		{Name: "get_conversion", Title: "Conversion by dimension",
			Description: "For each value of a dimension: visitors, customers, revenue, conversion rate and revenue per visitor (money in major units).",
			Props: map[string]any{"period": enumProp("Time range.", "today", "yesterday", "7d", "30d", "90d", "12m"),
				"dimension": enumProp("Grouping.", "source", "medium", "campaign", "landing_page", "country", "device")},
			Required: []string{"dimension"},
			Run:      analyst("get_conversion")},
		{Name: "compare_periods", Title: "What changed",
			Description: "For each value of a dimension, a metric in the period and the previous period with the absolute and relative change, largest changes first.",
			Props: map[string]any{"period": enumProp("Time range.", "today", "yesterday", "7d", "30d", "90d", "12m"),
				"metric":    enumProp("Metric.", "visitors", "revenue", "customers", "conversion_rate", "revenue_per_visitor"),
				"dimension": enumProp("Grouping.", "source", "device", "country", "landing_page")},
			Required: []string{"metric", "dimension"},
			Run:      analyst("compare_periods")},

		// Performance and behaviour
		{Name: "get_bot_traffic", Title: "Bots and AI crawlers",
			Description: "Separate crawler request counts, AI activity, IP verification, requested pages and daily trends. Excluded from human visitor and revenue metrics. Counts are requests, not unique visitors.",
			Props:       botProps,
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsBots, nil, "category", "verification", "page") }},
		{Name: "get_web_vitals", Title: "Core Web Vitals",
			Description: "Core Web Vitals (LCP, INP, CLS, FCP, TTFB) at p75 with good / needs improvement / poor shares. Timings in milliseconds.",
			Props:       periodProps(false),
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsVitals, nil) }},
		{Name: "get_web_vitals_breakdown", Title: "Core Web Vitals by page or device",
			Description: "Core Web Vitals p75 for each page, device or country.",
			Props:       with(periodProps(false), map[string]any{"dimension": enumProp("Grouping.", "page", "device", "country"), "limit": limitProp}),
			Required:    []string{"dimension"},
			Run: func(c *toolCall) (any, error) {
				return c.get(a.statsVitalsBreakdown, map[string]string{"dim": c.str("dimension")}, "limit")
			}},
		{Name: "get_heatmap_pages", Title: "Heatmap pages",
			Description: "Pages with the most recorded clicks (heatmaps must be on in the site's settings).",
			Props:       with(periodProps(false), map[string]any{"device": enumProp("Device.", "desktop", "mobile", "tablet"), "limit": limitProp}),
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsHeatmapPages, nil, "device", "limit") }},
		{Name: "get_click_heatmap", Title: "Click heatmap",
			Description: "Where visitors click on one page (grid cells with click counts) and how far they scroll.",
			Props: with(periodProps(false), map[string]any{"page": strProp("Page path, e.g. /pricing."),
				"device": enumProp("Device.", "desktop", "mobile", "tablet")}),
			Required: []string{"page"},
			Run:      func(c *toolCall) (any, error) { return c.get(a.statsHeatmap, nil, "page", "device") }},
		{Name: "get_search_queries", Title: "Google search",
			Description: "Google Search Console queries or pages for the period: clicks, impressions, CTR and position (needs Search Console connected).",
			Props:       with(periodProps(false), map[string]any{"dim": enumProp("Queries (default) or pages.", "query", "page"), "limit": limitProp}),
			Run:         func(c *toolCall) (any, error) { return c.get(a.statsSearch, nil, "dim", "limit") }},

		// Insights
		{Name: "list_insights", Title: "Insights",
			Description: "Automatic insights: significant changes in traffic, conversion and revenue and what drove them.",
			Props:       map[string]any{"limit": limitProp},
			Run: func(c *toolCall) (any, error) {
				return c.get(gated(billing.Insights, a.listInsights), nil, "limit")
			}},
		{Name: "detect_anomalies", Title: "Detect anomalies",
			Description: "Run the insight checks now over the last complete week and day: significant revenue and conversion changes and their drivers, unusually valuable sources, pages that don't convert, slow-page effects and anomalies.",
			Props:       map[string]any{},
			Run: func(c *toolCall) (any, error) {
				if err := a.billing.Require(c.ctx, c.sc.OrgID, billing.Insights); err != nil {
					return nil, toolError(err)
				}
				return analyst("detect_anomalies")(c)
			}},
		{Name: "get_milestones", Title: "Milestones",
			Description: "The site's setup milestones and achievements.",
			Props:       map[string]any{},
			Run:         func(c *toolCall) (any, error) { return c.handler("GET", a.siteMilestones, nil, url.Values{}, nil) }},

		// Write tools
		{Name: "create_goal", Title: "Create goal", Write: true, MinRole: tenant.Admin,
			Description: "Create a goal. kind: page (match a path like /thanks, or /blog/* for a section), event (a custom event name), purchase, or scroll (depth 1-100 on a page, or any page).",
			Props: map[string]any{"name": strProp("Goal name, up to 60 characters."),
				"kind":  enumProp("What counts.", "page", "event", "purchase", "scroll"),
				"match": strProp("Page path or event name (not needed for purchase)."),
				"depth": map[string]any{"type": "integer", "minimum": 1, "maximum": 100, "description": "Scroll depth in percent (scroll goals)."}},
			Required: []string{"name", "kind"},
			Run: func(c *toolCall) (any, error) {
				body := map[string]any{"name": c.str("name"), "kind": c.str("kind"), "match": c.str("match")}
				if d, ok := c.args["depth"].(float64); ok {
					body["depth"] = int(d)
				}
				return c.handler("POST", a.createGoal, nil, url.Values{}, body)
			}},
		{Name: "delete_goal", Title: "Delete goal", Write: true, Destructive: true, MinRole: tenant.Admin,
			Description: "Delete a goal (its definition; the visits themselves are kept).",
			Props:       map[string]any{"goal_id": strProp("Goal ID from list_goals.")},
			Required:    []string{"goal_id"},
			Run: func(c *toolCall) (any, error) {
				id, err := c.id("goal_id")
				if err != nil {
					return nil, err
				}
				return c.handler("DELETE", a.deleteGoal, map[string]string{"goalID": id}, url.Values{}, nil)
			}},
		{Name: "create_funnel", Title: "Create funnel", Write: true, MinRole: tenant.Admin,
			Description: "Create a funnel of 2 to 8 ordered steps. Each step: {name, kind (page, event, purchase, scroll), match, depth}.",
			Props: map[string]any{"name": strProp("Funnel name."),
				"steps": map[string]any{"type": "array", "minItems": 2, "maxItems": 8, "items": map[string]any{"type": "object",
					"required": []string{"name", "kind"}, "properties": map[string]any{
						"name": map[string]any{"type": "string"}, "kind": enumProp("", "page", "event", "purchase", "scroll"),
						"match": map[string]any{"type": "string"}, "depth": map[string]any{"type": "integer"}}}},
				"window_seconds": map[string]any{"type": "integer", "minimum": 60, "description": "Time allowed from the first to the last step (default 1 day)."}},
			Required: []string{"name", "steps"},
			Run: func(c *toolCall) (any, error) {
				body := map[string]any{"name": c.str("name"), "steps": c.args["steps"]}
				if w, ok := c.args["window_seconds"].(float64); ok {
					body["window_seconds"] = int(w)
				}
				return c.handler("POST", gated(billing.Funnels, a.createFunnel), nil, url.Values{}, body)
			}},
		{Name: "delete_funnel", Title: "Delete funnel", Write: true, Destructive: true, MinRole: tenant.Admin,
			Description: "Delete a funnel definition.",
			Props:       map[string]any{"funnel_id": strProp("Funnel ID from list_funnels.")},
			Required:    []string{"funnel_id"},
			Run: func(c *toolCall) (any, error) {
				id, err := c.id("funnel_id")
				if err != nil {
					return nil, err
				}
				return c.handler("DELETE", a.deleteFunnel, map[string]string{"funnelID": id}, url.Values{}, nil)
			}},
		{Name: "create_segment", Title: "Save segment", Write: true, MinRole: tenant.Admin,
			Description: "Save a named set of filters as a segment, for the dashboard and later questions.",
			Props:       map[string]any{"name": strProp("Segment name."), "filters": filterSchema()},
			Required:    []string{"name", "filters"},
			Run: func(c *toolCall) (any, error) {
				fs, err := analytics.ParseFilterArgs(c.args["filters"])
				if err != nil {
					return nil, err
				}
				return c.handler("POST", a.createSegment, nil, url.Values{}, map[string]any{"name": c.str("name"), "filters": fs})
			}},
		{Name: "update_segment", Title: "Update segment", Write: true, MinRole: tenant.Admin,
			Description: "Rename a segment or replace its filters.",
			Props:       map[string]any{"segment_id": strProp("Segment ID from list_segments."), "name": strProp("New name."), "filters": filterSchema()},
			Required:    []string{"segment_id", "name", "filters"},
			Run: func(c *toolCall) (any, error) {
				id, err := c.id("segment_id")
				if err != nil {
					return nil, err
				}
				fs, err := analytics.ParseFilterArgs(c.args["filters"])
				if err != nil {
					return nil, err
				}
				return c.handler("PUT", a.updateSegment, map[string]string{"segmentID": id}, url.Values{}, map[string]any{"name": c.str("name"), "filters": fs})
			}},
		{Name: "delete_segment", Title: "Delete segment", Write: true, Destructive: true, MinRole: tenant.Admin,
			Description: "Delete a saved segment.",
			Props:       map[string]any{"segment_id": strProp("Segment ID from list_segments.")},
			Required:    []string{"segment_id"},
			Run: func(c *toolCall) (any, error) {
				id, err := c.id("segment_id")
				if err != nil {
					return nil, err
				}
				return c.handler("DELETE", a.deleteSegment, map[string]string{"segmentID": id}, url.Values{}, nil)
			}},
		{Name: "refresh_insights", Title: "Refresh insights", Write: true, MinRole: tenant.Admin,
			Description: "Recompute the site's automatic insights now.",
			Props:       map[string]any{},
			Run: func(c *toolCall) (any, error) {
				return c.handler("POST", gated(billing.Insights, a.refreshInsights), nil, url.Values{}, nil)
			}},
	}
}

// requireRevenue reports a clear error when no revenue source is connected.
func (a *API) requireRevenue(h scopedHandler) scopedHandler {
	return func(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
		ok, err := a.revenueConnected(r.Context(), sc.SiteID)
		if err != nil {
			return err
		}
		if !ok {
			return httpx.NewError(http.StatusConflict, "no_revenue", "No revenue source is connected to this site (Stripe or RevenueCat, in the site's settings).")
		}
		return h(w, r, sess, sc)
	}
}

// toolSites lists the sites a caller can read.
func (a *API) toolSites(c *toolCall) (any, error) {
	if c.caller.key != nil {
		s, err := a.sites.Get(c.ctx, *c.caller.key)
		if err != nil {
			return nil, err
		}
		return map[string]any{"sites": []any{siteSummary(s)}}, nil
	}
	o := c.caller.oauth
	sc, err := a.rt.tenants.Org(c.ctx, o.UserID, o.OrgID, tenant.Viewer)
	if err != nil {
		return nil, errors.New("you no longer have access to this workspace")
	}
	list, err := a.sites.List(c.ctx, sc)
	if err != nil {
		return nil, err
	}
	out := make([]any, 0, len(list))
	for _, s := range list {
		out = append(out, siteSummary(s))
	}
	return map[string]any{"sites": out, "role": sc.Role}, nil
}

func aiSiteContext(sc tenant.Scope, s sites.Site, tz *time.Location) ai.SiteContext {
	return ai.SiteContext{Scope: sc, Name: s.Name, Timezone: tz, Currency: s.Currency, K: s.KThreshold}
}

func siteSummary(s sites.Site) map[string]any {
	return map[string]any{"id": s.ID, "name": s.Name, "domains": s.Domains, "timezone": s.Timezone, "currency": s.Currency}
}

// revenueConnected reports whether the site has a revenue source (Stripe or RevenueCat).
func (a *API) revenueConnected(ctx context.Context, siteID uuid.UUID) (bool, error) {
	var ok bool
	err := a.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM stripe_connections WHERE site_id = $1)
		OR EXISTS (SELECT 1 FROM revenuecat_connections WHERE site_id = $1)`, siteID).Scan(&ok)
	return ok, err
}

// --- Prompts ---

var mcpPrompts = []struct {
	name, title, desc, text string
}{
	{"weekly_report", "Weekly report", "Summarize the last 7 days against the week before.",
		"Write a short weekly report for {site}: use get_overview and get_breakdown (source, page, country) for period 7d with compare previous, " +
			"get_goals, and get_revenue if revenue is connected. Lead with the 3 biggest changes and what drove them. Say when numbers are hidden."},
	{"explain_change", "Explain a change", "Find out why a metric went up or down.",
		"Explain why {metric} changed for {site} in the last {period}: compare with the previous period using get_overview and get_breakdown with compare " +
			"for source, landing_page, country and device, then compare_periods. Rank the drivers by their contribution and give the evidence."},
	{"revenue_channels", "Best channels", "Which channels bring paying customers.",
		"Which channels bring the most revenue and best customers for {site} over {period}? Use get_revenue_breakdown by source and campaign, " +
			"and get_conversion by source and landing_page. Recommend where to invest more and what to fix."},
}

func mcpPromptList() []map[string]any {
	out := []map[string]any{}
	for _, p := range mcpPrompts {
		args := []map[string]any{{"name": "site", "description": "Site name or ID", "required": false},
			{"name": "period", "description": "e.g. 7d, 30d", "required": false}}
		if p.name == "explain_change" {
			args = append(args, map[string]any{"name": "metric", "description": "e.g. visitors, revenue", "required": true})
		}
		out = append(out, map[string]any{"name": p.name, "title": p.title, "description": p.desc, "arguments": args})
	}
	return out
}

func mcpPrompt(name string, args map[string]string) (map[string]any, bool) {
	for _, p := range mcpPrompts {
		if p.name != name {
			continue
		}
		def := map[string]string{"site": "the site", "period": "30 days", "metric": "traffic"}
		text := p.text
		for k, d := range def {
			v := strings.TrimSpace(args[k])
			if v == "" || len(v) > 100 {
				v = d
			}
			text = strings.ReplaceAll(text, "{"+k+"}", v)
		}
		return map[string]any{"description": p.desc, "messages": []any{
			map[string]any{"role": "user", "content": map[string]any{"type": "text", "text": text}},
		}}, true
	}
	return nil, false
}
