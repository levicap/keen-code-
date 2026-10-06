package api

import (
	"net/url"
	"reflect"
	"testing"
)

func TestIconLinks(t *testing.T) {
	base, _ := url.Parse("https://www.example.com/blog/")
	page := `<html><head>
<link rel="stylesheet" href="/x.css">
<link rel="icon" type="image/png" href="/favicon-32.png">
<LINK REL='shortcut icon' HREF='https://cdn.example.com/f.ico'>
<link href=apple.png rel="apple-touch-icon">
<link rel="icon" href="http://insecure.example.com/i.png">
</head></html>`
	want := []string{"https://www.example.com/favicon-32.png", "https://cdn.example.com/f.ico", "https://www.example.com/blog/apple.png"}
	if got := iconLinks(page, base); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestImageType(t *testing.T) {
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
	ico := []byte{0, 0, 1, 0, 1, 0, 16, 16}
	for name, c := range map[string]struct {
		body []byte
		want string
	}{
		"png":  {png, "image/png"},
		"ico":  {ico, "image/x-icon"},
		"svg":  {[]byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`), ""},
		"html": {[]byte("<!doctype html><title>404</title>"), ""},
	} {
		if got := imageType(c.body); got != c.want {
			t.Errorf("%s: got %q, want %q", name, got, c.want)
		}
	}
}
