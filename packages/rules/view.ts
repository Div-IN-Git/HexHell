import { handSize, points } from './queries';
import type { DevCard, Gain, GameEvent, GameState, Hand } from './types';

export type PlayerView = Omit<GameState, 'players' | 'deck'> & {
  you: number;
  players: { seat: number; name: string; colour?: number; cards: number; points: number; hand: Hand | null; guards: number; missiles: number; tokens: number; devCount: number; dev: DevCard[]; fresh: DevCard[] }[];
  deckCount: number;
};

/** The only form of state that leaves the server: other players' hands are hidden. */
export function viewFor(state: GameState, seat: number): PlayerView {
  const { players, deck, ...rest } = state;
  return {
    ...rest,
    you: seat,
    deckCount: deck.length,
    players: players.map((p) => ({
      seat: p.seat, name: p.name, colour: p.colour, cards: handSize(p.hand), guards: p.guards, missiles: p.missiles, tokens: p.tokens ?? 0, devCount: p.dev.length + p.fresh.length,
      // Monuments stay hidden from others until the match ends.
      points: points(state, p.seat) + (p.seat === seat || state.phase === 'over' ? [...p.dev, ...p.fresh].filter((c) => c === 'monument').length : 0),
      dev: p.seat === seat ? [...p.dev] : [], fresh: p.seat === seat ? [...p.fresh] : [],
      hand: p.seat === seat ? { ...p.hand } : null,
    })),
  };
}

export const eventsFor = (events: GameEvent[], seat: number): string[] =>
  events.map((e) => (e.secret?.seats.includes(seat) ? e.secret.text : e.text));

export const gainsFor = (events: GameEvent[], seat: number): Gain[] =>
  events.flatMap((e) => (e.secret?.seats.includes(seat) ? e.secret.gains : e.gains) ?? []);
