// Package ratelimit is a tiny per-key token bucket limiter (no dependencies).
package ratelimit

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

type bucket struct {
	tokens float64
	last   time.Time
}

// Limiter allows `burst` events at once and refills `perMinute` tokens a minute per key.
type Limiter struct {
	mu        sync.Mutex
	perMinute float64
	burst     float64
	buckets   map[string]*bucket
	now       func() time.Time
}

// New creates a limiter.
func New(perMinute, burst int) *Limiter {
	return &Limiter{perMinute: float64(perMinute), burst: float64(burst), buckets: map[string]*bucket{}, now: time.Now}
}

// Allow reports whether one more event for key is allowed right now.
func (l *Limiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	b, ok := l.buckets[key]
	if !ok {
		b = &bucket{tokens: l.burst, last: now}
		l.buckets[key] = b
	}
	b.tokens += now.Sub(b.last).Minutes() * l.perMinute
	if b.tokens > l.burst {
		b.tokens = l.burst
	}
	b.last = now
	if len(l.buckets) > 50_000 {
		l.gcLocked(now)
	}
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// gcLocked drops buckets that are full again (idle keys).
func (l *Limiter) gcLocked(now time.Time) {
	for k, b := range l.buckets {
		if b.tokens+now.Sub(b.last).Minutes()*l.perMinute >= l.burst {
			delete(l.buckets, k)
		}
	}
}

// TrustProxy makes ClientKey use the client address reported by a reverse
// proxy (X-Forwarded-For / X-Real-IP) instead of the TCP peer address. Enable
// it only when the server is reachable exclusively through a proxy that sets
// these headers; otherwise clients could choose their own rate-limit key.
// Set it once at startup, before serving requests.
var TrustProxy bool

// ClientKey identifies the caller by IP address: the TCP peer, or, with
// TrustProxy, the address the reverse proxy saw.
func ClientKey(r *http.Request) string {
	if TrustProxy {
		if ip := forwardedIP(r); ip != "" {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// forwardedIP returns the client IP reported by the proxy. For
// X-Forwarded-For it takes the rightmost entry: that is the one appended by
// the proxy in front of us, while entries further left are client-supplied.
func forwardedIP(r *http.Request) string {
	if xff := r.Header.Values("X-Forwarded-For"); len(xff) > 0 {
		parts := strings.Split(xff[len(xff)-1], ",")
		if ip := parseIP(parts[len(parts)-1]); ip != "" {
			return ip
		}
	}
	return parseIP(r.Header.Get("X-Real-IP"))
}

// parseIP validates and normalises an address, tolerating an optional port.
func parseIP(s string) string {
	s = strings.TrimSpace(s)
	if host, _, err := net.SplitHostPort(s); err == nil {
		s = host
	}
	ip := net.ParseIP(strings.Trim(s, "[]"))
	if ip == nil {
		return ""
	}
	return ip.String()
}
