import { describe, expect, it } from 'vitest';
import { apply, createGame, HITS, seededRng, type Building, type GameState } from '../packages/rules';

const withCard = (building: Building): GameState => {
  const s = createGame(['A', 'B'], seededRng(1));
  s.phase = 'main';
  s.players[0].dev = ['builder'];
  s.buildings[0] = building;
  return s;
};
const play = (s: GameState) => apply(s, 0, { type: 'playDev', card: 'builder', vertex: 0 }, seededRng(2));

describe('builder card', () => {
  it.each(['settlement', 'city', 'capital', 'airfield'] as const)('rebuilds a broken %s for free, also before rolling', (kind) => {
    const s = withCard({ seat: 0, kind, hits: HITS[kind] });
    s.phase = 'roll';
    const result = play(s);
    if (!result.ok) throw new Error(result.error);
    expect(result.state.buildings[0]).toEqual({ seat: 0, kind });
    expect(result.state.players[0].dev).toEqual([]);
    expect(result.state.devPlayed).toBe(true);
  });

  it('is kept when the target is intact, only damaged, or not yours', () => {
    for (const building of [
      { seat: 0, kind: 'city' },
      { seat: 0, kind: 'capital', hits: 1 },
      { seat: 1, kind: 'city', hits: 1 },
    ] as const) {
      const s = withCard({ ...building });
      expect(play(s).ok).toBe(false);
      expect(s.players[0].dev).toEqual(['builder']);
    }
  });
});
