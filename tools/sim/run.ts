/** Balance run: `npm run sim -- 2000 4` writes one row per game to sim-results.csv. */
import { writeFileSync } from 'node:fs';
import { points, turnOrder } from '../../packages/rules';
import { playGame } from './play';

const games = Number(process.argv[2] ?? 1000);
const players = Number(process.argv[3] ?? 4);
const rows = ['seed,players,finished,winner_seat,turns,points'];
const wins = Array<number>(players).fill(0);
let finished = 0;
let turns = 0;
for (let seed = 1; seed <= games; seed++) {
  const { state } = playGame(seed, players);
  const done = state.winner !== null;
  if (done) {
    finished++;
    turns += state.turnNumber;
    wins[turnOrder(state).indexOf(state.winner!)]++;
  }
  rows.push([seed, players, done, state.winner === null ? '' : turnOrder(state).indexOf(state.winner), state.turnNumber, state.players.map((p) => points(state, p.seat)).join('|')].join(','));
}
writeFileSync('sim-results.csv', rows.join('\n') + '\n');
console.log(`${finished}/${games} finished, average ${(turns / finished).toFixed(0)} turns`);
console.log('win % by turn position:', wins.map((w) => ((100 * w) / finished).toFixed(1)).join(' / '));
