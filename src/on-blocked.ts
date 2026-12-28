import type { Project } from './registry.ts';

// What a project does after a blocked item: wait for the owner, or go on with the next ready item.
export type OnBlocked = 'ask' | 'next';

type Setting = Pick<Project, 'onBlocked'>;

const PREFIX = 'on-blocked=';

export const isOnBlockedEntry = (entry: string): boolean =>
  entry.startsWith(PREFIX);

const valueFrom = (entry: string): OnBlocked => {
  const value = entry.slice(PREFIX.length);
  if (value === 'ask' || value === 'next') return value;
  throw new Error(`not ask or next: ${entry}`);
};

// The last entry wins, and each one is checked.
export const onBlockedFrom = (entries: readonly string[]): Setting => {
  const onBlocked = entries.map(valueFrom).at(-1);
  return onBlocked === undefined ? {} : { onBlocked };
};

// The record is read back unchecked: a value that is not known must not let the project go on.
export const onBlockedOf = ({ onBlocked }: Setting): OnBlocked =>
  onBlocked === 'next' ? 'next' : 'ask';

export const onBlockedEntryOf = (setting: Setting): string =>
  `${PREFIX}${onBlockedOf(setting)}`;

export const widenedOnBlocked = (
  before: Setting,
  after: Setting,
): readonly string[] =>
  onBlockedOf(before) === 'ask' && onBlockedOf(after) === 'next'
    ? [onBlockedEntryOf(after)]
    : [];
