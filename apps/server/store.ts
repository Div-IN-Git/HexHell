/** Saves each match to disk so it survives a restart. Swap for PostgreSQL later. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { GameState, MapSize } from '../../packages/rules';

export interface Seat { name: string; token: string | null; bot: boolean; colour?: number }
export interface SavedMatch { seats: Seat[]; state: GameState | null; devTokens?: boolean; mapSize?: MapSize }

const DIR = process.env.DATA_DIR ?? 'data';
const file = (code: string) => `${DIR}/${code}.json`;

export function load(code: string): SavedMatch | null {
  try {
    return JSON.parse(readFileSync(file(code), 'utf8')) as SavedMatch;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export function save(code: string, match: SavedMatch): void {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(`${file(code)}.tmp`, JSON.stringify(match));
  renameSync(`${file(code)}.tmp`, file(code)); // atomic: never a half-written file
}
