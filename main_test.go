package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/rom/wizard_pinball/internal/rooms"
	"github.com/rom/wizard_pinball/internal/scores"
)

func TestParseFlags(t *testing.T) {
	c, err := parseFlags([]string{"-addr", "0.0.0.0", "-port", "9090", "-data", ""})
	if err != nil {
		t.Fatal(err)
	}
	if c.addr != "0.0.0.0" || c.port != 9090 || c.data != "" {
		t.Fatalf("unexpected config %+v", c)
	}
	t.Setenv("PINBALL_PORT", "7000")
	t.Setenv("PINBALL_ADDR", "::1")
	c, err = parseFlags(nil)
	if err != nil {
		t.Fatal(err)
	}
	if c.addr != "::1" || c.port != 7000 {
		t.Fatalf("env defaults not applied: %+v", c)
	}
	if _, err := parseFlags([]string{"-port", "70000"}); err == nil {
		t.Fatal("expected error for out-of-range port")
	}
}

func TestMuxServesStaticAndAPI(t *testing.T) {
	store, _ := scores.Open("")
	static := fstest.MapFS{
		"index.html":    {Data: []byte("<!doctype html><title>Wizard Pinball</title>")},
		"assets/app.js": {Data: []byte("console.log(1)")},
	}
	mux := newMux(scores.NewAPI(store), rooms.NewAPI(rooms.NewHub()), static)
	for _, tc := range []struct {
		path string
		code int
	}{{"/", 200}, {"/assets/app.js", 200}, {"/api/health", 200}, {"/api/highscores?table=wizards-tower&difficulty=normal", 200}, {"/api/rooms/ABCDE", 404}, {"/missing.txt", 404}} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.path, nil))
		if rec.Code != tc.code {
			t.Errorf("%s: want %d got %d", tc.path, tc.code, rec.Code)
		}
	}
}

func TestTrustProxyFlag(t *testing.T) {
	if c, _ := parseFlags(nil); c.trustProxy {
		t.Fatal("trust-proxy must default to off")
	}
	t.Setenv("PINBALL_TRUST_PROXY", "1")
	if c, _ := parseFlags(nil); !c.trustProxy {
		t.Fatal("PINBALL_TRUST_PROXY=1 not applied")
	}
	if c, _ := parseFlags([]string{"-trust-proxy=false"}); c.trustProxy {
		t.Fatal("flag should override env")
	}
	t.Setenv("PINBALL_TRUST_PROXY", "maybe")
	if _, err := parseFlags(nil); err == nil {
		t.Fatal("expected error for invalid PINBALL_TRUST_PROXY")
	}
}

func TestHealthcheck(t *testing.T) {
	if got := healthURL("0.0.0.0", 8080); got != "http://127.0.0.1:8080/api/health" {
		t.Errorf("healthURL = %s", got)
	}
	if got := healthURL("::", 8080); got != "http://[::1]:8080/api/health" {
		t.Errorf("healthURL = %s", got)
	}
	store, _ := scores.Open("")
	srv := httptest.NewServer(newMux(scores.NewAPI(store), rooms.NewAPI(rooms.NewHub()), fstest.MapFS{}))
	defer srv.Close()
	if err := healthcheck(srv.URL + "/api/health"); err != nil {
		t.Errorf("healthy server: %v", err)
	}
	if err := healthcheck(srv.URL + "/nope"); err == nil {
		t.Error("expected failure for non-200 response")
	}
}

func TestVersionFlag(t *testing.T) {
	c, err := parseFlags([]string{"-version"})
	if err != nil || !c.showVersion {
		t.Fatalf("want showVersion, got %+v, %v", c, err)
	}
}
