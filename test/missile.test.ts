import { describe, expect, it } from 'vitest';
import { createGame, seededRng, targetSpots, type Building } from '../packages/rules';

const targets = (...buildings: Building[]) => {
  const s = createGame(['A', 'B'], seededRng(1));
  buildings.forEach((b, v) => (s.buildings[v] = b));
  return targetSpots(s, 0);
};

describe('last working building', () => {
  it('cannot be broken', () => {
    expect(targets({ seat: 1, kind: 'settlement' })).toEqual([]);
    expect(targets({ seat: 1, kind: 'settlement', hits: 1 }, { seat: 1, kind: 'city' })).toEqual([]);
  });
  it('can be damaged if one hit does not break it', () => {
    expect(targets({ seat: 1, kind: 'capital' })).toEqual([0]);
    expect(targets({ seat: 1, kind: 'capital', hits: 1 })).toEqual([]);
  });
  it('does not protect a player who has two working buildings', () => {
    expect(targets({ seat: 1, kind: 'settlement' }, { seat: 1, kind: 'city' })).toEqual([0, 1]);
  });
});
