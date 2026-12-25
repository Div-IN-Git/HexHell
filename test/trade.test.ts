import { describe, expect, it } from 'vitest';
import { apply, createGame, seededRng, type GameState } from '../packages/rules';

const rng = seededRng(1);
const ready = (): GameState => {
  const state = createGame(['A', 'B'], rng);
  state.phase = 'main';
  state.players[0].hand.wood = 9;
  return state;
};

describe('trading', () => {
  it('trades several cards with the bank at once', () => {
    const result = apply(ready(), 0, { type: 'bankTrade', give: 'wood', get: 'clay', count: 2 }, rng);
    expect(result.ok && [result.state.players[0].hand.wood, result.state.players[0].hand.clay]).toEqual([1, 2]);
  });
  it('rejects a bank trade it cannot pay for or with a bad amount', () => {
    for (const count of [3, 0, -1, 1.5]) expect(apply(ready(), 0, { type: 'bankTrade', give: 'wood', get: 'clay', count }, rng).ok).toBe(false);
  });
  it('accepts an uneven player offer', () => {
    const state = ready();
    state.players[1].hand.iron = 1;
    const offered = apply(state, 0, { type: 'offerTrade', give: { wood: 3 }, want: { iron: 1 } }, rng);
    if (!offered.ok) throw new Error(offered.error);
    const done = apply(offered.state, 1, { type: 'respondTrade', offerId: 1, accept: true }, rng);
    expect(done.ok && [done.state.players[0].hand.iron, done.state.players[1].hand.wood]).toEqual([1, 3]);
  });
});
