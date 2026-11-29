// Package rooms implements online head-to-head matches.
//
// A host creates a room and shares its 5-letter code; up to four players join
// from their own devices. When the host starts the match everybody plays the
// same table at the same time (after a short countdown) and reports their
// score and ball number; everyone sees a live scoreboard streamed with
// server-sent events. The match is over when every player has finished.
//
// In "turns" mode the players instead take turns (one ball each, in join
// order, like local multi-player). The active player streams compact table
// frames that the server relays to everybody else, who watch live.
package rooms

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/rom/wizard_pinball/internal/scores"
)

const (
	MaxPlayers = 4
	// CodeAlphabet avoids look-alike letters (no I, L, O, 0, 1).
	CodeAlphabet  = "ABCDEFGHJKMNPQRSTUVWXYZ"
	CodeLength    = 5
	Countdown     = 3 * time.Second
	RoomIdleTTL   = 30 * time.Minute
	PlayerTimeout = 25 * time.Second
	maxRooms      = 2_000

	// MaxFrameBytes bounds one spectator frame (JSON).
	MaxFrameBytes = 16 << 10
	// FrameRate is the sustained frames per second accepted per room (burst FrameBurst).
	FrameRate  = 30.0
	FrameBurst = 45.0
	// TurnIdleTimeout retires a current player who sends nothing (no frames, no turn end) for this long.
	TurnIdleTimeout = 90 * time.Second
)

// Modes of play.
const (
	ModeSimultaneous = "simultaneous"
	ModeTurns        = "turns"
)

// Status of a room.
type Status string

const (
	StatusLobby    Status = "lobby"
	StatusPlaying  Status = "playing"
	StatusFinished Status = "finished"
)

var (
	ErrNotFound  = errors.New("room not found")
	ErrFull      = errors.New("room is full")
	ErrStarted   = errors.New("match already started")
	ErrForbidden = errors.New("not allowed")
	ErrBadInput  = errors.New("invalid input")
	ErrNotTurn   = errors.New("it is not your turn")
	ErrRate      = errors.New("too many frames")
)

// Player in a room. The token is only ever sent to that player.
type Player struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Score     int64  `json:"score"`
	Ball      int    `json:"ball"`
	Done      bool   `json:"done"`
	Connected bool   `json:"connected"`
	Left      bool   `json:"left"`
	// BallsPlayed counts finished balls (turns mode).
	BallsPlayed int `json:"ballsPlayed"`
	token       string
	lastSeen    time.Time
	streams     int
}

// Room is one match.
type Room struct {
	Code       string    `json:"code"`
	Table      string    `json:"table"`
	Difficulty string    `json:"difficulty"`
	Balls      int       `json:"balls"`
	Mode       string    `json:"mode"`
	Status     Status    `json:"status"`
	HostID     string    `json:"hostId"`
	Players    []*Player `json:"players"`
	// StartAt is when play begins (unix ms); clients show a countdown until then.
	StartAt int64 `json:"startAt"`
	// ServerNow lets clients correct for clock differences (unix ms).
	ServerNow int64 `json:"serverNow"`
	// CurrentID is the player whose turn it is (turns mode while playing, else "").
	CurrentID string `json:"currentId"`
	// Turn counts turns started (turns mode); frames carry it so stale ones can be dropped.
	Turn int `json:"turn"`

	updated     time.Time
	subs        map[*subscriber]struct{}
	current     int
	turnSeen    time.Time
	lastFrame   []byte
	frameTokens float64
	frameLast   time.Time
	frameSeq    int64
}

type subscriber struct {
	room   chan []byte
	frames chan []byte
}

// Subscription is an open stream of room updates and (turns mode) spectator frames.
type Subscription struct {
	Room   <-chan []byte
	Frames <-chan []byte
}

// Hub holds all rooms in memory.
type Hub struct {
	mu    sync.Mutex
	rooms map[string]*Room
	now   func() time.Time
}

// NewHub creates an empty hub.
func NewHub() *Hub {
	return &Hub{rooms: map[string]*Room{}, now: time.Now}
}

func randomToken() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}

func randomCode() string {
	var b [CodeLength]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	out := make([]byte, CodeLength)
	for i, v := range b {
		out[i] = CodeAlphabet[int(v)%len(CodeAlphabet)]
	}
	return string(out)
}

// NormalizeCode upper-cases and trims a code typed by a player.
func NormalizeCode(c string) string {
	return strings.ToUpper(strings.TrimSpace(c))
}

func cleanName(n string) string {
	return scores.CleanName(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, n))
}

// Create makes a new room with the caller as host.
func (h *Hub) Create(name, table, difficulty string, balls int) (*Room, *Player, error) {
	return h.CreateMode(name, table, difficulty, balls, ModeSimultaneous)
}

// CreateMode makes a new room with the given mode ("" means simultaneous).
func (h *Hub) CreateMode(name, table, difficulty string, balls int, mode string) (*Room, *Player, error) {
	if mode == "" {
		mode = ModeSimultaneous
	}
	if mode != ModeSimultaneous && mode != ModeTurns {
		return nil, nil, fmt.Errorf("%w: unknown mode", ErrBadInput)
	}
	if err := scores.Validate(table, difficulty); err != nil {
		return nil, nil, fmt.Errorf("%w: %v", ErrBadInput, err)
	}
	if balls < 1 || balls > 9 {
		return nil, nil, fmt.Errorf("%w: balls must be 1-9", ErrBadInput)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	h.gcLocked(now)
	if len(h.rooms) >= maxRooms {
		return nil, nil, fmt.Errorf("%w: server is busy, try again later", ErrFull)
	}
	code := randomCode()
	for h.rooms[code] != nil {
		code = randomCode()
	}
	p := &Player{ID: randomToken()[:8], Name: cleanName(name), token: randomToken(), lastSeen: now, Ball: 1}
	r := &Room{Code: code, Table: table, Difficulty: difficulty, Balls: balls, Mode: mode, Status: StatusLobby, HostID: p.ID, Players: []*Player{p}, updated: now, subs: map[*subscriber]struct{}{}}
	h.rooms[code] = r
	return r, p, nil
}

// Join adds a player to a room in the lobby.
func (h *Hub) Join(code, name string) (*Room, *Player, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	r := h.rooms[NormalizeCode(code)]
	if r == nil {
		return nil, nil, ErrNotFound
	}
	if r.Status != StatusLobby {
		return nil, nil, ErrStarted
	}
	active := 0
	for _, p := range r.Players {
		if !p.Left {
			active++
		}
	}
	if active >= MaxPlayers {
		return nil, nil, ErrFull
	}
	now := h.now()
	n := cleanName(name)
	// keep names unique inside a room: "Ada", "Ada 2", …
	base := []rune(n)
	if len(base) > 9 {
		base = base[:9]
	}
	for k := 2; r.nameTaken(n); k++ {
		n = fmt.Sprintf("%s %d", string(base), k)
	}
	p := &Player{ID: randomToken()[:8], Name: n, token: randomToken(), lastSeen: now, Ball: 1}
	r.Players = append(r.Players, p)
	h.changedLocked(r)
	return r, p, nil
}

func (r *Room) nameTaken(n string) bool {
	for _, p := range r.Players {
		if !p.Left && strings.EqualFold(p.Name, n) {
			return true
		}
	}
	return false
}

func (r *Room) player(token string) *Player {
	for _, p := range r.Players {
		if subtle.ConstantTimeCompare([]byte(p.token), []byte(token)) == 1 {
			return p
		}
	}
	return nil
}

func (h *Hub) roomFor(code, token string) (*Room, *Player, error) {
	r := h.rooms[NormalizeCode(code)]
	if r == nil {
		return nil, nil, ErrNotFound
	}
	p := r.player(token)
	if p == nil {
		return nil, nil, ErrForbidden
	}
	p.lastSeen = h.now()
	return r, p, nil
}

// Start begins the match (host only, at least two players).
func (h *Hub) Start(code, token string) (*Room, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	r, p, err := h.roomFor(code, token)
	if err != nil {
		return nil, err
	}
	if p.ID != r.HostID {
		return nil, fmt.Errorf("%w: only the host can start", ErrForbidden)
	}
	if r.Status != StatusLobby {
		return nil, ErrStarted
	}
	if r.activeCount() < 2 {
		return nil, fmt.Errorf("%w: need at least two players", ErrBadInput)
	}
	r.Status = StatusPlaying
	r.StartAt = h.now().Add(Countdown).UnixMilli()
	if r.turns() {
		r.current = -1
		h.advanceLocked(r)
		r.turnSeen = h.now().Add(Countdown)
	}
	h.changedLocked(r)
	return r, nil
}

func (r *Room) turns() bool { return r.Mode == ModeTurns }

// currentPlayer is the player whose turn it is (turns mode), or nil.
func (r *Room) currentPlayer() *Player {
	if !r.turns() || r.Status != StatusPlaying || r.current < 0 || r.current >= len(r.Players) {
		return nil
	}
	return r.Players[r.current]
}

// advanceLocked hands the turn to the next player (in join order, wrapping)
// who is still in the game; when nobody is left the match finishes.
func (h *Hub) advanceLocked(r *Room) {
	n := len(r.Players)
	for k := 1; k <= n; k++ {
		i := (r.current + k) % n
		if r.current < 0 {
			i = k - 1
		}
		p := r.Players[i]
		if !p.Done && !p.Left && p.BallsPlayed < r.Balls {
			r.current = i
			r.CurrentID = p.ID
			r.Turn++
			r.turnSeen = h.now()
			r.lastFrame = nil
			return
		}
	}
	r.current = -1
	r.CurrentID = ""
	r.lastFrame = nil
	h.finishIfDoneLocked(r)
}

// retireLocked takes a player out of the game; in turns mode a current player's turn passes on.
func (h *Hub) retireLocked(r *Room, p *Player, left bool) {
	if left {
		p.Left = true
	}
	p.Done = true
	if cur := r.currentPlayer(); cur == p {
		h.advanceLocked(r)
	}
	h.finishIfDoneLocked(r)
}

// EndTurn ends the current player's turn (turns mode) with their score and
// finished balls; done means their game is over (e.g. tilt "end game").
func (h *Hub) EndTurn(code, token string, score int64, ballsPlayed int, done bool) (*Room, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	r, p, err := h.roomFor(code, token)
	if err != nil {
		return nil, err
	}
	if !r.turns() {
		return nil, fmt.Errorf("%w: not a turns match", ErrBadInput)
	}
	if r.currentPlayer() != p {
		return nil, ErrNotTurn
	}
	if err := h.checkScoreLocked(r, p, score); err != nil {
		return nil, err
	}
	if ballsPlayed < p.BallsPlayed || ballsPlayed > r.Balls {
		return nil, fmt.Errorf("%w: implausible ball count", ErrBadInput)
	}
	p.Score = score
	p.BallsPlayed = ballsPlayed
	p.Ball = min(ballsPlayed+1, r.Balls)
	if done || ballsPlayed >= r.Balls {
		p.Done = true
	}
	h.advanceLocked(r)
	h.changedLocked(r)
	return r, nil
}

// Frame relays a spectator frame from the current player to everybody else.
func (h *Hub) Frame(code, token string, frame []byte) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	r, p, err := h.roomFor(code, token)
	if err != nil {
		return err
	}
	if !r.turns() || r.currentPlayer() != p {
		return ErrNotTurn
	}
	if len(frame) > MaxFrameBytes || !json.Valid(frame) {
		return fmt.Errorf("%w: bad frame", ErrBadInput)
	}
	now := h.now()
	if r.frameLast.IsZero() {
		r.frameTokens = FrameBurst
	} else {
		r.frameTokens = min(FrameBurst, r.frameTokens+now.Sub(r.frameLast).Seconds()*FrameRate)
	}
	r.frameLast = now
	if r.frameTokens < 1 {
		return ErrRate
	}
	r.frameTokens--
	r.turnSeen = now
	r.updated = now
	r.frameSeq++
	msg, _ := json.Marshal(struct {
		PlayerID string          `json:"playerId"`
		Turn     int             `json:"turn"`
		Seq      int64           `json:"seq"`
		Frame    json.RawMessage `json:"frame"`
	}{p.ID, r.Turn, r.frameSeq, frame})
	r.lastFrame = msg
	for s := range r.subs {
		send(s.frames, msg)
	}
	return nil
}

// send delivers v on a 1-slot channel; an unread older value is replaced (latest wins).
func send(ch chan []byte, v []byte) {
	select {
	case <-ch:
	default:
	}
	select {
	case ch <- v:
	default:
	}
}

func (h *Hub) checkScoreLocked(r *Room, p *Player, score int64) error {
	elapsed := h.now().Sub(time.UnixMilli(r.StartAt))
	if elapsed < 0 {
		elapsed = 0
	}
	if score < p.Score || score > scores.MaxPlausibleScore(r.Difficulty, elapsed) {
		return fmt.Errorf("%w: implausible progress", ErrBadInput)
	}
	return nil
}

func (r *Room) activeCount() int {
	n := 0
	for _, p := range r.Players {
		if !p.Left {
			n++
		}
	}
	return n
}

// Progress records a player's live score. Scores never go down and must be
// plausible for the time since the match started.
func (h *Hub) Progress(code, token string, score int64, ball int, done bool) (*Room, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	r, p, err := h.roomFor(code, token)
	if err != nil {
		return nil, err
	}
	if r.Status != StatusPlaying {
		return r, nil
	}
	if p.Done || p.Left {
		return r, nil
	}
	if r.turns() {
		// live score of the active player only; turns end with EndTurn
		if r.currentPlayer() != p {
			return r, nil
		}
		if err := h.checkScoreLocked(r, p, score); err != nil {
			return nil, err
		}
		r.turnSeen = h.now()
		if score != p.Score {
			p.Score = score
			h.changedLocked(r)
		}
		return r, nil
	}
	elapsed := h.now().Sub(time.UnixMilli(r.StartAt))
	if elapsed < 0 {
		elapsed = 0
	}
	if score < p.Score || score > scores.MaxPlausibleScore(r.Difficulty, elapsed) || ball < 1 || ball > r.Balls+20 {
		return nil, fmt.Errorf("%w: implausible progress", ErrBadInput)
	}
	changed := score != p.Score || ball != p.Ball || done
	p.Score = score
	p.Ball = ball
	if done {
		p.Done = true
	}
	h.finishIfDoneLocked(r)
	if changed {
		h.changedLocked(r)
	}
	return r, nil
}

// Leave removes a player (or, during a match, retires them with their score so far).
func (h *Hub) Leave(code, token string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	r, p, err := h.roomFor(code, token)
	if err != nil {
		return err
	}
	h.leaveLocked(r, p)
	return nil
}

func (h *Hub) leaveLocked(r *Room, p *Player) {
	if r.Status == StatusLobby {
		for i, q := range r.Players {
			if q == p {
				r.Players = append(r.Players[:i], r.Players[i+1:]...)
				break
			}
		}
	} else {
		h.retireLocked(r, p, true)
	}
	if r.activeCount() == 0 && r.Status == StatusLobby {
		h.closeLocked(r)
		return
	}
	if p.ID == r.HostID {
		for _, q := range r.Players {
			if !q.Left {
				r.HostID = q.ID
				break
			}
		}
	}
	h.finishIfDoneLocked(r)
	h.changedLocked(r)
}

func (h *Hub) finishIfDoneLocked(r *Room) {
	if r.Status != StatusPlaying {
		return
	}
	for _, p := range r.Players {
		if !p.Done {
			return
		}
	}
	r.Status = StatusFinished
}

// snapshotLocked serialises the public room state.
func (h *Hub) snapshotLocked(r *Room) []byte {
	r.ServerNow = h.now().UnixMilli()
	for _, p := range r.Players {
		p.Connected = p.streams > 0 || h.now().Sub(p.lastSeen) < PlayerTimeout
	}
	b, _ := json.Marshal(r)
	return b
}

// Snapshot returns the public room state as JSON.
func (h *Hub) Snapshot(code string) ([]byte, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	r := h.rooms[NormalizeCode(code)]
	if r == nil {
		return nil, ErrNotFound
	}
	return h.snapshotLocked(r), nil
}

// changedLocked broadcasts the new state to every subscriber (latest state wins).
func (h *Hub) changedLocked(r *Room) {
	r.updated = h.now()
	data := h.snapshotLocked(r)
	for s := range r.subs {
		send(s.room, data)
	}
}

func (h *Hub) closeLocked(r *Room) {
	delete(h.rooms, r.Code)
	for s := range r.subs {
		close(s.room)
	}
	r.subs = map[*subscriber]struct{}{}
}

// Subscribe streams room updates. The first value is the current state. Call
// the returned function to unsubscribe. playerToken (optional) marks that
// player as connected while the stream is open. Frames (turns mode) arrive on
// their own channel; the latest frame of the current turn is sent right away.
// Subscription.Room is closed when the room goes away.
func (h *Hub) Subscribe(code, playerToken string) (Subscription, func(), error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	r := h.rooms[NormalizeCode(code)]
	if r == nil {
		return Subscription{}, nil, ErrNotFound
	}
	var p *Player
	if playerToken != "" {
		p = r.player(playerToken)
	}
	sub := &subscriber{room: make(chan []byte, 1), frames: make(chan []byte, 1)}
	ch := sub.room
	r.subs[sub] = struct{}{}
	if r.lastFrame != nil {
		sub.frames <- r.lastFrame
	}
	if p != nil {
		p.streams++
		p.lastSeen = h.now()
		h.changedLocked(r)
	} else {
		ch <- h.snapshotLocked(r)
	}
	unsub := func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		if _, ok := r.subs[sub]; ok {
			delete(r.subs, sub)
			close(ch)
		}
		if p != nil {
			p.streams--
			p.lastSeen = h.now()
			if h.rooms[r.Code] == r {
				h.changedLocked(r)
			}
		}
	}
	return Subscription{Room: sub.room, Frames: sub.frames}, unsub, nil
}

// gcLocked removes idle rooms and retires players who vanished mid-match.
func (h *Hub) gcLocked(now time.Time) {
	for _, r := range h.rooms {
		if now.Sub(r.updated) > RoomIdleTTL {
			h.closeLocked(r)
			continue
		}
		if r.Status == StatusPlaying {
			for _, p := range r.Players {
				if !p.Done && p.streams == 0 && now.Sub(p.lastSeen) > 2*time.Minute {
					h.retireLocked(r, p, true)
					h.changedLocked(r)
				}
			}
			// turns: skip an active player who vanished or stopped sending anything
			if cur := r.currentPlayer(); cur != nil {
				gone := cur.streams == 0 && now.Sub(cur.lastSeen) > PlayerTimeout
				if gone || now.Sub(r.turnSeen) > TurnIdleTimeout {
					h.retireLocked(r, cur, gone)
					h.changedLocked(r)
				}
			}
		}
	}
}

// GC runs housekeeping; call it periodically.
func (h *Hub) GC() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.gcLocked(h.now())
}

// Count returns the number of rooms (for tests and logs).
func (h *Hub) Count() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.rooms)
}
