package httpx

import (
	"net"
	"net/http"
	"strings"
)

// ClientAddr returns the client's network address for in-memory use only
// (rate limiting, geo lookup). It must never be logged or stored.
//
// When trustProxy is set (the service runs behind Caddy), the right-most
// X-Forwarded-For entry is used: it is the address the proxy itself observed,
// which the client cannot spoof.
func ClientAddr(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			parts := strings.Split(xff, ",")
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
