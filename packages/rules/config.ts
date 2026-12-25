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
export const MAIN_TERRAIN: [Terrain, number][] = [
  ['forest', 3], ['hills', 3], ['fields', 3], ['pasture', 3], ['mountains', 2], ['copperfield', 2], ['coalfield', 2], ['desert', 1],
];
export const ISLE_TERRAIN: [Terrain, number][] = [
  ['forest', 1], ['hills', 1], ['fields', 1], ['pasture', 1], ['mountains', 2], ['copperfield', 3], ['coalfield', 3],
];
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
