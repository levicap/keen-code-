package mail

import (
	"mime"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestComposeEscapesAndKeepsLinks(t *testing.T) {
	m := Compose("https://getkeen.cc/", Email{
		To:          "a@example.com",
		Subject:     "Join Café <b>Crème</b>",
		Heading:     "Join <script>alert(1)</script>",
		Intro:       []string{"Hello & welcome"},
		ButtonLabel: "Accept",
		ButtonURL:   "https://getkeen.cc/invite?token=abc%2Bdef",
		Note:        "Expires in 7 days.",
	})
	if strings.Contains(m.HTML, "<script>") || !strings.Contains(m.HTML, "&lt;script&gt;") {
		t.Fatal("heading not escaped in HTML")
	}
	if !strings.Contains(m.HTML, `href="https://getkeen.cc/invite?token=abc%2bdef"`) && !strings.Contains(m.HTML, `href="https://getkeen.cc/invite?token=abc%2Bdef"`) {
		t.Fatalf("button link missing: %s", m.HTML)
	}
	if !strings.Contains(m.HTML, `src="https://getkeen.cc/logo.png"`) {
		t.Fatal("logo should use the app origin without a double slash")
	}
	if !strings.Contains(m.Text, "Accept:\nhttps://getkeen.cc/invite?token=abc%2Bdef") || !strings.Contains(m.Text, "Expires in 7 days.") {
		t.Fatalf("text version: %q", m.Text)
	}
}

// With KEEN_EMAIL_PREVIEW=<dir>, writes a sample email as HTML for eyeballing.
func TestWritePreview(t *testing.T) {
	dir := os.Getenv("KEEN_EMAIL_PREVIEW")
	if dir == "" {
		t.Skip("set KEEN_EMAIL_PREVIEW to write a preview")
	}
	m := Compose("http://localhost:3000", Email{
		Subject:   "Confirm your email to finish creating your Keen Analytics account",
		Preheader: "One click to confirm your email and choose a password.",
		Heading:   "Welcome to Keen Analytics",
		Intro: []string{
			"Thanks for signing up. Confirm your email address and choose a password to finish creating your account.",
			"Then add your website and see where your revenue comes from — without tracking people.",
		},
		ButtonLabel: "Confirm email and choose a password",
		ButtonURL:   "http://localhost:3000/signup/complete?token=4f9c2a7e1b8d4c3e9a6f0b2d5e7c1a3f",
		Note:        "This link expires in 24 hours. If you didn't sign up, ignore this email and no account will be created.",
		Footer:      "You received this email because this address was used to sign up for Keen Analytics.",
	})
	if err := os.WriteFile(filepath.Join(dir, "signup.html"), []byte(m.HTML), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestEncodeMultipart(t *testing.T) {
	raw := string(encode("Keen Analytics <no-reply@getkeen.cc>", Message{
		To: "a@example.com", Subject: "Réinitialiser", Text: "Hello\nworld", HTML: "<p>" + strings.Repeat("x", 200) + "</p>",
	}, time.Unix(0, 0)))
	if !strings.Contains(raw, "multipart/alternative") || strings.Count(raw, "Content-Transfer-Encoding: quoted-printable") != 2 {
		t.Fatalf("not a two-part message:\n%s", raw)
	}
	subj := raw[strings.Index(raw, "Subject: ")+9:]
	subj = subj[:strings.Index(subj, "\r\n")]
	if dec, err := new(mime.WordDecoder).DecodeHeader(subj); err != nil || dec != "Réinitialiser" {
		t.Fatalf("subject %q decodes to %q (%v)", subj, dec, err)
	}
	for _, line := range strings.Split(raw, "\r\n") {
		if len(line) > 78 {
			t.Fatalf("line longer than 78 characters: %q", line)
		}
	}
	if plain := string(encode("x@y.z", Message{To: "a@b.c", Subject: "Hi", Text: "Hi"}, time.Unix(0, 0))); strings.Contains(plain, "multipart") {
		t.Fatal("text-only message should not be multipart")
	}
}
