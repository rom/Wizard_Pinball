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
