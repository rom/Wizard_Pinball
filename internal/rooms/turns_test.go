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

// turnsRoom creates a started turns-mode room with the given player names (first is host).
func turnsRoom(t *testing.T, h *Hub, c *clock, balls int, names ...string) (*Room, []*Player) {
	t.Helper()
	room, host, err := h.CreateMode(names[0], "wizards-tower", "normal", balls, ModeTurns)
	if err != nil {
		t.Fatal(err)
	}
	ps := []*Player{host}
	for _, n := range names[1:] {
		_, p, err := h.Join(room.Code, n)
		if err != nil {
			t.Fatal(err)
		}
		ps = append(ps, p)
	}
	if _, err := h.Start(room.Code, host.token); err != nil {
		t.Fatal(err)
	}
	c.t = c.t.Add(Countdown + time.Second)
	return room, ps
}

func TestCreateModeValidation(t *testing.T) {
	h, _ := newHub()
	if _, _, err := h.CreateMode("A", "wizards-tower", "normal", 3, "chess"); !errors.Is(err, ErrBadInput) {
		t.Fatalf("unknown mode accepted: %v", err)
	}
	r, _, err := h.CreateMode("A", "wizards-tower", "normal", 3, "")
	if err != nil || r.Mode != ModeSimultaneous {
		t.Fatalf("default mode: %v %q", err, r.Mode)
	}
	if r.CurrentID != "" {
		t.Fatal("simultaneous rooms have no current player")
	}
}

func TestTurnOrder(t *testing.T) {
	h, c := newHub()
	room, ps := turnsRoom(t, h, c, 2, "A", "B", "C")
	a, b, cc := ps[0], ps[1], ps[2]
	if room.CurrentID != a.ID {
		t.Fatalf("first turn should be the host's, got %q", room.CurrentID)
	}
	// only the current player may end a turn
	if _, err := h.EndTurn(room.Code, b.token, 10, 1, false); !errors.Is(err, ErrNotTurn) {
		t.Fatalf("want ErrNotTurn, got %v", err)
	}
	order := []*Player{}
	scoresBy := map[string]int64{}
	for room.Status == StatusPlaying {
		var cur *Player
		for _, p := range ps {
			if p.ID == room.CurrentID {
				cur = p
			}
		}
		if cur == nil {
			t.Fatal("no current player while playing")
		}
		order = append(order, cur)
		scoresBy[cur.ID] += 1000
		c.t = c.t.Add(10 * time.Second)
		if _, err := h.EndTurn(room.Code, cur.token, scoresBy[cur.ID], cur.BallsPlayed+1, false); err != nil {
			t.Fatal(err)
		}
		if len(order) > 10 {
			t.Fatal("match never ends")
		}
	}
	want := []*Player{a, b, cc, a, b, cc}
	if len(order) != len(want) {
		t.Fatalf("want %d turns, got %d", len(want), len(order))
	}
	for i := range want {
		if order[i] != want[i] {
			t.Fatalf("turn %d: want %s got %s", i, want[i].Name, order[i].Name)
		}
	}
	if room.Status != StatusFinished || room.CurrentID != "" {
		t.Fatalf("want finished with no current, got %s %q", room.Status, room.CurrentID)
	}
	for _, p := range ps {
		if !p.Done || p.BallsPlayed != 2 || p.Score != 2000 {
			t.Fatalf("player %s: %+v", p.Name, p)
		}
	}
}

func TestTurnDoneEarlyAndValidation(t *testing.T) {
	h, c := newHub()
	room, ps := turnsRoom(t, h, c, 3, "A", "B")
	a, b := ps[0], ps[1]
	if _, err := h.EndTurn(room.Code, a.token, 100, 5, false); !errors.Is(err, ErrBadInput) {
		t.Fatalf("too many balls accepted: %v", err)
	}
	// A tilts out with the "end game" penalty: done after one ball
	if _, err := h.EndTurn(room.Code, a.token, 100, 1, true); err != nil {
		t.Fatal(err)
	}
	if room.CurrentID != b.ID {
		t.Fatal("turn should pass to B")
	}
	for i := 1; i <= 3; i++ {
		if room.CurrentID != b.ID {
			t.Fatalf("B should keep playing (A is done), ball %d", i)
		}
		if _, err := h.EndTurn(room.Code, b.token, int64(i*100), i, false); err != nil {
			t.Fatal(err)
		}
	}
	if room.Status != StatusFinished {
		t.Fatal("match should be finished")
	}
	if _, err := h.EndTurn(room.Code, b.token, 400, 3, false); !errors.Is(err, ErrNotTurn) {
		t.Fatalf("turn after the match: %v", err)
	}
}

func TestFrameAuthorizationAndRate(t *testing.T) {
	h, c := newHub()
	room, ps := turnsRoom(t, h, c, 3, "A", "B")
	a, b := ps[0], ps[1]
	sub, unsub, err := h.Subscribe(room.Code, b.token)
	if err != nil {
		t.Fatal(err)
	}
	defer unsub()
	if err := h.Frame(room.Code, b.token, []byte(`{"x":1}`)); !errors.Is(err, ErrNotTurn) {
		t.Fatalf("frame from a spectator accepted: %v", err)
	}
	if err := h.Frame(room.Code, "nope", []byte(`{}`)); !errors.Is(err, ErrForbidden) {
		t.Fatalf("frame with a bad token accepted: %v", err)
	}
	if err := h.Frame(room.Code, a.token, []byte(`{not json`)); !errors.Is(err, ErrBadInput) {
		t.Fatalf("invalid JSON accepted: %v", err)
	}
	if err := h.Frame(room.Code, a.token, bytes.Repeat([]byte(" "), MaxFrameBytes+1)); !errors.Is(err, ErrBadInput) {
		t.Fatalf("huge frame accepted: %v", err)
	}
	if err := h.Frame(room.Code, a.token, []byte(`{"x":1}`)); err != nil {
		t.Fatal(err)
	}
	select {
	case f := <-sub.Frames:
		var msg struct {
			PlayerID string          `json:"playerId"`
			Turn     int             `json:"turn"`
			Frame    json.RawMessage `json:"frame"`
		}
		if err := json.Unmarshal(f, &msg); err != nil || msg.PlayerID != a.ID || string(msg.Frame) != `{"x":1}` || msg.Turn != room.Turn {
			t.Fatalf("bad relayed frame %s (%v)", f, err)
		}
	default:
		t.Fatal("frame not relayed")
	}
	// a late subscriber gets the latest frame right away
	late, unsub2, _ := h.Subscribe(room.Code, "")
	defer unsub2()
	select {
	case <-late.Frames:
	default:
		t.Fatal("late subscriber did not get the last frame")
	}
	// rate limit: the burst runs out when the clock stands still
	limited := false
	for i := 0; i < int(FrameBurst)+5; i++ {
		if err := h.Frame(room.Code, a.token, []byte(`{}`)); errors.Is(err, ErrRate) {
			limited = true
			break
		}
	}
	if !limited {
		t.Fatal("frames are not rate limited")
	}
	c.t = c.t.Add(time.Second)
	if err := h.Frame(room.Code, a.token, []byte(`{}`)); err != nil {
		t.Fatalf("rate limit should refill: %v", err)
	}
	// simultaneous rooms take no frames
	r2, p2, _ := h.Create("X", "wizards-tower", "normal", 3)
	if err := h.Frame(r2.Code, p2.token, []byte(`{}`)); !errors.Is(err, ErrNotTurn) {
		t.Fatalf("frame in a simultaneous room: %v", err)
	}
}

func TestLeavingMidTurn(t *testing.T) {
	h, c := newHub()
	room, ps := turnsRoom(t, h, c, 2, "A", "B", "C")
	a, b, cc := ps[0], ps[1], ps[2]
	if _, err := h.EndTurn(room.Code, a.token, 500, 1, false); err != nil {
		t.Fatal(err)
	}
	// B leaves during their turn: C is up
	if err := h.Leave(room.Code, b.token); err != nil {
		t.Fatal(err)
	}
	if room.CurrentID != cc.ID {
		t.Fatalf("want C's turn after B left, got %q", room.CurrentID)
	}
	// a spectator leaving does not change the turn
	if _, err := h.EndTurn(room.Code, cc.token, 300, 1, false); err != nil {
		t.Fatal(err)
	}
	if room.CurrentID != a.ID {
		t.Fatal("B left, so A is next")
	}
	if err := h.Leave(room.Code, cc.token); err != nil {
		t.Fatal(err)
	}
	if room.CurrentID != a.ID || room.Status != StatusPlaying {
		t.Fatal("leaving as a spectator should not end A's turn")
	}
	if _, err := h.EndTurn(room.Code, a.token, 900, 2, false); err != nil {
		t.Fatal(err)
	}
	if room.Status != StatusFinished {
		t.Fatal("the match should finish after A's last ball")
	}
}

func TestCurrentPlayerTimeoutIsSkipped(t *testing.T) {
	h, c := newHub()
	room, ps := turnsRoom(t, h, c, 3, "A", "B")
	a, b := ps[0], ps[1]
	_, unsub, _ := h.Subscribe(room.Code, b.token) // B watches; A never connects
	defer unsub()
	c.t = c.t.Add(PlayerTimeout + time.Second)
	h.GC()
	if room.CurrentID != b.ID || !a.Left {
		t.Fatalf("a vanished current player should be skipped: current=%q left=%v", room.CurrentID, a.Left)
	}
	// B is connected but stops sending anything: retired after TurnIdleTimeout
	c.t = c.t.Add(TurnIdleTimeout + time.Second)
	h.GC()
	if room.Status != StatusFinished || !b.Done || b.Left {
		t.Fatalf("idle current player: status=%s done=%v left=%v", room.Status, b.Done, b.Left)
	}
}

func TestSimultaneousUnaffectedByTurns(t *testing.T) {
	h, c := newHub()
	room, host, _ := h.Create("A", "wizards-tower", "normal", 3)
	_, guest, _ := h.Join(room.Code, "B")
	_, _ = h.Start(room.Code, host.token)
	if room.CurrentID != "" {
		t.Fatal("no turns in simultaneous mode")
	}
	if _, err := h.EndTurn(room.Code, host.token, 1, 1, false); !errors.Is(err, ErrBadInput) {
		t.Fatalf("EndTurn in simultaneous mode: %v", err)
	}
	c.t = c.t.Add(time.Minute)
	_, _ = h.Progress(room.Code, guest.token, 1000, 2, false)
	if guest.Score != 1000 {
		t.Fatal("progress should work for anybody in simultaneous mode")
	}
}

func TestHTTPTurnsAndFrames(t *testing.T) {
	h, _ := newHub()
	api := NewAPI(h)
	srv := httptest.NewServer(api.Handler())
	defer srv.Close()
	post := func(path string, body any) *http.Response {
		b, _ := json.Marshal(body)
		res, err := http.Post(srv.URL+path, "application/json", bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res
	}
	postDecode := func(path string, body any, v any) {
		b, _ := json.Marshal(body)
		res, err := http.Post(srv.URL+path, "application/json", bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if err := json.NewDecoder(res.Body).Decode(v); err != nil {
			t.Fatal(err)
		}
	}
	type joined struct {
		PlayerID string `json:"playerId"`
		Token    string `json:"token"`
		Room     Room   `json:"room"`
	}
	if res := post("/api/rooms", map[string]any{"name": "A", "table": "wizards-tower", "difficulty": "normal", "balls": 3, "mode": "poker"}); res.StatusCode != http.StatusBadRequest {
		t.Fatalf("bad mode: %d", res.StatusCode)
	}
	var host, guest joined
	postDecode("/api/rooms", map[string]any{"name": "A", "table": "wizards-tower", "difficulty": "normal", "balls": 3, "mode": "turns"}, &host)
	if host.Room.Mode != ModeTurns {
		t.Fatalf("mode not in snapshot: %+v", host.Room)
	}
	code := host.Room.Code
	postDecode("/api/rooms/"+code+"/join", map[string]any{"name": "B"}, &guest)

	stream, err := http.Get(srv.URL + "/api/rooms/" + code + "/events?token=" + guest.Token)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Body.Close()
	type ev struct{ name, data string }
	events := make(chan ev, 32)
	go func() {
		sc := bufio.NewScanner(stream.Body)
		name := ""
		for sc.Scan() {
			line := sc.Text()
			if strings.HasPrefix(line, "event: ") {
				name = strings.TrimPrefix(line, "event: ")
			} else if strings.HasPrefix(line, "data: ") {
				events <- ev{name, strings.TrimPrefix(line, "data: ")}
			}
		}
	}()
	wait := func(name string, cond func(string) bool) string {
		t.Helper()
		deadline := time.After(3 * time.Second)
		for {
			select {
			case e := <-events:
				if e.name == name && cond(e.data) {
					return e.data
				}
			case <-deadline:
				t.Fatalf("timed out waiting for %s", name)
			}
		}
	}
	if res := post("/api/rooms/"+code+"/start", map[string]any{"token": host.Token}); res.StatusCode != http.StatusOK {
		t.Fatalf("start: %d", res.StatusCode)
	}
	wait("room", func(d string) bool {
		var r Room
		_ = json.Unmarshal([]byte(d), &r)
		return r.Status == StatusPlaying && r.CurrentID == host.PlayerID
	})
	if res := post("/api/rooms/"+code+"/frame", map[string]any{"token": guest.Token, "frame": map[string]any{"t": 1}}); res.StatusCode != http.StatusForbidden {
		t.Fatalf("frame from spectator: %d", res.StatusCode)
	}
	big := strings.Repeat("x", MaxFrameBytes)
	if res := post("/api/rooms/"+code+"/frame", map[string]any{"token": host.Token, "frame": map[string]any{"big": big}}); res.StatusCode != http.StatusBadRequest && res.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized frame: %d", res.StatusCode)
	}
	if res := post("/api/rooms/"+code+"/frame", map[string]any{"token": host.Token, "frame": map[string]any{"t": 1.5, "balls": []any{}}}); res.StatusCode != http.StatusNoContent {
		t.Fatalf("frame: %d", res.StatusCode)
	}
	wait("frame", func(d string) bool { return strings.Contains(d, `"t":1.5`) && strings.Contains(d, host.PlayerID) })
	if res := post("/api/rooms/"+code+"/turn", map[string]any{"token": host.Token, "score": 0, "ballsPlayed": 1, "done": false}); res.StatusCode != http.StatusNoContent {
		t.Fatalf("turn: %d", res.StatusCode)
	}
	wait("room", func(d string) bool {
		var r Room
		_ = json.Unmarshal([]byte(d), &r)
		return r.CurrentID == guest.PlayerID && r.Players[0].BallsPlayed == 1
	})
}
