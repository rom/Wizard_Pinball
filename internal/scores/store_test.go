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

func TestHandler(t *testing.T) {
	s, _ := Open("")
	h := s.Handler()

	body, _ := json.Marshal(map[string]any{"name": "Ada", "score": 1234, "table": "thunder-forge", "difficulty": "insane"})
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/highscores", bytes.NewReader(body)))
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

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/highscores", bytes.NewReader([]byte(`{"score":"lots"}`))))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("want 400 for bad JSON, got %d", rec.Code)
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/api/highscores", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("want 405, got %d", rec.Code)
	}
}
