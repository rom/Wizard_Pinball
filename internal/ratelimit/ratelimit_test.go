package ratelimit

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestLimiter(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	l := New(60, 3)
	l.now = func() time.Time { return now }
	for i := 0; i < 3; i++ {
		if !l.Allow("a") {
			t.Fatalf("burst event %d refused", i)
		}
	}
	if l.Allow("a") {
		t.Fatal("4th event should be refused")
	}
	if !l.Allow("b") {
		t.Fatal("other keys are independent")
	}
	now = now.Add(time.Second) // 60/min → one token per second
	if !l.Allow("a") {
		t.Fatal("token should refill")
	}
	if l.Allow("a") {
		t.Fatal("only one token refilled")
	}
}

func TestClientKey(t *testing.T) {
	req := func(remote string, hdr map[string][]string) *http.Request {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.RemoteAddr = remote
		for k, vs := range hdr {
			for _, v := range vs {
				r.Header.Add(k, v)
			}
		}
		return r
	}
	xff := func(v ...string) map[string][]string { return map[string][]string{"X-Forwarded-For": v} }
	cases := []struct {
		name  string
		trust bool
		r     *http.Request
		want  string
	}{
		{"peer", false, req("10.0.0.1:1234", nil), "10.0.0.1"},
		{"peer without port", false, req("10.0.0.1", nil), "10.0.0.1"},
		{"headers ignored when untrusted", false, req("10.0.0.1:1234", xff("1.2.3.4")), "10.0.0.1"},
		{"xff single", true, req("10.0.0.1:1234", xff("1.2.3.4")), "1.2.3.4"},
		{"xff rightmost wins", true, req("10.0.0.1:1234", xff("6.6.6.6, 1.2.3.4")), "1.2.3.4"},
		{"xff last header wins", true, req("10.0.0.1:1234", xff("6.6.6.6", "1.2.3.4")), "1.2.3.4"},
		{"xff ipv6", true, req("10.0.0.1:1234", xff("2001:db8::1")), "2001:db8::1"},
		{"xff with port", true, req("10.0.0.1:1234", xff("[2001:db8::1]:443")), "2001:db8::1"},
		{"bad xff falls back to x-real-ip", true, req("10.0.0.1:1234", map[string][]string{"X-Forwarded-For": {"nope"}, "X-Real-Ip": {"5.6.7.8"}}), "5.6.7.8"},
		{"x-real-ip", true, req("10.0.0.1:1234", map[string][]string{"X-Real-Ip": {" 5.6.7.8 "}}), "5.6.7.8"},
		{"no headers falls back to peer", true, req("10.0.0.1:1234", nil), "10.0.0.1"},
	}
	defer func(old bool) { TrustProxy = old }(TrustProxy)
	for _, c := range cases {
		TrustProxy = c.trust
		if got := ClientKey(c.r); got != c.want {
			t.Errorf("%s: ClientKey = %q, want %q", c.name, got, c.want)
		}
	}
}
