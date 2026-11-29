package scores

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"sync"
	"time"
)

// Game sessions protect the online high-score list from casual tampering:
// the client asks for a session when a game starts and must present it with
// its high score. A session can be used once per player, expires, and the
// score has to be plausible for the time that has passed since it was issued.
//
// This stops hand-made submissions (curl, the browser console) and replays.
// It cannot stop someone who automates the real game, which would need the
// server to re-simulate every game.

const (
	// SessionTTL is how long a session can be used.
	SessionTTL = 6 * time.Hour
	// MinGameTime is the shortest believable game.
	MinGameTime = 5 * time.Second
	maxSessions = 20_000
	// Generous upper bounds: at most this many points per second of play,
	// plus a fixed allowance (end-of-ball bonuses), before the difficulty
	// score multiplier. Real games score far below this.
	maxPointsPerSecond = 40_000
	pointsAllowance    = 1_000_000
)

// DifficultyMultiplier mirrors the front-end score multipliers.
var DifficultyMultiplier = map[string]float64{
	"superEasy": 0.5, "easy": 0.75, "normal": 1, "hard": 1.25, "superHard": 1.6, "insane": 2,
}

// ErrSession is returned for missing, expired, reused or implausible sessions.
var ErrSession = errors.New("invalid game session")

// Session is one started game.
type Session struct {
	ID         string
	Table      string
	Difficulty string
	Players    int
	Created    time.Time
	used       map[int]bool
}

// Sessions keeps issued sessions in memory.
type Sessions struct {
	mu   sync.Mutex
	byID map[string]*Session
	now  func() time.Time
}

// NewSessions creates an empty session store.
func NewSessions() *Sessions {
	return &Sessions{byID: map[string]*Session{}, now: time.Now}
}

func newID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}

// Start issues a session for a game on table/difficulty with n players.
func (s *Sessions) Start(table, difficulty string, players int) (*Session, error) {
	if err := Validate(table, difficulty); err != nil {
		return nil, err
	}
	if players < 1 || players > 4 {
		return nil, fmt.Errorf("%w: players must be 1-4", ErrInvalid)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	if len(s.byID) >= maxSessions {
		s.expireLocked(now, true)
	}
	sess := &Session{ID: newID(), Table: table, Difficulty: difficulty, Players: players, Created: now, used: map[int]bool{}}
	s.byID[sess.ID] = sess
	return sess, nil
}

// MaxPlausibleScore is the highest score accepted after `elapsed` of play.
func MaxPlausibleScore(difficulty string, elapsed time.Duration) int64 {
	mult := DifficultyMultiplier[difficulty]
	if mult == 0 {
		mult = 1
	}
	return int64((elapsed.Seconds()*maxPointsPerSecond + pointsAllowance) * mult)
}

// Use checks a submission against its session and marks that player's slot as used.
func (s *Sessions) Use(id string, player int, e Entry) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	sess, ok := s.byID[id]
	switch {
	case id == "" || !ok:
		return fmt.Errorf("%w: unknown session", ErrSession)
	case now.Sub(sess.Created) > SessionTTL:
		delete(s.byID, id)
		return fmt.Errorf("%w: session expired", ErrSession)
	case sess.Table != e.Table || sess.Difficulty != e.Difficulty:
		return fmt.Errorf("%w: session is for another table or difficulty", ErrSession)
	case player < 0 || player >= sess.Players:
		return fmt.Errorf("%w: no such player in this game", ErrSession)
	case sess.used[player]:
		return fmt.Errorf("%w: score already submitted", ErrSession)
	}
	elapsed := now.Sub(sess.Created)
	if elapsed < MinGameTime {
		return fmt.Errorf("%w: game too short", ErrSession)
	}
	if e.Score > MaxPlausibleScore(e.Difficulty, elapsed) {
		return fmt.Errorf("%w: score is not plausible for the time played", ErrSession)
	}
	sess.used[player] = true
	return nil
}

func (s *Sessions) expireLocked(now time.Time, force bool) {
	var oldest *Session
	for id, sess := range s.byID {
		if now.Sub(sess.Created) > SessionTTL {
			delete(s.byID, id)
		} else if oldest == nil || sess.Created.Before(oldest.Created) {
			oldest = sess
		}
	}
	if force && len(s.byID) >= maxSessions && oldest != nil {
		delete(s.byID, oldest.ID)
	}
}
