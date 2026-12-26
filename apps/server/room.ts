import { randomInt } from 'node:crypto';
import { Room, type Client } from 'colyseus';
import {
  RULESET, apply, assignColours, botCommand, createGame, eventsFor, gainsFor, isMapSize, timeoutCommand, viewFor, type Command, type GameEvent,
} from '../../packages/rules';
import { load, save, type SavedMatch } from './store';

const TURN_MS = 90_000;
const GRACE_MS = Number(process.env.GRACE_MS ?? 120_000);
const BOT_MS = 700;
const rng = (max: number) => randomInt(max);

export const CODE = /^[A-Z0-9]{6}$/;

/** At most one live room per code, so a match can never run twice. */
const live = new Map<string, MatchRoom>();

export class MatchRoom extends Room {
  // No maxClients: Colyseus locks a full room, and joinOrCreate would then open a second
  // copy of the match for a player rejoining. onJoin limits the table to four seats.
  maxMessagesPerSecond = 10;

  private code = '';
  private match: SavedMatch = { seats: [], state: null };
  private seatOf = new Map<string, number>(); // sessionId -> seat
  private awaySince = new Map<number, number>();
  private seen = new Set<string>(); // command ids, so retries are harmless
  private turnKey = '';
  private deadline = 0;
  private holdUntil = 0; // lets the dice animation finish before bots move

  onCreate(options: { code?: unknown }) {
    if (typeof options.code !== 'string' || !CODE.test(options.code)) throw new Error('Invalid room code');
    // Refusing makes the client try again, by which time it finds the existing room.
    if (live.has(options.code)) throw new Error('Room is busy, retrying');
    this.code = options.code;
    const saved = load(this.code);
    // Matches saved under older rules cannot be resumed.
    if (saved && (!saved.state || saved.state.ruleset === RULESET)) this.match = saved;
    this.match.seats.forEach((s, i) => !s.bot && this.awaySince.set(i, Date.now()));

    this.onMessage('start', (client, data: { bots?: unknown }) => this.start(client, Number(data?.bots ?? 0)));
    this.onMessage('colour', (client, data: { colour?: unknown }) => this.recolour(client, data?.colour));
    this.onMessage('cmd', (client, data: { id?: unknown; version?: unknown; command?: Command }) => this.handle(client, data));
    this.onMessage('sync', (client, data: { version?: unknown }) => this.sync(client, data?.version));
    this.clock.setInterval(() => this.tick(), BOT_MS);
    live.set(this.code, this);
  }

  onDispose() {
    if (live.get(this.code) === this) live.delete(this.code);
  }

  /** A client's heartbeat. Anyone who has fallen behind gets the whole state again. */
  private sync(client: Client, version: unknown) {
    const seat = this.seatOf.get(client.sessionId);
    if (seat === undefined) return;
    if (version !== (this.match.state?.version ?? 'lobby')) this.sendState(client, seat, []);
    else client.send('pong', { secondsLeft: this.match.state ? this.secondsLeft() : undefined });
  }

  onJoin(client: Client, options: { name?: unknown; token?: unknown; colour?: unknown; devTokens?: unknown; mapSize?: unknown }) {
    const token = typeof options.token === 'string' && options.token.length >= 16 ? options.token : null;
    if (!token) throw new Error('Missing session token');
    let seat = this.match.seats.findIndex((s) => s.token === token);
    if (seat < 0) {
      if (this.match.state) throw new Error('This match has already started');
      if (this.match.seats.length >= 4) throw new Error('This room is full');
      const name = String(options.name ?? '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 16);
      if (!this.match.seats.length) { // the creator decides
        this.match.devTokens = options.devTokens === true;
        this.match.mapSize = isMapSize(options.mapSize) ? options.mapSize : 'medium';
      }
      seat = this.match.seats.push({ name: name || `Player ${this.match.seats.length + 1}`, token, bot: false }) - 1;
      // Earlier players keep theirs; a colour already taken is swapped for a free one.
      this.match.seats[seat].colour = assignColours([...this.match.seats.slice(0, seat).map((s) => s.colour), options.colour])[seat];
      save(this.code, this.match);
    }
    // A second tab with the same token replaces the first.
    for (const [sessionId, s] of this.seatOf) {
      if (s !== seat) continue;
      this.seatOf.delete(sessionId);
      this.clients.getById(sessionId)?.leave(4000);
    }
    this.seatOf.set(client.sessionId, seat);
    this.awaySince.delete(seat);
    this.clock.setTimeout(() => this.broadcastState([]), 50); // after the client has its handlers
  }

  onLeave(client: Client) {
    const seat = this.seatOf.get(client.sessionId);
    if (seat === undefined) return;
    this.seatOf.delete(client.sessionId);
    this.awaySince.set(seat, Date.now());
    this.broadcastState([]);
  }

  private recolour(client: Client, colour: unknown) {
    const seat = this.seatOf.get(client.sessionId);
    if (seat === undefined || this.match.state) return;
    const wanted = this.match.seats.map((s, i) => (i === seat ? colour : s.colour));
    const given = assignColours(wanted)[seat];
    if (given !== colour) return void client.send('problem', 'That colour is taken');
    this.match.seats[seat].colour = given;
    save(this.code, this.match);
    this.broadcastState([]);
  }

  private start(client: Client, bots: number) {
    if (this.match.state || this.seatOf.get(client.sessionId) !== 0) return;
    const free = 4 - this.match.seats.length;
    for (let i = 0; i < Math.min(Math.max(Math.trunc(bots) || 0, 0), free); i++) {
      this.match.seats.push({ name: `Bot ${i + 1}`, token: null, bot: true });
    }
    if (this.match.seats.length < 2) return void client.send('problem', 'Add at least one bot or wait for a player');
    this.match.state = createGame(this.match.seats.map((s) => s.name), rng, this.match.seats.map((s) => s.colour), this.match.devTokens, this.match.mapSize);
    save(this.code, this.match);
    this.broadcastState([{ text: 'The match has started' }]);
  }

  private handle(client: Client, data: { id?: unknown; version?: unknown; command?: Command }) {
    const seat = this.seatOf.get(client.sessionId);
    const state = this.match.state;
    if (seat === undefined || !state || typeof data?.id !== 'string' || typeof data.command?.type !== 'string') return;
    const key = `${seat}:${data.id}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    // Discards and trade answers arrive from several players at once, so they skip the version check.
    const shared = data.command.type === 'discard' || data.command.type === 'respondTrade';
    if (!shared && data.version !== state.version) {
      this.sendState(client, seat, []);
      return void client.send('problem', 'The board changed, try again');
    }
    const error = this.perform(seat, data.command);
    if (error) client.send('problem', error);
  }

  private perform(seat: number, command: Command): string | null {
    try {
      const result = apply(this.match.state!, seat, command, rng);
      if (!result.ok) return result.error;
      const next = { ...this.match, state: result.state };
      save(this.code, next); // persist before anyone sees it
      this.match = next;
      if (command.type === 'roll') this.holdUntil = Date.now() + 1500;
      this.broadcastState(result.events);
      return null;
    } catch (error) {
      console.error(`[${this.code}]`, command?.type, error);
      return 'Something went wrong';
    }
  }

  /** Moves bots, absent players and expired turns forward, one command per tick. */
  private tick() {
    const state = this.match.state;
    if (!state || state.phase === 'over' || this.seatOf.size === 0 || Date.now() < this.holdUntil) return;
    this.syncClock(); // a reopened match has no deadline yet, which must not count as expired
    for (let i = 0; i < state.players.length; i++) {
      const seat = (state.turn + 1 + i) % state.players.length;
      const away = this.awaySince.get(seat);
      const automated = this.match.seats[seat].bot || (away !== undefined && Date.now() - away > GRACE_MS);
      const expired = Date.now() > this.deadline;
      if (!automated && !expired) continue;
      const view = viewFor(state, seat);
      const command = automated ? botCommand(view) : timeoutCommand(view);
      if (command) return void this.perform(seat, command);
    }
  }

  /** Starts a fresh countdown whenever someone new has to act. */
  private syncClock() {
    const state = this.match.state;
    if (!state) return;
    const key = `${state.turn}:${state.turnNumber}:${state.setupStep}:${state.phase === 'discard'}`;
    if (key === this.turnKey) return;
    this.turnKey = key;
    this.deadline = Date.now() + TURN_MS;
  }

  private secondsLeft() {
    return Math.max(0, Math.round((this.deadline - Date.now()) / 1000));
  }

  private broadcastState(events: GameEvent[]) {
    this.syncClock();
    for (const client of this.clients) {
      const seat = this.seatOf.get(client.sessionId);
      if (seat !== undefined) this.sendState(client, seat, events);
    }
  }

  private sendState(client: Client, seat: number, events: GameEvent[]) {
    const state = this.match.state;
    this.syncClock();
    if (!state) client.send('lobby', { code: this.code, you: seat, names: this.match.seats.map((s) => s.name), colours: assignColours(this.match.seats.map((s) => s.colour)), devTokens: !!this.match.devTokens, mapSize: this.match.mapSize ?? 'medium' });
    else client.send('view', { view: viewFor(state, seat), log: eventsFor(events, seat), gains: gainsFor(events, seat), secondsLeft: this.secondsLeft() });
  }
}
