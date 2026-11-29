package scores

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"

	"github.com/rom/wizard_pinball/internal/ratelimit"
)

type submission struct {
	Name       string `json:"name"`
	Score      int64  `json:"score"`
	Table      string `json:"table"`
	Difficulty string `json:"difficulty"`
	// Session is the id from POST /api/sessions; Player is the 0-based player slot.
	Session string `json:"session"`
	Player  int    `json:"player"`
}

type listResponse struct {
	Table      string  `json:"table"`
	Difficulty string  `json:"difficulty"`
	Entries    []Entry `json:"entries"`
}

type addResponse struct {
	Rank    int     `json:"rank"`
	Entries []Entry `json:"entries"`
}

type sessionRequest struct {
	Table      string `json:"table"`
	Difficulty string `json:"difficulty"`
	Players    int    `json:"players"`
}

type sessionResponse struct {
	Session string `json:"session"`
}

// WriteJSON writes v as a JSON response.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// WriteErr writes a JSON error.
func WriteErr(w http.ResponseWriter, status int, msg string) {
	WriteJSON(w, status, map[string]string{"error": msg})
}

// DecodeJSON reads a small JSON body strictly.
func DecodeJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		WriteErr(w, http.StatusBadRequest, "invalid JSON body")
		return false
	}
	return true
}

// API serves the high-score endpoints.
type API struct {
	Store    *Store
	Sessions *Sessions
	// per client IP
	sessionLimit *ratelimit.Limiter
	submitLimit  *ratelimit.Limiter
}

// NewAPI creates the high-score API with sensible rate limits.
func NewAPI(store *Store) *API {
	return &API{
		Store:        store,
		Sessions:     NewSessions(),
		sessionLimit: ratelimit.New(30, 30),
		submitLimit:  ratelimit.New(10, 12),
	}
}

// Register adds the routes to mux.
func (a *API) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/highscores", a.list)
	mux.HandleFunc("POST /api/highscores", a.submit)
	mux.HandleFunc("POST /api/sessions", a.startSession)
}

// Handler returns a handler with only these routes (handy in tests).
func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	a.Register(mux)
	return mux
}

func (a *API) list(w http.ResponseWriter, r *http.Request) {
	table := r.URL.Query().Get("table")
	diff := r.URL.Query().Get("difficulty")
	if diff == "" {
		diff = "normal"
	}
	if err := Validate(table, diff); err != nil {
		WriteErr(w, http.StatusBadRequest, err.Error())
		return
	}
	entries := a.Store.List(table, diff)
	if entries == nil {
		entries = []Entry{}
	}
	WriteJSON(w, http.StatusOK, listResponse{Table: table, Difficulty: diff, Entries: entries})
}

func (a *API) startSession(w http.ResponseWriter, r *http.Request) {
	if !a.sessionLimit.Allow(ratelimit.ClientKey(r)) {
		WriteErr(w, http.StatusTooManyRequests, "too many games started, slow down")
		return
	}
	var req sessionRequest
	if !DecodeJSON(w, r, &req) {
		return
	}
	if req.Players == 0 {
		req.Players = 1
	}
	sess, err := a.Sessions.Start(req.Table, req.Difficulty, req.Players)
	if err != nil {
		WriteErr(w, http.StatusBadRequest, err.Error())
		return
	}
	WriteJSON(w, http.StatusOK, sessionResponse{Session: sess.ID})
}

func (a *API) submit(w http.ResponseWriter, r *http.Request) {
	if !a.submitLimit.Allow(ratelimit.ClientKey(r)) {
		WriteErr(w, http.StatusTooManyRequests, "too many scores submitted, slow down")
		return
	}
	var sub submission
	if !DecodeJSON(w, r, &sub) {
		return
	}
	entry := Entry{Name: sub.Name, Score: sub.Score, Table: sub.Table, Difficulty: sub.Difficulty}
	if err := Validate(entry.Table, entry.Difficulty); err != nil {
		WriteErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := a.Sessions.Use(sub.Session, sub.Player, entry); err != nil {
		WriteErr(w, http.StatusForbidden, err.Error())
		return
	}
	rank, entries, err := a.Store.Add(entry)
	if errors.Is(err, ErrInvalid) {
		WriteErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if err != nil {
		log.Printf("highscores: save failed: %v", err)
		WriteErr(w, http.StatusInternalServerError, "could not save score")
		return
	}
	WriteJSON(w, http.StatusOK, addResponse{Rank: rank, Entries: entries})
}
