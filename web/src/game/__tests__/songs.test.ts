import { describe, expect, it } from 'vitest';
import { SONGS, songFor } from '../songs';
import { TABLES } from '../tables';

describe('table tunes', () => {
  it('every table has its own song', () => {
    const titles = new Set<string>();
    for (const t of TABLES) {
      expect(SONGS[t.id], t.id).toBeDefined();
      titles.add(SONGS[t.id].title);
    }
    expect(titles.size).toBe(TABLES.length);
    expect(songFor('unknown-table')).toBe(SONGS['wizards-tower']);
  });

  for (const [id, s] of Object.entries(SONGS)) {
    it(`${s.title} (${id}) is well formed`, () => {
      const steps = s.beatsPerBar * 4;
      expect(s.progression.length).toBeGreaterThan(0);
      expect(s.bass).toHaveLength(steps);
      expect(s.arp).toHaveLength(steps);
      // one lead note per 8th across the whole progression
      expect(s.lead).toHaveLength(s.progression.length * s.beatsPerBar * 2);
      for (const list of [s.kick, s.snare, s.hat, s.stabs ?? []]) for (const st of list) expect(st >= 0 && st < steps).toBe(true);
      expect(s.bpm).toBeGreaterThan(40);
      expect(s.bpmMultiball).toBeGreaterThanOrEqual(s.bpm);
      // everything stays in a sensible pitch range (MIDI 24..100)
      for (const c of s.progression) {
        for (const tone of c.tones) {
          const n = s.key + c.root + 12 + tone;
          expect(n).toBeGreaterThan(24);
          expect(n).toBeLessThan(100);
        }
      }
      for (const n of s.lead) if (n !== null) expect(s.key + 12 + n).toBeLessThan(100);
    });
  }
});
