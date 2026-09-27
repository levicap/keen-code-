package collector

import (
	"strings"
	"testing"
)

func TestScrubProps(t *testing.T) {
	got := scrubProps(map[string]any{
		"plan":     "pro",
		"seats":    float64(3),
		"trial":    true,
		"email":    "someone@example.com", // personal: dropped
		"note":     "call +33 6 12 34 56 78",
		"card":     "4242 4242 4242 4242",
		"bad key!": "x",
		"nested":   map[string]any{"a": 1},
		"empty":    "   ",
		"ctrl":     "a\nb",
		"long":     strings.Repeat("é", 200),
	})
	want := map[string]string{"plan": "pro", "seats": "3", "trial": "true", "long": strings.Repeat("é", 128)}
	if len(got) != len(want) {
		t.Fatalf("got %v", got)
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %q, want %q", k, got[k], v)
		}
	}
}

func TestScrubPropsLimit(t *testing.T) {
	in := map[string]any{}
	for i := range 30 {
		in["k"+strings.Repeat("x", i)] = "v"
	}
	if n := len(scrubProps(in)); n != maxProps {
		t.Fatalf("kept %d props, want %d", n, maxProps)
	}
}

func TestCleanPath(t *testing.T) {
	cases := map[string]string{
		"/pricing":                         "/pricing",
		"/pricing?plan=pro#faq":            "/pricing",
		"":                                 "/",
		"blog/post":                        "/blog/post",
		"/users/jane.doe@example.com/edit": "/users/:redacted/edit",
		"/orders/4242424242424242":         "/orders/:redacted",
		"/blog/2026/09/26/launch":          "/blog/2026/09/26/launch",
		"/a\x00b":                          "/",
	}
	for in, want := range cases {
		if got := cleanPath(in); got != want {
			t.Errorf("cleanPath(%q) = %q, want %q", in, got, want)
		}
	}
	if got := cleanPath("/" + strings.Repeat("ü", 400)); len(got) > maxPathLen || !strings.HasPrefix(got, "/ü") {
		t.Errorf("long path not truncated safely: %d bytes", len(got))
	}
}

func TestValidEventName(t *testing.T) {
	for name, want := range map[string]bool{
		"signup": true, "Checkout Started": true, "plan:upgrade": true, "inscription_réussie": true,
		"": false, "<script>": false, strings.Repeat("a", 65): false, "drop;table": false,
	} {
		if validEventName(name) != want {
			t.Errorf("validEventName(%q) != %v", name, want)
		}
	}
}
