package scores

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

func TestAddSortsAndTruncates(t *testing.T) {
	s, err := Open("")
	if err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 15; i++ {
		if _, _, err := s.Add(Entry{Name: "p", Score: int64(i * 100), Table: "wizards-tower", Difficulty: "normal"}); err != nil {
			t.Fatal(err)
		}
	}
	list := s.List("wizards-tower", "normal")
	if len(list) != MaxEntries {
		t.Fatalf("want %d entries, got %d", MaxEntries, len(list))
	}
	if list[0].Score != 1500 || list[MaxEntries-1].Score != 600 {
		t.Fatalf("unexpected order: first %d last %d", list[0].Score, list[MaxEntries-1].Score)
	}
	rank, _, err := s.Add(Entry{Name: "low", Score: 10, Table: "wizards-tower", Difficulty: "normal"})
	if err != nil || rank != -1 {
		t.Fatalf("low score should not rank: rank=%d err=%v", rank, err)
	}
	rank, _, _ = s.Add(Entry{Name: "top", Score: 99999, Table: "wizards-tower", Difficulty: "normal"})
	if rank != 0 {
		t.Fatalf("want rank 0, got %d", rank)
	}
	if got := s.List("wizards-tower", "easy"); len(got) != 0 {
		t.Fatalf("difficulties must be separate lists, got %d", len(got))
	}
}

func TestValidation(t *testing.T) {
	s, _ := Open("")
	cases := []Entry{
		{Name: "x", Score: 100, Table: "../etc", Difficulty: "normal"},
		{Name: "x", Score: 100, Table: "wizards-tower", Difficulty: "godmode"},
		{Name: "x", Score: -5, Table: "wizards-tower", Difficulty: "normal"},
		{Name: "x", Score: MaxScore + 1, Table: "wizards-tower", Difficulty: "normal"},
	}
	for _, c := range cases {
		if _, _, err := s.Add(c); err == nil {
			t.Errorf("expected error for %+v", c)
		}
	}
}

func TestCleanName(t *testing.T) {
	cases := map[string]string{
		"  Ada  ":                    "Ada",
		"<script>alert(1)</script>":  "scriptalert1",
		"":                           "WIZARD",
		"ABCDEFGHIJKLMNOPQRSTUVWXYZ": "ABCDEFGHIJKL",
		"Zoë-the_Great!":             "Zoë-the_Grea",
	}
	for in, want := range cases {
		if got := CleanName(in); got != want {
			t.Errorf("CleanName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestPersistence(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sub", "scores.json")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	s.now = func() time.Time { return time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC) }
	if _, _, err := s.Add(Entry{Name: "Merlin", Score: 4242, Table: "crystal-cavern", Difficulty: "hard"}); err != nil {
		t.Fatal(err)
	}
	s2, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	got := s2.List("crystal-cavern", "hard")
	if len(got) != 1 || got[0].Name != "Merlin" || got[0].Score != 4242 {
		t.Fatalf("not persisted: %+v", got)
	}
}

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func post(t *testing.T, h http.Handler, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	b, _ := json.Marshal(body)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(b))
	req.RemoteAddr = "192.0.2.1:1234"
	h.ServeHTTP(rec, req)
	return rec
}

func newTestAPI(t *testing.T) (*API, *clock) {
	t.Helper()
	s, _ := Open("")
	api := NewAPI(s)
	c := &clock{t: time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)}
	api.Sessions.now = c.now
	return api, c
}

func startSession(t *testing.T, h http.Handler, table, diff string, players int) string {
	t.Helper()
	rec := post(t, h, "/api/sessions", map[string]any{"table": table, "difficulty": diff, "players": players})
	if rec.Code != http.StatusOK {
		t.Fatalf("session: %d %s", rec.Code, rec.Body)
	}
	var sr sessionResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &sr)
	return sr.Session
}

func TestHandler(t *testing.T) {
	api, c := newTestAPI(t)
	h := api.Handler()
	sess := startSession(t, h, "thunder-forge", "insane", 1)
	c.t = c.t.Add(90 * time.Second)

	rec := post(t, h, "/api/highscores", map[string]any{"name": "Ada", "score": 1234, "table": "thunder-forge", "difficulty": "insane", "session": sess, "player": 0})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST status %d: %s", rec.Code, rec.Body)
	}
	var add addResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &add); err != nil || add.Rank != 0 || len(add.Entries) != 1 {
		t.Fatalf("bad add response %s (%v)", rec.Body, err)
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/highscores?table=thunder-forge&difficulty=insane", nil))
	var list listResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil || len(list.Entries) != 1 || list.Entries[0].Name != "Ada" {
		t.Fatalf("bad list response %s (%v)", rec.Body, err)
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/highscores?table=nope!&difficulty=normal", nil))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("want 400 for bad table, got %d", rec.Code)
	}

	if rec = post(t, h, "/api/highscores", map[string]any{"score": "lots"}); rec.Code != http.StatusBadRequest {
		t.Fatalf("want 400 for bad JSON, got %d", rec.Code)
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/api/highscores", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("want 405, got %d", rec.Code)
	}
}

func TestHighScoreProtection(t *testing.T) {
	api, c := newTestAPI(t)
	h := api.Handler()
	submit := func(sess string, player int, score int64, table string) int {
		return post(t, h, "/api/highscores", map[string]any{"name": "X", "score": score, "table": table, "difficulty": "normal", "session": sess, "player": player}).Code
	}
	// no session at all
	if code := submit("", 0, 1000, "wizards-tower"); code != http.StatusForbidden {
		t.Fatalf("missing session: want 403, got %d", code)
	}
	if code := submit("made-up", 0, 1000, "wizards-tower"); code != http.StatusForbidden {
		t.Fatalf("unknown session: want 403, got %d", code)
	}
	sess := startSession(t, h, "wizards-tower", "normal", 2)
	// too soon after the game started
	c.t = c.t.Add(2 * time.Second)
	if code := submit(sess, 0, 1000, "wizards-tower"); code != http.StatusForbidden {
		t.Fatalf("instant game: want 403, got %d", code)
	}
	c.t = c.t.Add(60 * time.Second)
	// impossible score for one minute of play
	if code := submit(sess, 0, 50_000_000, "wizards-tower"); code != http.StatusForbidden {
		t.Fatalf("implausible score: want 403, got %d", code)
	}
	// wrong table for this session
	if code := submit(sess, 0, 1000, "crystal-cavern"); code != http.StatusForbidden {
		t.Fatalf("wrong table: want 403, got %d", code)
	}
	// player 3 does not exist in a 2-player game
	if code := submit(sess, 2, 1000, "wizards-tower"); code != http.StatusForbidden {
		t.Fatalf("bad player: want 403, got %d", code)
	}
	// both players may submit once
	if code := submit(sess, 0, 250_000, "wizards-tower"); code != http.StatusOK {
		t.Fatalf("player 1: want 200, got %d", code)
	}
	if code := submit(sess, 1, 180_000, "wizards-tower"); code != http.StatusOK {
		t.Fatalf("player 2: want 200, got %d", code)
	}
	// replaying the same session is refused
	if code := submit(sess, 0, 260_000, "wizards-tower"); code != http.StatusForbidden {
		t.Fatalf("replay: want 403, got %d", code)
	}
	// sessions expire
	old := startSession(t, h, "wizards-tower", "normal", 1)
	c.t = c.t.Add(SessionTTL + time.Minute)
	if code := submit(old, 0, 1000, "wizards-tower"); code != http.StatusForbidden {
		t.Fatalf("expired: want 403, got %d", code)
	}
}

func TestSubmissionRateLimit(t *testing.T) {
	api, _ := newTestAPI(t)
	h := api.Handler()
	limited := false
	for i := 0; i < 30; i++ {
		if post(t, h, "/api/highscores", map[string]any{"name": "X", "score": 1, "table": "wizards-tower", "difficulty": "normal", "session": "x"}).Code == http.StatusTooManyRequests {
			limited = true
			break
		}
	}
	if !limited {
		t.Fatal("expected 429 after many submissions from one address")
	}
}

func TestDailyAndCustomTableSessions(t *testing.T) {
	s := NewSessions()
	s.now = func() time.Time { return time.Date(2026, 11, 29, 23, 30, 0, 0, time.UTC) }
	for _, ok := range []string{"daily-2026-11-29", "daily-2026-11-28", "daily-2026-11-30", "wizards-tower"} {
		if _, err := s.Start(ok, "normal", 1); err != nil {
			t.Errorf("%s: unexpected error %v", ok, err)
		}
	}
	for _, bad := range []string{"daily-2026-11-26", "daily-2026-12-05", "daily-yesterday", "custom-abc123"} {
		if _, err := s.Start(bad, "normal", 1); err == nil {
			t.Errorf("%s: want an error", bad)
		}
	}
}
