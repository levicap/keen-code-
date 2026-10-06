//go:build integration

package api_test

import (
	"net/http"
	"testing"
)

// A site whose domain doesn't serve a page can't be framed: replays fall
// back to the page outline. Other organizations can't ask about the site.
func TestReplayFrameCheck(t *testing.T) {
	e := newEnv(t)
	u := e.signup("rf@example.com")
	site := u.createSite("replay.invalid")
	path := "/api/v1/sites/" + site["id"].(string) + "/replay/frame"
	r := u.must(http.StatusOK, "GET", path, nil).Body
	if r["frameable"] != false || r["domain"] != "replay.invalid" {
		t.Fatalf("frame check = %v", r)
	}
	other := e.signup("other@example.com")
	other.must(http.StatusNotFound, "GET", path, nil)

	// The website's icon: none for a domain that serves nothing, and never
	// for another organization.
	icon := "/api/v1/sites/" + site["id"].(string) + "/favicon"
	u.must(http.StatusNotFound, "GET", icon, nil)
	other.must(http.StatusNotFound, "GET", icon, nil)
}
