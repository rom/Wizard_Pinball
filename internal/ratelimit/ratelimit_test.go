package ratelimit

import (
	"testing"
	"time"
)

func TestLimiter(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	l := New(60, 3)
	l.now = func() time.Time { return now }
	for i := 0; i < 3; i++ {
		if !l.Allow("a") {
			t.Fatalf("burst event %d refused", i)
		}
	}
	if l.Allow("a") {
		t.Fatal("4th event should be refused")
	}
	if !l.Allow("b") {
		t.Fatal("other keys are independent")
	}
	now = now.Add(time.Second) // 60/min → one token per second
	if !l.Allow("a") {
		t.Fatal("token should refill")
	}
	if l.Allow("a") {
		t.Fatal("only one token refilled")
	}
}
