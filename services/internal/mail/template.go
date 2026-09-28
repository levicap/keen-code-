package mail

import (
	"bytes"
	_ "embed"
	"html/template"
	"strings"
)

// Email is the content of a transactional email. Compose renders it into a
// branded HTML version and a plain-text version with the same wording, so
// every client can read it and nothing depends on images or scripts.
type Email struct {
	To      string
	Subject string
	// Preheader is the preview line shown next to the subject in inboxes.
	Preheader string
	Heading   string
	// Paragraphs before the button. Plain text; escaped in the HTML version.
	Intro []string
	// Button is the main action. Its URL is also printed in full, because
	// some clients hide buttons and people like to see where a link goes.
	ButtonLabel string
	ButtonURL   string
	// Note follows the button, e.g. when the link expires.
	Note string
	// Footer explains why the email was sent.
	Footer string
}

//go:embed layout.html
var layoutHTML string

var layout = template.Must(template.New("layout").Parse(layoutHTML))

// Compose renders e for the given dashboard origin (used for the logo and
// the footer link).
func Compose(appOrigin string, e Email) Message {
	var html bytes.Buffer
	data := struct {
		Email
		AppOrigin string
	}{e, strings.TrimRight(appOrigin, "/")}
	if err := layout.Execute(&html, data); err != nil {
		// The template is fixed and fields are plain strings; a failure here
		// is a programming error, so fall back to text only.
		html.Reset()
	}
	return Message{To: e.To, Subject: e.Subject, Text: plainText(e), HTML: html.String()}
}

func plainText(e Email) string {
	var b strings.Builder
	b.WriteString(e.Heading + "\n\n")
	for _, p := range e.Intro {
		b.WriteString(p + "\n\n")
	}
	if e.ButtonURL != "" {
		b.WriteString(e.ButtonLabel + ":\n" + e.ButtonURL + "\n\n")
	}
	if e.Note != "" {
		b.WriteString(e.Note + "\n\n")
	}
	b.WriteString("— Keen Analytics\n")
	if e.Footer != "" {
		b.WriteString("\n" + e.Footer + "\n")
	}
	return b.String()
}
