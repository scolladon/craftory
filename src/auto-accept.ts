import type { Project } from './registry.ts';

// Who accepts an item with no order: the owner, one item at a time, or the project, each of them.
export type AutoAccept = 'ask' | 'always';

type Setting = Pick<Project, 'autoAccept'>;

const PREFIX = 'accept=';

export const isAutoAcceptEntry = (entry: string): boolean =>
  entry.startsWith(PREFIX);

const valueFrom = (entry: string): AutoAccept => {
  const value = entry.slice(PREFIX.length);
  if (value === 'ask' || value === 'always') return value;
  throw new Error(`not ask or always: ${entry}`);
};

// The last entry wins, and each one is checked.
export const autoAcceptFrom = (entries: readonly string[]): Setting => {
  const autoAccept = entries.map(valueFrom).at(-1);
  return autoAccept === undefined ? {} : { autoAccept };
};

// The record is read back unchecked: a value that is not known must not open the backlog.
export const autoAcceptOf = ({ autoAccept }: Setting): AutoAccept =>
  autoAccept === 'always' ? 'always' : 'ask';

export const autoAcceptEntryOf = (setting: Setting): string =>
  `${PREFIX}${autoAcceptOf(setting)}`;

export const widenedAutoAccept = (
  before: Setting,
  after: Setting,
): readonly string[] =>
  autoAcceptOf(before) === 'ask' && autoAcceptOf(after) === 'always'
    ? [autoAcceptEntryOf(after)]
    : [];
