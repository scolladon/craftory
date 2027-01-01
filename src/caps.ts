import type { Project } from './registry.ts';

// A word, not a number: JSON writes an infinite number as null.
export const INFINITE = 'infinite';

// In tokens.
export type Cap = number | typeof INFINITE;
export type Caps = { readonly item: Cap; readonly system: Cap };

const NO_CAP: Caps = { item: INFINITE, system: INFINITE };

const ITEM_ENTRY = 'item-cap=';
const SYSTEM_ENTRY = 'system-cap=';
const TOKENS = /^[1-9]\d{0,14}$/;
const NOT_HELD = 0;

export const isCapEntry = (entry: string): boolean =>
  entry.startsWith(ITEM_ENTRY) || entry.startsWith(SYSTEM_ENTRY);

export const tokensFrom = (text: string): number => {
  if (!TOKENS.test(text)) throw new Error(`not a number of tokens: ${text}`);
  return Number(text);
};

const capFrom = (text: string): Cap =>
  text === INFINITE ? text : tokensFrom(text);

export const capsFrom = (entries: readonly string[]): Partial<Caps> =>
  Object.fromEntries(
    entries.map((entry) =>
      entry.startsWith(ITEM_ENTRY)
        ? ['item', capFrom(entry.slice(ITEM_ENTRY.length))]
        : ['system', capFrom(entry.slice(SYSTEM_ENTRY.length))],
    ),
  );

// A record can hold a null, a word or a number too large that craftory did not write:
// no cap is set there.
const isCap = (cap: Cap | undefined): cap is Cap =>
  cap === INFINITE || Number.isFinite(cap);

// For a comparison only. What is not a cap limits to nothing: it never reads as an infinite one.
export const limitOf = (cap: Cap | undefined): number => {
  if (cap === INFINITE) return Number.POSITIVE_INFINITY;
  return isCap(cap) ? cap : NOT_HELD;
};

export const shownCap = (cap: Cap): string =>
  cap === INFINITE ? 'no cap' : `cap ${cap} tokens`;

// A project written before there were caps has none.
export const capEntriesOf = ({
  item,
  system,
}: Partial<Caps> = {}): readonly string[] => [
  ...(item === undefined ? [] : [`${ITEM_ENTRY}${item}`]),
  ...(system === undefined ? [] : [`${SYSTEM_ENTRY}${system}`]),
];

// As if each cap had been typed: what reads the entries sees no flag.
export const withNoCap = (entries: readonly string[]): readonly string[] => {
  const limit = entries.find(isCapEntry);
  if (limit !== undefined)
    throw new Error(
      `--no-cap sets every cap to infinite: give the order without ${limit}`,
    );
  return [...entries, ...capEntriesOf(NO_CAP)];
};

export const widenedCaps = (
  held: Partial<Caps> = {},
  { item, system }: Partial<Caps> = {},
): readonly string[] => [
  ...(limitOf(item) > limitOf(held.item) ? [`${ITEM_ENTRY}${item}`] : []),
  ...(limitOf(system) > limitOf(held.system)
    ? [`${SYSTEM_ENTRY}${system}`]
    : []),
];

export const capsOf = ({ name, caps = {} }: Project): Caps => {
  const { item, system } = caps;
  if (isCap(item) && isCap(system)) return { item, system };
  const missing = [
    ...(isCap(item) ? [] : ['no item-cap']),
    ...(isCap(system) ? [] : ['no system-cap']),
  ].join(' and ');
  throw new Error(
    `${name} has ${missing}: craftory policy ${ITEM_ENTRY}<tokens> ${SYSTEM_ENTRY}<tokens> sets them`,
  );
};
