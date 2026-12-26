import { Client, type Room } from '@colyseus/sdk';
import {
  apply, botCommand, createGame, eventsFor, gainsFor, seededRng, viewFor, type Command, type Gain, type GameEvent, type GameState, type MapSize, type PlayerView,
} from '../../packages/rules';

export interface Update { view: PlayerView; log: string[]; gains?: Gain[]; secondsLeft?: number; handover?: boolean }
export interface Session {
  send(command: Command): void;
  reveal?(): void;
  toggleAdmin?(): void; // local matches only
  close(): void;
}
export interface Handlers { update(u: Update): void; problem(message: string): void; clock?(secondsLeft: number): void }

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Runs the whole game in this browser: bots and pass-and-play. */
export function localSession(humans: number, bots: number, on: Handlers, colours: number[] = [], devTokens = false, mapSize: MapSize = 'medium'): Session {
  const rng = seededRng(crypto.getRandomValues(new Uint32Array(1))[0]);
  const names = [
    ...Array.from({ length: humans }, (_, i) => (humans === 1 ? 'You' : `Player ${i + 1}`)),
    ...Array.from({ length: bots }, (_, i) => `Bot ${i + 1}`),
  ];
  let state: GameState = createGame(names, rng, colours, devTokens, mapSize);
  let viewer = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** The human who has to act now, if any. */
  const waitingHuman = (): number | null => {
    const order = [state.turn, ...state.players.map((p) => p.seat)];
    for (const seat of order) {
      if (seat >= humans) continue;
      if (state.phase === 'discard') {
        if (state.pendingDiscards[seat]) return seat;
      } else if (seat === state.turn && !state.offers.length) return seat;
      else if (state.offers.some((o) => o.from !== seat && !o.declined.includes(seat))) return seat;
    }
    return null;
  };

  const publish = (events: GameEvent[]) => {
    const audience = humans === 1 ? 0 : -1; // pass-and-play shows only public information
    const next = waitingHuman();
    // Nothing is hidden during the opening rolls, so there is no hand-over screen then.
    const handover = humans > 1 && state.phase !== 'order' && next !== null && next !== viewer;
    if (next !== null) viewer = next;
    on.update({ view: viewFor(state, viewer), log: eventsFor(events, audience), gains: gainsFor(events, audience), handover });
  };

  const perform = (seat: number, command: Command): boolean => {
    const result = apply(state, seat, command, rng);
    if (!result.ok) {
      if (seat < humans) on.problem(result.error);
      return false;
    }
    state = result.state;
    publish(result.events);
    schedule(command.type === 'roll' ? 1600 : 600);
    return true;
  };

  function schedule(delay = 600) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (let i = 0; i < state.players.length; i++) {
        const seat = (state.turn + 1 + i) % state.players.length;
        if (seat < humans) continue;
        const command = botCommand(viewFor(state, seat));
        if (command && perform(seat, command)) return;
      }
    }, delay);
  }

  queueMicrotask(() => {
    publish([{ text: 'The match has started' }]);
    schedule();
  });
  return {
    send: (command) => void perform(viewer, command),
    reveal: () => on.update({ view: viewFor(state, viewer), log: [] }),
    toggleAdmin: () => {
      state = { ...state, admin: state.admin === viewer ? undefined : viewer };
      publish([{ text: `Admin mode ${state.admin === undefined ? 'off' : 'on'}` }]);
      schedule();
    },
    close: () => clearTimeout(timer),
  };
}

export interface Lobby { code: string; you: number; names: string[]; colours: number[]; devTokens: boolean; mapSize: MapSize }
export interface OnlineSession extends Session { start(bots: number): void; recolour(colour: number): void }

/** Sends intents to the server and draws whatever it answers. Rejoins after a dropped connection. */
export function onlineSession(url: string, code: string, name: string, colour: number, devTokens: boolean, mapSize: MapSize, on: Handlers & { lobby(l: Lobby): void }): OnlineSession {
  const key = `archipelago:${code}`;
  let token = sessionStorage.getItem(key);
  if (!token) sessionStorage.setItem(key, (token = randomId()));
  let room: Room | undefined;
  let version = 0;
  /** What this screen is showing, so the server can tell when it has fallen behind. */
  let shown: number | 'lobby' | null = null;
  let live = false;
  let closed = false;
  let retries = 0;
  let attempt = 0; // messages from an abandoned connection are ignored
  let heard = Date.now();
  let beat = Date.now();

  const connect = async () => {
    if (closed) return;
    const mine = ++attempt;
    const current = () => !closed && mine === attempt;
    try {
      const joined = await new Client(url).joinOrCreate('match', { code, name, token, colour, devTokens, mapSize });
      if (!current()) return void joined.leave(); // left the room while still joining
      room = joined;
      room.reconnection.enabled = false;
      retries = 0;
      live = true;
      shown = null;
      heard = Date.now();
      room.onMessage('lobby', (l: Lobby) => {
        if (!current()) return;
        heard = Date.now();
        shown = 'lobby';
        on.lobby(l);
      });
      room.onMessage('view', (u: Update) => {
        if (!current()) return;
        heard = Date.now();
        if (u.view.version === shown && !u.log.length) return void (u.secondsLeft !== undefined && on.clock?.(u.secondsLeft));
        version = shown = u.view.version;
        on.update(u);
      });
      room.onMessage('pong', (p: { secondsLeft?: number }) => {
        if (!current()) return;
        heard = Date.now();
        if (p.secondsLeft !== undefined) on.clock?.(p.secondsLeft);
      });
      room.onMessage('problem', (m: string) => current() && on.problem(m));
      room.onLeave((leaveCode) => {
        if (!current()) return;
        if (leaveCode === 4000) {
          close();
          return on.problem('This match was opened somewhere else, so this window stopped updating');
        }
        rejoin();
      });
    } catch (error) {
      if (!current()) return;
      on.problem(error instanceof Error && error.message ? error.message : 'Cannot reach the server');
      if (++retries < 30) setTimeout(connect, 2000);
    }
  };

  /** Drops this connection, which may be dead without knowing it, and joins again. */
  function rejoin() {
    live = false;
    attempt++;
    void room?.leave();
    on.problem('Connection lost, reconnecting…');
    setTimeout(connect, 2000);
  }

  // A connection can die silently (changing networks, a sleeping phone), so keep asking.
  const sync = () => room?.send('sync', { version: shown });
  const heartbeat = setInterval(() => {
    const now = Date.now();
    if (now - beat > 10_000) heard = now; // this tab was asleep: ask before giving up
    beat = now;
    if (!live) return;
    if (now - heard > 12_000) return rejoin();
    sync();
  }, 4000);
  const wake = () => { if (live && !document.hidden) sync(); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', wake);

  function close() {
    closed = true;
    live = false;
    clearInterval(heartbeat);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', wake);
    void room?.leave();
  }
  void connect();

  return {
    send: (command) => {
      if (!live) return on.problem('Reconnecting, try again in a moment');
      room?.send('cmd', { id: randomId(), version, command });
    },
    start: (bots) => room?.send('start', { bots }),
    recolour: (next) => {
      colour = next; // also used if the connection drops and we join again
      room?.send('colour', { colour: next });
    },
    close,
  };
}
