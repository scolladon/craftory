import type { Project } from './registry.ts';

// Whether craftory start holds the machine awake while a session works or an ask is pending.
export type KeepAwake = 'always' | 'never';

type Setting = Pick<Project, 'keepAwake'>;

const PREFIX = 'keep-awake=';

export const isKeepAwakeEntry = (entry: string): boolean =>
  entry.startsWith(PREFIX);

const valueFrom = (entry: string): KeepAwake => {
  const value = entry.slice(PREFIX.length);
  if (value === 'always' || value === 'never') return value;
  throw new Error(`not always or never: ${entry}`);
};

// The last entry wins, and each one is checked.
export const keepAwakeFrom = (entries: readonly string[]): Setting => {
  const keepAwake = entries.map(valueFrom).at(-1);
  return keepAwake === undefined ? {} : { keepAwake };
};

// The record is read back unchecked: a value that is not known is the default.
export const keepAwakeOf = ({ keepAwake }: Setting): KeepAwake =>
  keepAwake === 'never' ? 'never' : 'always';

export const keepAwakeEntryOf = (setting: Setting): string =>
  `${PREFIX}${keepAwakeOf(setting)}`;
