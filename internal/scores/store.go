// Package scores implements a small, file-backed high score store.
package scores

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
)

// MaxEntries is the number of scores kept per table and difficulty.
const MaxEntries = 10

// MaxScore is an upper bound used to reject obviously bogus submissions.
const MaxScore = 10_000_000_000

// Difficulties accepted by the store (mirrors the front-end).
var Difficulties = map[string]bool{
	"superEasy": true, "easy": true, "normal": true, "hard": true, "superHard": true, "insane": true,
}

var tableRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,39}$`)

// Entry is a single high score.
type Entry struct {
	Name       string    `json:"name"`
	Score      int64     `json:"score"`
	Table      string    `json:"table"`
	Difficulty string    `json:"difficulty"`
	Date       time.Time `json:"date"`
}

// ErrInvalid is returned for submissions that fail validation.
var ErrInvalid = errors.New("invalid score submission")

// Store keeps the top scores per (table, difficulty) and persists them as JSON.
type Store struct {
	mu   sync.RWMutex
	path string
	data map[string][]Entry
	now  func() time.Time
}

func key(table, difficulty string) string { return table + "|" + difficulty }

// Open loads (or creates) a store at path. An empty path keeps scores in memory only.
func Open(path string) (*Store, error) {
	s := &Store{path: path, data: map[string][]Entry{}, now: time.Now}
	if path == "" {
		return s, nil
	}
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	if len(strings.TrimSpace(string(b))) == 0 {
		return s, nil
	}
	if err := json.Unmarshal(b, &s.data); err != nil {
		return nil, fmt.Errorf("parse %s: %w", path, err)
	}
	return s, nil
}

// CleanName normalises a player name: printable letters, digits and a few
// symbols, trimmed to 12 runes. Empty names become "WIZARD".
func CleanName(n string) string {
	var b strings.Builder
	count := 0
	for _, r := range strings.TrimSpace(n) {
		if count >= 12 {
			break
		}
		if unicode.IsLetter(r) || unicode.IsDigit(r) || strings.ContainsRune(" _.-!", r) {
			b.WriteRune(r)
			count++
		}
	}
	out := strings.TrimSpace(b.String())
	if out == "" {
		return "WIZARD"
	}
	return out
}

// Validate checks table and difficulty identifiers.
func Validate(table, difficulty string) error {
	if !tableRe.MatchString(table) {
		return fmt.Errorf("%w: bad table id", ErrInvalid)
	}
	if !Difficulties[difficulty] {
		return fmt.Errorf("%w: bad difficulty", ErrInvalid)
	}
	return nil
}

// List returns the top scores for a table and difficulty.
func (s *Store) List(table, difficulty string) []Entry {
	s.mu.RLock()
	defer s.mu.RUnlock()
	list := s.data[key(table, difficulty)]
	out := make([]Entry, len(list))
	copy(out, list)
	return out
}

// Add records a score. It returns the 0-based rank, or -1 if the score did not
// make the list, together with the updated list.
func (s *Store) Add(e Entry) (int, []Entry, error) {
	if err := Validate(e.Table, e.Difficulty); err != nil {
		return -1, nil, err
	}
	if e.Score <= 0 || e.Score > MaxScore {
		return -1, nil, fmt.Errorf("%w: score out of range", ErrInvalid)
	}
	e.Name = CleanName(e.Name)
	e.Date = s.now().UTC().Truncate(time.Second)

	s.mu.Lock()
	defer s.mu.Unlock()
	k := key(e.Table, e.Difficulty)
	list := append(append([]Entry(nil), s.data[k]...), e)
	sort.SliceStable(list, func(i, j int) bool { return list[i].Score > list[j].Score })
	if len(list) > MaxEntries {
		list = list[:MaxEntries]
	}
	rank := -1
	for i := range list {
		if list[i] == e {
			rank = i
			break
		}
	}
	if rank < 0 {
		return -1, append([]Entry(nil), list...), nil
	}
	s.data[k] = list
	if err := s.saveLocked(); err != nil {
		return rank, append([]Entry(nil), list...), err
	}
	return rank, append([]Entry(nil), list...), nil
}

// saveLocked writes the store atomically (temp file + rename).
func (s *Store) saveLocked() error {
	if s.path == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(s.path), ".highscores-*.json")
	if err != nil {
		return err
	}
	if _, err := tmp.Write(b); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return os.Rename(tmp.Name(), s.path)
}
