package rooms

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func newHub() (*Hub, *clock) {
	h := NewHub()
	c := &clock{t: time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)}
	h.now = c.now
	return h, c
}

func TestMatchFlow(t *testing.T) {
	h, c := newHub()
	room, host, err := h.Create("Ada", "wizards-tower", "normal", 3)
	if err != nil {
		t.Fatal(err)
	}
	if len(room.Code) != CodeLength || strings.ContainsAny(room.Code, "IO01") {
		t.Fatalf("bad code %q", room.Code)
	}
	if _, err := h.Start(room.Code, host.token); err == nil {
		t.Fatal("a match needs two players")
	}
	_, guest, err := h.Join(strings.ToLower(room.Code), "ada") // codes are case-insensitive
	if err != nil {
		t.Fatal(err)
	}
	if guest.Name == host.Name {
		t.Fatalf("duplicate names should be made unique, got %q", guest.Name)
	}
	if _, err := h.Start(room.Code, guest.token); !errors.Is(err, ErrForbidden) {
		t.Fatalf("only the host may start, got %v", err)
	}
	if _, err := h.Start(room.Code, host.token); err != nil {
		t.Fatal(err)
	}
	if _, _, err := h.Join(room.Code, "Late"); !errors.Is(err, ErrStarted) {
		t.Fatalf("joining a running match should fail, got %v", err)
	}
	c.t = c.t.Add(Countdown + 30*time.Second)
	if _, err := h.Progress(room.Code, host.token, 120_000, 2, false); err != nil {
		t.Fatal(err)
	}
	// scores never go down and must be plausible
	if _, err := h.Progress(room.Code, host.token, 100_000, 2, false); err == nil {
		t.Fatal("score went down")
	}
	if _, err := h.Progress(room.Code, host.token, 900_000_000, 2, false); err == nil {
		t.Fatal("implausible score accepted")
	}
	if _, err := h.Progress(room.Code, "wrong-token", 1, 1, false); !errors.Is(err, ErrForbidden) {
		t.Fatalf("bad token accepted: %v", err)
	}
	if _, err := h.Progress(room.Code, host.token, 150_000, 3, true); err != nil {
		t.Fatal(err)
	}
	if room.Status != StatusPlaying {
		t.Fatal("match ends only when everybody is done")
	}
	if _, err := h.Progress(room.Code, guest.token, 90_000, 3, true); err != nil {
		t.Fatal(err)
	}
	if room.Status != StatusFinished {
		t.Fatalf("want finished, got %s", room.Status)
	}
}

func TestRoomFullAndLeave(t *testing.T) {
	h, _ := newHub()
	room, host, _ := h.Create("Host", "crystal-cavern", "easy", 3)
	for i := 0; i < MaxPlayers-1; i++ {
		if _, _, err := h.Join(room.Code, "P"); err != nil {
			t.Fatal(err)
		}
	}
	if _, _, err := h.Join(room.Code, "Extra"); !errors.Is(err, ErrFull) {
		t.Fatalf("want full, got %v", err)
	}
	// the host leaves the lobby: someone else becomes host
	if err := h.Leave(room.Code, host.token); err != nil {
		t.Fatal(err)
	}
	if room.HostID == host.ID || len(room.Players) != MaxPlayers-1 {
		t.Fatalf("host not handed over: host=%s players=%d", room.HostID, len(room.Players))
	}
	if _, _, err := h.Join("ZZZZZ", "x"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want not found, got %v", err)
	}
}

func TestLeavingMidMatchFinishesForTheOthers(t *testing.T) {
	h, c := newHub()
	room, host, _ := h.Create("A", "wizards-tower", "normal", 3)
	_, guest, _ := h.Join(room.Code, "B")
	_, _ = h.Start(room.Code, host.token)
	c.t = c.t.Add(time.Minute)
	_, _ = h.Progress(room.Code, host.token, 5000, 3, true)
	if err := h.Leave(room.Code, guest.token); err != nil {
		t.Fatal(err)
	}
	if room.Status != StatusFinished {
		t.Fatal("match should finish when the last remaining player leaves")
	}
}

func TestIdleRoomsAreRemoved(t *testing.T) {
	h, c := newHub()
	_, _, _ = h.Create("A", "wizards-tower", "normal", 3)
	c.t = c.t.Add(RoomIdleTTL + time.Minute)
	h.GC()
	if h.Count() != 0 {
		t.Fatal("idle room not removed")
	}
}

func TestHTTPAndEventStream(t *testing.T) {
	h, _ := newHub()
	api := NewAPI(h)
	srv := httptest.NewServer(api.Handler())
	defer srv.Close()
	postJSON := func(path string, body any) *http.Response {
		b, _ := json.Marshal(body)
		res, err := http.Post(srv.URL+path, "application/json", bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	res := postJSON("/api/rooms", map[string]any{"name": "Ada", "table": "wizards-tower", "difficulty": "normal", "balls": 3})
	var created struct {
		PlayerID string `json:"playerId"`
		Token    string `json:"token"`
		Room     Room   `json:"room"`
	}
	if err := json.NewDecoder(res.Body).Decode(&created); err != nil || created.Token == "" || created.Room.Code == "" {
		t.Fatalf("create: %v %+v", err, created)
	}
	if strings.Contains(srv.URL, created.Token) {
		t.Fatal("unreachable")
	}
	// the public room state never contains tokens
	get, _ := http.Get(srv.URL + "/api/rooms/" + created.Room.Code)
	var buf bytes.Buffer
	_, _ = buf.ReadFrom(get.Body)
	if strings.Contains(buf.String(), created.Token) {
		t.Fatal("token leaked in public room state")
	}

	stream, err := http.Get(srv.URL + "/api/rooms/" + created.Room.Code + "/events?token=" + created.Token)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Body.Close()
	if ct := stream.Header.Get("Content-Type"); ct != "text/event-stream" {
		t.Fatalf("content type %q", ct)
	}
	events := make(chan string, 10)
	go func() {
		sc := bufio.NewScanner(stream.Body)
		for sc.Scan() {
			if line := sc.Text(); strings.HasPrefix(line, "data: ") {
				events <- strings.TrimPrefix(line, "data: ")
			}
		}
	}()
	wait := func(cond func(Room) bool) Room {
		t.Helper()
		deadline := time.After(3 * time.Second)
		for {
			select {
			case e := <-events:
				var r Room
				_ = json.Unmarshal([]byte(e), &r)
				if cond(r) {
					return r
				}
			case <-deadline:
				t.Fatal("timed out waiting for event")
			}
		}
	}
	wait(func(r Room) bool { return len(r.Players) == 1 && r.Players[0].Connected })
	postJSON("/api/rooms/"+created.Room.Code+"/join", map[string]any{"name": "Bob"})
	r := wait(func(r Room) bool { return len(r.Players) == 2 })
	if r.Players[1].Name != "Bob" {
		t.Fatalf("unexpected players %+v", r.Players)
	}
	if res := postJSON("/api/rooms/"+created.Room.Code+"/start", map[string]any{"token": created.Token}); res.StatusCode != http.StatusOK {
		t.Fatalf("start: %d", res.StatusCode)
	}
	r = wait(func(r Room) bool { return r.Status == StatusPlaying })
	if r.StartAt <= r.ServerNow {
		t.Fatal("start time should be in the future (countdown)")
	}
}
