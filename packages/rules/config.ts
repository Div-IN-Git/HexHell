import type { Cost, Resource, Terrain } from './types';

export const RULESET = 'isles-5';
export const COSTS = {
  road: { wood: 1, clay: 1 },
  settlement: { wood: 1, clay: 1, wheat: 1, fleece: 1 },
  city: { wheat: 2, iron: 2, coal: 1, copper: 1 },
  ship: { wood: 1, fleece: 1 },
  capital: { copper: 2, coal: 2, wheat: 2 },
  dev: { wheat: 1, iron: 1, fleece: 1 },
  airfield: { iron: 2, coal: 1, copper: 1, clay: 1 },
  missile: { iron: 2, coal: 2, copper: 1 },
} satisfies Record<string, Cost>;
export const LIMITS = { road: 15, settlement: 5, city: 4, ship: 15, capital: 1, airfield: 2 };
export const HITS = { settlement: 1, city: 1, capital: 2, airfield: 2 };
export const REPAIR_COSTS = {
  settlement: { wood: 1, clay: 1 },
  city: { wheat: 1, iron: 1, coal: 1 },
  capital: { wheat: 1, coal: 1, copper: 1 },
  airfield: { iron: 1, coal: 1 },
} satisfies Record<string, Cost>;
/** Dev token matches: tokens needed for one development card. */
export const TOKENS_PER_DEV = 3;
export const WIN_POINTS = 12;
export const BANK_PER_RESOURCE = 19;
export const HAND_LIMIT = 9;
export const LONGEST_ROAD_MIN = 5;
export const LONGEST_ROAD_POINTS = 2;
export const MAX_OFFERS_PER_TURN = 3;
export const TERRAIN_RESOURCE: Record<Terrain, Resource | null> = {
  forest: 'wood', hills: 'clay', mountains: 'iron', fields: 'wheat', pasture: 'fleece', copperfield: 'copper', coalfield: 'coal', desert: null, water: null,
};
/** What players read; the brief's Fleece is shown as wool. */
export const RESOURCE_NAME: Record<Resource, string> = { wood: 'wood', clay: 'clay', wheat: 'wheat', iron: 'iron', fleece: 'wool', copper: 'copper', coal: 'coal' };
export const MAP_SIZES = ['small', 'medium', 'large', 'xlarge', 'jumbo'] as const;
export type MapSize = (typeof MAP_SIZES)[number];
export const MAP_SIZE_NAME: Record<MapSize, string> = { small: 'Small', medium: 'Medium', large: 'Large', xlarge: 'Extra large', jumbo: 'Jumbo' };
export const isMapSize = (s: unknown): s is MapSize => (MAP_SIZES as readonly unknown[]).includes(s);

interface MapSpec {
  /** Land tiles on each kind of island, by terrain. */
  main: [Terrain, number][];
  isles: [Terrain, number][];
  /** How many harbours of each resource, and how many 3:1 ones. */
  harbours: { each: number; any: number };
}
type Counts = [forest: number, hills: number, fields: number, pasture: number, mountains: number, copper: number, coal: number, desert: number];
const terrain = (...n: Counts): [Terrain, number][] =>
  (['forest', 'hills', 'fields', 'pasture', 'mountains', 'copperfield', 'coalfield', 'desert'] as const).map((t, i) => [t, n[i]]);

export const MAPS: Record<MapSize, MapSpec> = {
  // 10 + 6 = 16 land tiles
  small: { main: terrain(2, 2, 1, 1, 1, 1, 1, 1), isles: terrain(0, 0, 1, 1, 1, 2, 1, 0), harbours: { each: 1, any: 0 } },
  // 19 + 12 = 31
  medium: { main: terrain(3, 3, 3, 3, 2, 2, 2, 1), isles: terrain(1, 1, 1, 1, 2, 3, 3, 0), harbours: { each: 1, any: 3 } },
  // 37 + 27 = 64
  large: { main: terrain(6, 6, 6, 6, 4, 4, 3, 2), isles: terrain(2, 2, 2, 2, 5, 7, 7, 0), harbours: { each: 1, any: 6 } },
  // 61 + 36 = 97
  xlarge: { main: terrain(10, 10, 10, 10, 6, 6, 6, 3), isles: terrain(3, 3, 3, 3, 6, 9, 9, 0), harbours: { each: 2, any: 4 } },
  // 91 + 36 = 127
  jumbo: { main: terrain(15, 15, 15, 15, 9, 9, 9, 4), isles: terrain(3, 3, 3, 3, 6, 9, 9, 0), harbours: { each: 3, any: 1 } },
};
/** Number tokens in the medium set; other sizes repeat or thin these out. */
export const MAIN_NUMBERS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
export const ISLE_NUMBERS = [3, 4, 4, 5, 5, 6, 8, 9, 9, 10, 10, 11];

export const PLAYER_COLOURS = [
  ['red', 0xd64541], ['blue', 0x2f6fd6], ['cream', 0xf3ecd8], ['orange', 0xf08c1a], ['green', 0x2e9a55], ['brown', 0x8b5a2b],
  ['purple', 0x8e44ad], ['teal', 0x17a5a5], ['pink', 0xe25fa0], ['yellow', 0xe6c229], ['navy', 0x1f3570], ['lime', 0x7cc627],
] as const;
/** Colours handed out to anyone who has not chosen one, and to bots. */
const COLOUR_ORDER = [0, 1, 3, 6, 4, 7, 8, 9, 2, 5, 10, 11];
const isColour = (c: unknown): c is number => Number.isInteger(c) && (c as number) >= 0 && (c as number) < PLAYER_COLOURS.length;

/** One different colour per seat. Choices come first, in seat order; the rest are filled in. */
export function assignColours(wanted: unknown[]): number[] {
  const taken = new Set<number>();
  const chosen = wanted.map((c) => (isColour(c) && !taken.has(c) ? (taken.add(c), c) : null));
  return chosen.map((c) => {
    const colour = c ?? COLOUR_ORDER.find((o) => !taken.has(o))!;
    taken.add(colour);
    return colour;
  });
}
/** Matches saved before colour choice have none, so fall back to the seat's default. */
export const colourOf = (players: { colour?: number }[], seat: number): number => players[seat]?.colour ?? COLOUR_ORDER[seat];
export const cssColour = (colour: number) => `#${PLAYER_COLOURS[colour][1].toString(16).padStart(6, '0')}`;
