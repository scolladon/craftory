import type { Project } from './registry.ts';

export type AutoCompactWindow = Pick<Project, 'autoCompactWindow'>;

const PREFIX = 'auto-compact-window=';
// Claude Code passes over a window under 100000 and says nothing.
const TOKENS = /^[1-9]\d{5,14}$/;

export const isAutoCompactWindowEntry = (entry: string): boolean =>
  entry.startsWith(PREFIX);

const windowFrom = (entry: string): number => {
  const tokens = entry.slice(PREFIX.length);
  if (TOKENS.test(tokens)) return Number(tokens);
  throw new Error(`not a number of tokens of at least 100000: ${entry}`);
};

// The last entry wins, and each one is checked.
export const autoCompactWindowFrom = (
  entries: readonly string[],
): AutoCompactWindow => {
  const autoCompactWindow = entries.map(windowFrom).at(-1);
  return autoCompactWindow === undefined ? {} : { autoCompactWindow };
};

// The record is read back unchecked: it can hold a value that no entry gives.
export const autoCompactWindowOf = ({
  autoCompactWindow,
}: AutoCompactWindow): AutoCompactWindow =>
  typeof autoCompactWindow === 'number' &&
  TOKENS.test(String(autoCompactWindow))
    ? { autoCompactWindow }
    : {};

export const autoCompactWindowEntriesOf = (
  setting: AutoCompactWindow,
): readonly string[] =>
  Object.values(autoCompactWindowOf(setting)).map(
    (tokens) => `${PREFIX}${tokens}`,
  );
