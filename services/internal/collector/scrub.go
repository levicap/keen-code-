package collector

import (
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxProps       = 10
	maxPropKeyLen  = 32
	maxPropValLen  = 128
	maxPathLen     = 512
	maxEventName   = 64
	redactedMarker = ":redacted"
)

var (
	eventNameRE = regexp.MustCompile(`^[\p{L}\p{N}_\-:. ]{1,64}$`)
	propKeyRE   = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_]{0,31}$`)
	emailRE     = regexp.MustCompile(`[^\s@/]+@[^\s@/]+\.[a-zA-Z]{2,}`)
	// 7+ digits, optionally separated: phone numbers, card numbers, national IDs.
	longDigitsRE = regexp.MustCompile(`(?:\d[\s\-.()]*){7,}`)
)

// looksPersonal flags values that are probably personal data. Such values are
// dropped (props) or redacted (paths) rather than stored.
func looksPersonal(s string) bool {
	return emailRE.MatchString(s) || longDigitsRE.MatchString(s)
}

// validEventName reports whether name is an acceptable custom event name.
func validEventName(name string) bool {
	return name != "" && len(name) <= maxEventName*4 && utf8.RuneCountInString(name) <= maxEventName && eventNameRE.MatchString(name)
}

// scrubProps keeps at most maxProps well-formed, non-personal properties.
// Values may be strings, numbers or booleans; everything else is dropped.
func scrubProps(in map[string]any) map[string]string {
	if len(in) == 0 {
		return nil
	}
	out := make(map[string]string, min(len(in), maxProps))
	for k, v := range in {
		if len(out) == maxProps {
			break
		}
		if !propKeyRE.MatchString(k) {
			continue
		}
		var s string
		switch x := v.(type) {
		case string:
			s = strings.TrimSpace(x)
		case float64:
			s = strconv.FormatFloat(x, 'f', -1, 64)
		case bool:
			s = strconv.FormatBool(x)
		default:
			continue
		}
		if s == "" || strings.IndexFunc(s, unicode.IsControl) >= 0 || looksPersonal(s) {
			continue
		}
		if utf8.RuneCountInString(s) > maxPropValLen {
			s = string([]rune(s)[:maxPropValLen])
		}
		out[k] = s
	}
	return out
}

// cleanPath normalizes a pathname: no query or fragment, bounded length, and
// path segments that look like personal data replaced by a marker.
func cleanPath(p string) string {
	if i := strings.IndexAny(p, "?#"); i >= 0 {
		p = p[:i]
	}
	if p == "" || p[0] != '/' {
		p = "/" + p
	}
	if strings.IndexFunc(p, unicode.IsControl) >= 0 {
		return "/"
	}
	segs := strings.Split(p, "/")
	for i, s := range segs {
		if s != "" && looksPersonal(s) {
			segs[i] = redactedMarker
		}
	}
	p = strings.Join(segs, "/")
	if len(p) > maxPathLen {
		p = p[:maxPathLen]
		for !utf8.ValidString(p) {
			p = p[:len(p)-1]
		}
	}
	return p
}
