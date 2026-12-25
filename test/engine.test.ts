import { describe, expect, it } from 'vitest';
import {
  apply, createGame, emptyHand, isFair, points, setupVertices, shipSpots, roadSpots, isCrossing, roadLength, seededRng, viewFor, RESOURCES, BANK_PER_RESOURCE, type GameState,
} from '../packages/rules';
import { playGame } from '../tools/sim/play';

const game = () => createGame(['A', 'B'], seededRng(1));
const inMain = (): GameState => ({ ...game(), phase: 'main' });

function assertInvariants(s: GameState) {
  for (const r of RESOURCES) {
    const held = s.players.reduce((n, p) => n + p.hand[r], 0);
    expect(s.bank[r] + held).toBe(BANK_PER_RESOURCE);
    expect(s.bank[r]).toBeGreaterThanOrEqual(0);
    for (const p of s.players) expect(p.hand[r]).toBeGreaterThanOrEqual(0);
  }
  for (const v of Object.keys(s.buildings)) {
    for (const n of s.board.vertices[Number(v)].neighbors) expect(s.buildings[n]).toBeUndefined();
  }
}

describe('board', () => {
  it('has standard geometry and passes the fairness filter', () => {
    const { board } = game();
    expect([board.tiles.length, board.tiles.filter((t) => t.island === 0).length, board.tiles.filter((t) => t.island).length, board.harbours.length]).toEqual([61, 19, 12, 10]);
    for (const island of [1, 2, 3]) expect(board.tiles.filter((t) => t.island === island)).toHaveLength(4);
    expect(isFair(board)).toBe(true);
  });
});

describe('validation', () => {
  it('rejects commands out of turn and leaves the state untouched', () => {
    const s = game();
    const result = apply(s, 1, { type: 'placeSetupSettlement', vertex: 0 }, seededRng(2));
    expect(result.ok).toBe(false);
    expect(s.buildings).toEqual({});
  });
  it('rejects building without resources', () => {
    const s = inMain();
    s.buildings[0] = { seat: 0, kind: 'settlement' };
    expect(apply(s, 0, { type: 'buildCity', vertex: 0 }, seededRng(2))).toMatchObject({ ok: false, error: 'Not enough resources' });
  });
  it('rejects negative and fractional trade amounts', () => {
    const s = inMain();
    s.players[0].hand.wood = 3;
    for (const wheat of [-1, 0.5, Number.NaN]) {
      expect(apply(s, 0, { type: 'offerTrade', give: { wood: 1 }, want: { wheat } }, seededRng(2)).ok).toBe(false);
    }
  });
  it('rejects unknown command types', () => {
    expect(apply(inMain(), 0, { type: 'cheat' } as never, seededRng(2)).ok).toBe(false);
  });
});

describe('hidden information', () => {
  it('never exposes another hand', () => {
    const s = game();
    s.players[1].hand = { ...emptyHand(), iron: 4 };
    const view = viewFor(s, 0);
    expect(view.players[1].hand).toBeNull();
    expect(view.players[1].cards).toBe(4);
  });
});

describe('longest road', () => {
  it('counts a loop once around and is cut by an enemy building', () => {
    const s = game();
    const tile = s.board.tiles.find((t) => t.q === 0 && t.r === 0)!;
    for (const e of tile.edges) s.roads[e] = 0;
    expect(roadLength(s, 0)).toBe(6);
    s.buildings[tile.vertices[0]] = { seat: 1, kind: 'settlement' };
    s.buildings[tile.vertices[3]] = { seat: 1, kind: 'settlement' };
    expect(roadLength(s, 0)).toBe(3);
  });
});

describe('sea and islands', () => {
  it('has three one-ship crossings from the main island to each small island', () => {
    const s = game();
    const links = s.board.edges.filter((e) => isCrossing(s, e.id)).map((e) =>
      [e.a, e.b].map((v) => s.board.vertices[v].tiles.map((t) => s.board.tiles[t].island).find((i) => i !== null)!).sort().join('-'));
    expect(links.sort()).toEqual(['0-1', '0-1', '0-1', '0-2', '0-2', '0-2', '0-3', '0-3', '0-3']);
  });
  it('joins road to ship to road with no building in between', () => {
    const s = inMain();
    const crossing = s.board.edges.find((e) => isCrossing(s, e.id))!;
    const landRoad = (v: number) => s.board.vertices[v].edges.find((e) => e !== crossing.id && s.board.edges[e].tiles.some((t) => s.board.tiles[t].island !== null))!;
    s.roads[landRoad(crossing.a)] = 0;
    expect(shipSpots(s, 0)).toContain(crossing.id);
    s.ships[crossing.id] = 0;
    expect(roadSpots(s, 0)).toContain(landRoad(crossing.b));
    s.roads[landRoad(crossing.b)] = 0;
    expect(roadLength(s, 0)).toBe(3);
  });
  it('gives a point for settling a small island', () => {
    const s = inMain();
    const v = s.board.tiles.find((t) => t.island === 1)!.vertices[0];
    s.buildings[v] = { seat: 0, kind: 'settlement' };
    expect(points(s, 0)).toBe(2);
  });
  it('offers no starting spot off the main island', () => {
    const s = game();
    for (const v of setupVertices(s)) expect(s.board.vertices[v].tiles.some((t) => s.board.tiles[t].island === 0)).toBe(true);
  });
});

describe('full games', () => {
  it.each([2, 3, 4])('keeps every invariant through %i-player bot games', (players) => {
    let finished = 0;
    for (let seed = 1; seed <= 15; seed++) if (playGame(seed, players, assertInvariants).state.winner !== null) finished++;
    expect(finished).toBeGreaterThan(12);
  }, 60_000);
});
