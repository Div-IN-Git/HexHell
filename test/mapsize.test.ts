import { describe, expect, it } from 'vitest';
import {
  botCommand, createGame, generateBoard, isCrossing, isFair, MAP_SIZES, pips, seededRng, setupVertices, viewFor, apply, type Board, type MapSize,
} from '../packages/rules';
import { playGame } from '../tools/sim/play';

const landCount = (b: Board) => b.tiles.filter((t) => t.island !== null).length;
const LAND: Record<MapSize, number> = { small: 16, medium: 31, large: 64, xlarge: 97, jumbo: 127 };

describe.each(MAP_SIZES)('%s map', (size) => {
  it('has the right size, fair numbers and separate reachable islands', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const board = generateBoard(seededRng(seed), size);
      expect(landCount(board)).toBe(LAND[size]);
      expect(isFair(board)).toBe(true);
      expect(board.tiles.every((t) => (t.number !== null) === (t.island !== null && t.terrain !== 'desert'))).toBe(true);
      expect(board.edges.some((e) => e.tiles.length === 2 && e.tiles.every((t) => pips(board.tiles[t].number) === 5))).toBe(false);
      // No corner touches two landmasses.
      for (const v of board.vertices) expect(new Set(v.tiles.map((t) => board.tiles[t].island).filter((i) => i !== null)).size).toBeLessThan(2);
      expect(new Set(board.harbours.map((h) => h.edge)).size).toBe(board.harbours.length);
    }
    const s = createGame(['A', 'B'], seededRng(1), [], false, size);
    const islands = new Set(s.board.tiles.map((t) => t.island).filter((i) => i !== null && i > 0));
    const linked = new Set(s.board.edges.filter((e) => isCrossing(s, e.id)).flatMap((e) => {
      const ends = [e.a, e.b].map((v) => s.board.vertices[v].tiles.map((t) => s.board.tiles[t].island).find((i) => i !== null));
      return ends.includes(0) ? ends : [];
    }));
    for (const island of islands) expect(linked).toContain(island);
  });

  it('always leaves room for eight starting settlements', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = seededRng(seed);
      const s = createGame(['A', 'B', 'C', 'D'], rng, [], false, size);
      const taken: number[] = [];
      while (taken.length < 8) {
        const open = setupVertices(s);
        expect(open.length).toBeGreaterThan(0);
        const v = open[rng(open.length)];
        s.buildings[v] = { seat: 0, kind: 'settlement' };
        taken.push(v);
      }
    }
  });

  it('can be played by bots', () => {
    let finished = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const rng = seededRng(seed);
      let state = createGame(['A', 'B', 'C', 'D'], rng, [], false, size);
      for (let n = 0; state.phase !== 'over' && n < 20000 && state.turnNumber < 600; n++) {
        let moved = false;
        for (let i = 0; i < 4 && !moved; i++) {
          const seat = (state.turn + 1 + i) % 4;
          const command = botCommand(viewFor(state, seat));
          if (!command) continue;
          const result = apply(state, seat, command, rng);
          if (!result.ok) throw new Error(result.error);
          state = result.state;
          moved = true;
        }
        expect(moved).toBe(true);
      }
      if (state.winner !== null) finished++;
    }
    console.log(size, `${finished}/6 bot games finished`);
    expect(finished).toBeGreaterThan(3);
  }, 120_000);
});

it('keeps medium as the default', () => {
  expect(landCount(createGame(['A', 'B'], seededRng(1)).board)).toBe(31);
  expect(playGame(1, 2).state.board.tiles).toHaveLength(61);
});
