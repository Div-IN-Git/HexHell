import { describe, expect, it } from 'vitest';
import { apply, createGame, seededRng, setupEdges, setupVertices, type GameState, type Rng } from '../packages/rules';

/** Dice that land on the given faces. */
const faces = (...values: number[]): Rng => () => values.shift()! - 1;
const start = (n: number) => createGame(['A', 'B', 'C', 'D'].slice(0, n), seededRng(1));
/** The player whose turn it is makes a roll. */
function roll(s: GameState, a: number, b: number): GameState {
  const result = apply(s, s.turn, { type: 'roll' }, faces(a, b));
  if (!result.ok) throw new Error(result.error);
  return result.state;
}
function place(s: GameState): GameState {
  const rng = seededRng(2);
  const first = apply(s, s.turn, { type: 'placeSetupSettlement', vertex: setupVertices(s)[0] }, rng);
  if (!first.ok) throw new Error(first.error);
  const second = apply(first.state, s.turn, { type: 'placeSetupRoad', edge: setupEdges(first.state)[0] }, rng);
  if (!second.ok) throw new Error(second.error);
  return second.state;
}

describe('opening rolls', () => {
  it('orders players from highest to lowest and uses that order for setup and turns', () => {
    let s = start(3);
    s = roll(roll(roll(s, 1, 2), 6, 6), 3, 3);
    expect([s.phase, s.order, s.turn]).toEqual(['setup', [1, 2, 0], 1]);
    const setup: number[] = [];
    while (s.phase === 'setup') {
      setup.push(s.turn);
      s = place(s);
    }
    expect(setup).toEqual([1, 2, 0, 0, 2, 1]);
    const turns: number[] = [];
    for (let i = 0; i < 4; i++) {
      turns.push(s.turn);
      const result = apply({ ...s, phase: 'main' }, s.turn, { type: 'endTurn' }, seededRng(3));
      if (!result.ok) throw new Error(result.error);
      s = result.state;
    }
    expect(turns).toEqual([1, 2, 0, 1]);
  });

  it('makes only the tied players roll again, and they stay between the others', () => {
    let s = start(4);
    s = roll(roll(roll(roll(s, 3, 3), 6, 6), 2, 4), 1, 1); // A and C tie on 6
    expect([s.phase, s.turn, s.opening!.waiting]).toEqual(['order', 0, [0, 2]]);
    expect(apply(s, 1, { type: 'roll' }, faces(1, 1)).ok).toBe(false);
    s = roll(roll(s, 1, 1), 1, 1); // tied again
    expect(s.opening!.waiting).toEqual([0, 2]);
    s = roll(roll(s, 1, 2), 6, 5);
    // C beats A, but B's 12 and D's 2 are not overtaken by the re-rolls.
    expect(s.order).toEqual([1, 2, 0, 3]);
  });

  it('settles two separate ties in one extra round', () => {
    let s = start(4);
    s = roll(roll(roll(roll(s, 4, 4), 1, 1), 4, 4), 1, 1);
    expect(s.opening!.waiting).toEqual([0, 1, 2, 3]);
    s = roll(roll(roll(roll(s, 1, 1), 6, 6), 6, 6), 1, 2);
    expect(s.order).toEqual([2, 0, 1, 3]);
  });
});
