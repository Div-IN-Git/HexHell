export const RESOURCES = ['wood', 'clay', 'wheat', 'iron', 'fleece', 'copper', 'coal'] as const;
export type Resource = (typeof RESOURCES)[number];
export type Terrain = 'forest' | 'hills' | 'mountains' | 'fields' | 'pasture' | 'copperfield' | 'coalfield' | 'desert' | 'water';
export type Hand = Record<Resource, number>;
export type Cost = Partial<Hand>;

export interface Tile { id: number; q: number; r: number; x: number; y: number; terrain: Terrain; number: number | null; island: number | null; vertices: number[]; edges: number[] }
export interface Vertex { id: number; x: number; y: number; tiles: number[]; edges: number[]; neighbors: number[] }
export interface Edge { id: number; a: number; b: number; tiles: number[] }
export interface Harbour { edge: number; resource: Resource | null } // null = any resource at 3:1
export interface Board { tiles: Tile[]; vertices: Vertex[]; edges: Edge[]; harbours: Harbour[] }

export interface Building { seat: number; kind: 'settlement' | 'city' | 'capital' | 'airfield'; hits?: number }
export const DEV_CARDS = ['guard', 'road', 'bounty', 'embargo', 'builder', 'monument'] as const;
export type DevCard = (typeof DEV_CARDS)[number];
/** `fresh` cards were bought this turn and cannot be played yet. */
export interface Player { seat: number; name: string; colour?: number; hand: Hand; dev: DevCard[]; fresh: DevCard[]; guards: number; missiles: number; tokens?: number }
export interface Offer { id: number; from: number; give: Cost; want: Cost; declined: number[] }

/** Per-seat arrays are indexed by seat. */
export interface Stats { rolls: { seat: number; total: number }[]; harvested: number[]; expected: number[]; robbed: number[]; blocked: number[] }

export type Phase = 'order' | 'setup' | 'roll' | 'discard' | 'blocker' | 'main' | 'over';

export interface GameState {
  version: number;
  ruleset: string;
  /** Dev cards are bought with tokens from blocker hits instead of resources. */
  devTokens?: boolean;
  board: Board;
  players: Player[];
  bank: Hand;
  buildings: Record<number, Building>; // by vertex id
  roads: Record<number, number>; // edge id -> seat
  ships: Record<number, number>; // edge id -> seat
  blocker: number; // tile id
  phase: Phase;
  turn: number; // seat that owns the turn
  turnNumber: number;
  /** Seats from first to last, set by the opening rolls. Missing in matches saved before them. */
  order?: number[];
  /** Opening rolls: each seat's totals (more than one after a tie) and who still has to roll. */
  opening?: { rolls: number[][]; waiting: number[] };
  setupStep: number;
  setupVertex: number | null; // set while the setup road is pending
  dice: [number, number] | null;
  pendingDiscards: Record<number, number>; // seat -> cards to discard
  offers: Offer[];
  offersThisTurn: number;
  nextOfferId: number;
  longestRoad: { seat: number; length: number } | null;
  winner: number | null;
  deck: DevCard[];
  devPlayed: boolean;
  launched: boolean;
  admin?: number; // seat building for free; only local matches set it
  freeRoads: number;
  returnPhase: 'roll' | 'main';
  strongestWatch: { seat: number; count: number } | null;
  stats?: Stats; // missing in matches saved before stats existed
}

export type Command =
  | { type: 'placeSetupSettlement'; vertex: number }
  | { type: 'placeSetupRoad'; edge: number }
  | { type: 'roll' }
  | { type: 'discard'; cards: Cost }
  | { type: 'moveBlocker'; tile: number; victim: number | null; discard?: Resource }
  | { type: 'buildRoad'; edge: number }
  | { type: 'buildSettlement'; vertex: number }
  | { type: 'buildCity'; vertex: number }
  | { type: 'buildShip'; edge: number }
  | { type: 'buildCapital'; vertex: number }
  | { type: 'bankTrade'; give: Resource; get: Resource; count?: number }
  | { type: 'offerTrade'; give: Cost; want: Cost }
  | { type: 'respondTrade'; offerId: number; accept: boolean }
  | { type: 'cancelTrade'; offerId: number }
  | { type: 'endTurn' }
  | { type: 'buyDev' }
  | { type: 'buildAirfield' | 'launchMissile' | 'repair'; vertex: number }
  | { type: 'buildMissile' }
  | { type: 'playDev'; card: DevCard; picks?: Resource[]; vertex?: number };

/** `secret` is only shown to the seats listed; everyone else sees `text`. */
export interface Gain { seat: number; cards: Cost }
export interface GameEvent { text: string; gains?: Gain[]; secret?: { seats: number[]; text: string; gains?: Gain[] } }

/** Returns an integer in [0, max). The server supplies a cryptographic source. */
export type Rng = (max: number) => number;
