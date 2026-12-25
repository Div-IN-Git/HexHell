import { apply, botCommand, createGame, seededRng, viewFor, type Command, type GameState } from '../../packages/rules';

/** Plays one bot-only game. `check` runs after every accepted command. */
export function playGame(seed: number, players: number, check?: (s: GameState) => void) {
  const rng = seededRng(seed);
  let state = createGame(Array.from({ length: players }, (_, i) => `Bot ${i + 1}`), rng);
  let commands = 0;
  while (state.phase !== 'over' && state.turnNumber < 1000) {
    let acted: Command | null = null;
    for (let i = 0; i < players && !acted; i++) {
      const seat = (state.turn + 1 + i) % players; // others answer offers and discard first
      acted = botCommand(viewFor(state, seat));
      if (!acted) continue;
      const result = apply(state, seat, acted, rng);
      if (!result.ok) throw new Error(`seed ${seed}: ${acted.type} rejected: ${result.error}`);
      state = result.state;
      commands++;
      check?.(state);
    }
    if (!acted) throw new Error(`seed ${seed}: game is stuck in ${state.phase}`);
  }
  return { state, commands };
}
