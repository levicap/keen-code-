// Package lifecycle enforces data retention, carries out deletion requests
// and builds data exports.
package lifecycle

// Every ClickHouse table that holds site data. A test checks this list
// against the migrations, so a new table can't be missed by deletion.
var siteTables = []chTable{
	{Name: "events", TimeColumn: "ts", Retention: raw},
	{Name: "web_vitals", TimeColumn: "ts", Retention: raw},
	{Name: "clicks", TimeColumn: "ts", Retention: raw},
	{Name: "stats_hourly", TimeColumn: "hour", Retention: aggregate},
	{Name: "bot_requests", TimeColumn: "ts", Retention: aggregate},
	{Name: "revenue_events", TimeColumn: "ts", Retention: aggregate},
	{Name: "customer_attribution", TimeColumn: "touched_at", Retention: aggregate},
	// Current subscription state (MRR). Kept while the subscription exists in Stripe.
	{Name: "subscriptions", TimeColumn: "", Retention: none},
}

type retentionClass int

const (
	none retentionClass = iota
	raw
	aggregate
)

type chTable struct {
	Name       string
	TimeColumn string
	Retention  retentionClass
}
