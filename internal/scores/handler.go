package scores

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
)

type submission struct {
	Name       string `json:"name"`
	Score      int64  `json:"score"`
	Table      string `json:"table"`
	Difficulty string `json:"difficulty"`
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

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// Handler serves GET and POST /api/highscores.
func (s *Store) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			table := r.URL.Query().Get("table")
			diff := r.URL.Query().Get("difficulty")
			if diff == "" {
				diff = "normal"
			}
			if err := Validate(table, diff); err != nil {
				writeErr(w, http.StatusBadRequest, err.Error())
				return
			}
			entries := s.List(table, diff)
			if entries == nil {
				entries = []Entry{}
			}
			writeJSON(w, http.StatusOK, listResponse{Table: table, Difficulty: diff, Entries: entries})
		case http.MethodPost:
			r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
			var sub submission
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			if err := dec.Decode(&sub); err != nil {
				writeErr(w, http.StatusBadRequest, "invalid JSON body")
				return
			}
			rank, entries, err := s.Add(Entry{Name: sub.Name, Score: sub.Score, Table: sub.Table, Difficulty: sub.Difficulty})
			if errors.Is(err, ErrInvalid) {
				writeErr(w, http.StatusBadRequest, err.Error())
				return
			}
			if err != nil {
				log.Printf("highscores: save failed: %v", err)
				writeErr(w, http.StatusInternalServerError, "could not save score")
				return
			}
			writeJSON(w, http.StatusOK, addResponse{Rank: rank, Entries: entries})
		default:
			w.Header().Set("Allow", "GET, POST")
			writeErr(w, http.StatusMethodNotAllowed, "method not allowed")
		}
	})
}
