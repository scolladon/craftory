import type { Project } from './registry.ts';

// In tokens.
export type Caps = { readonly item: number; readonly system: number };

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

export const capsFrom = (entries: readonly string[]): Partial<Caps> =>
  Object.fromEntries(
    entries.map((entry) =>
      entry.startsWith(ITEM_ENTRY)
        ? ['item', tokensFrom(entry.slice(ITEM_ENTRY.length))]
        : ['system', tokensFrom(entry.slice(SYSTEM_ENTRY.length))],
    ),
  );

// A project written before there were caps has none.
export const capEntriesOf = ({
  item,
  system,
}: Partial<Caps> = {}): readonly string[] => [
  ...(item === undefined ? [] : [`${ITEM_ENTRY}${item}`]),
  ...(system === undefined ? [] : [`${SYSTEM_ENTRY}${system}`]),
];

export const widenedCaps = (
  {
    item: heldItem = NOT_HELD,
    system: heldSystem = NOT_HELD,
  }: Partial<Caps> = {},
  { item = NOT_HELD, system = NOT_HELD }: Partial<Caps> = {},
): readonly string[] =>
  capEntriesOf({
    ...(item > heldItem ? { item } : {}),
    ...(system > heldSystem ? { system } : {}),
  });

export const capsOf = ({ name, caps = {} }: Project): Caps => {
  const { item, system } = caps;
  if (item !== undefined && system !== undefined) return { item, system };
  const missing = [
    ...(item === undefined ? ['no item-cap'] : []),
    ...(system === undefined ? ['no system-cap'] : []),
  ].join(' and ');
  throw new Error(
    `${name} has ${missing}: craftory policy ${ITEM_ENTRY}<tokens> ${SYSTEM_ENTRY}<tokens> sets them`,
  );
};
