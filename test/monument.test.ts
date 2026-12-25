import { describe, expect, it } from 'vitest';
import { createGame, seededRng, viewFor } from '../packages/rules';

describe('monument', () => {
  it('adds a point only the owner can see until the match ends', () => {
    const s = createGame(['A', 'B'], seededRng(1));
    s.buildings[s.board.tiles.find((t) => t.island === 0)!.vertices[0]] = { seat: 0, kind: 'city' };
    s.players[0].fresh = ['monument'];
    expect(viewFor(s, 0).players[0].points).toBe(3);
    expect(viewFor(s, 1).players[0].points).toBe(2);
    expect(viewFor(s, 1).players[0].fresh).toEqual([]);
    s.phase = 'over';
    expect(viewFor(s, 1).players[0].points).toBe(3);
  });
});
