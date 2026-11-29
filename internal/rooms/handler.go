package rooms

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/rom/wizard_pinball/internal/ratelimit"
	"github.com/rom/wizard_pinball/internal/scores"
)

// API serves /api/rooms.
type API struct {
	Hub         *Hub
	createLimit *ratelimit.Limiter
	joinLimit   *ratelimit.Limiter
}

// NewAPI creates the room API.
func NewAPI(h *Hub) *API {
	return &API{Hub: h, createLimit: ratelimit.New(10, 10), joinLimit: ratelimit.New(30, 30)}
}

// Register adds the routes to mux.
func (a *API) Register(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/rooms", a.create)
	mux.HandleFunc("POST /api/rooms/{code}/join", a.join)
	mux.HandleFunc("POST /api/rooms/{code}/start", a.start)
	mux.HandleFunc("POST /api/rooms/{code}/progress", a.progress)
	mux.HandleFunc("POST /api/rooms/{code}/leave", a.leave)
	mux.HandleFunc("GET /api/rooms/{code}", a.get)
	mux.HandleFunc("GET /api/rooms/{code}/events", a.events)
}

// Handler returns a handler with only these routes (tests).
func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	a.Register(mux)
	return mux
}

// RunGC removes idle rooms periodically until stop is closed.
func (a *API) RunGC(stop <-chan struct{}) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-stop:
			return
		case <-t.C:
			a.Hub.GC()
		}
	}
}

type joinedResponse struct {
	PlayerID string `json:"playerId"`
	Token    string `json:"token"`
	Room     any    `json:"room"`
}

func writeRoomErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrNotFound):
		scores.WriteErr(w, http.StatusNotFound, "no room with that code")
	case errors.Is(err, ErrFull):
		scores.WriteErr(w, http.StatusConflict, err.Error())
	case errors.Is(err, ErrStarted):
		scores.WriteErr(w, http.StatusConflict, "that match has already started")
	case errors.Is(err, ErrForbidden):
		scores.WriteErr(w, http.StatusForbidden, err.Error())
	default:
		scores.WriteErr(w, http.StatusBadRequest, err.Error())
	}
}

func (a *API) joined(w http.ResponseWriter, r *Room, p *Player) {
	snap, err := a.Hub.Snapshot(r.Code)
	if err != nil {
		writeRoomErr(w, err)
		return
	}
	scores.WriteJSON(w, http.StatusOK, joinedResponse{PlayerID: p.ID, Token: p.token, Room: rawJSON(snap)})
}

type rawJSON []byte

func (j rawJSON) MarshalJSON() ([]byte, error) { return j, nil }

func (a *API) create(w http.ResponseWriter, r *http.Request) {
	if !a.createLimit.Allow(ratelimit.ClientKey(r)) {
		scores.WriteErr(w, http.StatusTooManyRequests, "too many rooms created, slow down")
		return
	}
	var req struct {
		Name       string `json:"name"`
		Table      string `json:"table"`
		Difficulty string `json:"difficulty"`
		Balls      int    `json:"balls"`
	}
	if !scores.DecodeJSON(w, r, &req) {
		return
	}
	room, p, err := a.Hub.Create(req.Name, req.Table, req.Difficulty, req.Balls)
	if err != nil {
		writeRoomErr(w, err)
		return
	}
	a.joined(w, room, p)
}

func (a *API) join(w http.ResponseWriter, r *http.Request) {
	if !a.joinLimit.Allow(ratelimit.ClientKey(r)) {
		scores.WriteErr(w, http.StatusTooManyRequests, "too many attempts, slow down")
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if !scores.DecodeJSON(w, r, &req) {
		return
	}
	room, p, err := a.Hub.Join(r.PathValue("code"), req.Name)
	if err != nil {
		writeRoomErr(w, err)
		return
	}
	a.joined(w, room, p)
}

type tokenReq struct {
	Token string `json:"token"`
}

func (a *API) start(w http.ResponseWriter, r *http.Request) {
	var req tokenReq
	if !scores.DecodeJSON(w, r, &req) {
		return
	}
	if _, err := a.Hub.Start(r.PathValue("code"), req.Token); err != nil {
		writeRoomErr(w, err)
		return
	}
	a.get(w, r)
}

func (a *API) progress(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
		Score int64  `json:"score"`
		Ball  int    `json:"ball"`
		Done  bool   `json:"done"`
	}
	if !scores.DecodeJSON(w, r, &req) {
		return
	}
	if _, err := a.Hub.Progress(r.PathValue("code"), req.Token, req.Score, req.Ball, req.Done); err != nil {
		writeRoomErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) leave(w http.ResponseWriter, r *http.Request) {
	var req tokenReq
	if !scores.DecodeJSON(w, r, &req) {
		return
	}
	if err := a.Hub.Leave(r.PathValue("code"), req.Token); err != nil && !errors.Is(err, ErrNotFound) {
		writeRoomErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) get(w http.ResponseWriter, r *http.Request) {
	snap, err := a.Hub.Snapshot(r.PathValue("code"))
	if err != nil {
		writeRoomErr(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(snap)
}

// events streams the room as server-sent events ("event: room").
func (a *API) events(w http.ResponseWriter, r *http.Request) {
	ch, unsub, err := a.Hub.Subscribe(r.PathValue("code"), r.URL.Query().Get("token"))
	if err != nil {
		writeRoomErr(w, err)
		return
	}
	defer unsub()
	rc := http.NewResponseController(w)
	_ = rc.SetWriteDeadline(time.Time{}) // long-lived stream
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("Connection", "keep-alive")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	_, _ = fmt.Fprint(w, "retry: 2000\n\n")
	_ = rc.Flush()
	keepAlive := time.NewTicker(15 * time.Second)
	defer keepAlive.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case data, ok := <-ch:
			if !ok {
				_, _ = fmt.Fprint(w, "event: closed\ndata: {}\n\n")
				_ = rc.Flush()
				return
			}
			if _, err := fmt.Fprintf(w, "event: room\ndata: %s\n\n", data); err != nil {
				return
			}
			_ = rc.Flush()
		case <-keepAlive.C:
			if _, err := fmt.Fprint(w, ": keep-alive\n\n"); err != nil {
				return
			}
			_ = rc.Flush()
		}
	}
}
