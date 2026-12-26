import { rmSync } from 'node:fs';
import { Client, type Room } from '@colyseus/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupVertices, type PlayerView } from '../packages/rules';

process.env.PORT = '2599';
process.env.DATA_DIR = 'data-test';
const url = 'ws://localhost:2599';
const code = 'TEST23';
let server: { gracefullyShutdown(exit?: boolean): Promise<unknown> };

interface Seat { room: Room; view?: PlayerView; problems: string[] }
async function join(token: string, name: string, room_ = code): Promise<Seat> {
  const room = await new Client(url).joinOrCreate('match', { code: room_, name, token });
  room.reconnection.enabled = false;
  const seat: Seat = { room, problems: [] };
  room.onMessage('lobby', () => {});
  room.onMessage('view', (m: { view: PlayerView }) => (seat.view = m.view));
  room.onMessage('problem', (m: string) => seat.problems.push(m));
  return seat;
}
const until = async (ready: () => unknown) => {
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((r) => setTimeout(r, 25));
  expect(ready()).toBeTruthy();
};

beforeAll(async () => {
  rmSync('data-test', { recursive: true, force: true });
  server = (await import('../apps/server/main')).server;
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  rmSync('data-test', { recursive: true, force: true });
});

describe('online match', () => {
  it('validates commands, hides hands and lets a player rejoin', async () => {
    const a = await join('a'.repeat(32), 'Asha');
    const b = await join('b'.repeat(32), 'Ben');
    a.room.send('start', { bots: 0 });
    await until(() => a.view && b.view);
    expect(a.view!.players[1].hand).toBeNull();

    // Opening rolls, repeated until there is no tie.
    for (let id = 100; a.view!.phase === 'order'; id++) {
      const { turn, version } = a.view!;
      [a, b][turn].room.send('cmd', { id: String(id), version, command: { type: 'roll' } });
      await until(() => a.view!.version > version && b.view!.version > version);
    }
    const first = a.view!.turn;
    const [lead, other] = first === 0 ? [a, b] : [b, a];
    const version = a.view!.version;

    const spot = setupVertices(a.view!)[0];
    other.room.send('cmd', { id: '1', version, command: { type: 'placeSetupSettlement', vertex: spot } });
    await until(() => other.problems.length);
    expect(other.problems[0]).toBe('It is not your turn');

    lead.room.send('cmd', { id: '2', version, command: { type: 'placeSetupSettlement', vertex: spot } });
    await until(() => b.view!.buildings[spot]);

    await a.room.leave();
    await expect(join('c'.repeat(32), 'Stranger')).rejects.toThrow(/already started/);
    const back = await join('a'.repeat(32), 'Asha');
    await until(() => back.view);
    expect(back.view!.you).toBe(0);
    expect(back.view!.buildings[spot]).toEqual({ seat: first, kind: 'settlement' });
    await back.room.leave();
    await b.room.leave();

    // Everyone left, so the room is gone. A new one must restore the saved match.
    await new Promise((r) => setTimeout(r, 500));
    const later = await join('b'.repeat(32), 'Ben');
    await until(() => later.view);
    expect(later.view!.buildings[spot]).toBeDefined();
    await later.room.leave();
  }, 30_000);

  it('keeps one room when a player rejoins a full table', async () => {
    const tokens = ['d', 'e', 'f', 'g'].map((c) => c.repeat(32));
    const table: Seat[] = [];
    for (const [i, token] of tokens.entries()) table.push(await join(token, `P${i + 1}`, 'FULL23'));
    table[0].room.send('start', { bots: 0 });
    await until(() => table.every((s) => s.view));

    // Player 4 comes back while the old connection is still open.
    const back = await join(tokens[3], 'P4', 'FULL23');
    await until(() => back.view);
    expect(back.room.roomId).toBe(table[0].room.roomId);

    const players = [table[0], table[1], table[2], back];
    const { turn, version } = back.view!;
    players[turn].room.send('cmd', { id: 'r1', version, command: { type: 'roll' } });
    await until(() => players.every((s) => s.view!.version > version));
    expect(new Set(players.map((s) => JSON.stringify(s.view!.dice))).size).toBe(1);
    await Promise.all(players.map((s) => s.room.leave()));
  }, 30_000);
});
