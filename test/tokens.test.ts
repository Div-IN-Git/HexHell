import { describe, expect, it } from 'vitest';
import { apply, createGame, seededRng, viewFor, botCommand, type Command, type GameState } from '../packages/rules';

/** Seat 0 is about to move the blocker to a tile where both seats have a building. */
function setup() {
  const s = createGame(['A', 'B'], seededRng(1), [], true);
  s.phase = 'blocker';
  const tile = s.board.tiles.find((t) => t.island === 0 && t.id !== s.blocker)!;
  s.buildings[tile.vertices[0]] = { seat: 0, kind: 'settlement' };
  s.buildings[tile.vertices[2]] = { seat: 1, kind: 'city' };
  return { s, tile: tile.id };
}
const run = (s: GameState, command: Command) => apply(s, 0, command, seededRng(2));

describe('dev tokens', () => {
  it('gives 1 to others and 2 to yourself for a discarded card', () => {
    const { s, tile } = setup();
    s.players[0].hand.wood = 1;
    expect(run(s, { type: 'moveBlocker', tile, victim: null }).ok).toBe(false);
    const result = run(s, { type: 'moveBlocker', tile, victim: null, discard: 'wood' });
    if (!result.ok) throw new Error(result.error);
    expect(result.state.players.map((p) => p.tokens)).toEqual([2, 1]);
    expect(result.state.players[0].hand.wood).toBe(0);
  });
  it('gives nothing for blocking yourself with an empty hand', () => {
    const { s, tile } = setup();
    const result = run(s, { type: 'moveBlocker', tile, victim: null });
    if (!result.ok) throw new Error(result.error);
    expect(result.state.players.map((p) => p.tokens)).toEqual([0, 1]);
  });
  it('sells a card for 3 tokens and not for resources', () => {
    const { s } = setup();
    s.phase = 'main';
    Object.assign(s.players[0].hand, { wheat: 1, iron: 1, fleece: 1 });
    expect(run(s, { type: 'buyDev' }).ok).toBe(false);
    s.players[0].tokens = 4;
    const result = run(s, { type: 'buyDev' });
    if (!result.ok) throw new Error(result.error);
    expect(result.state.players[0].tokens).toBe(1);
    expect(result.state.players[0].hand.wheat).toBe(1);
    expect(result.state.players[0].fresh).toHaveLength(1);
  });
  it('lets bots move the blocker legally', () => {
    const { s } = setup();
    s.players[0].hand.wood = 2;
    expect(run(s, botCommand(viewFor(s, 0))!).ok).toBe(true);
  });
});
