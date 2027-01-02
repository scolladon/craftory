import type { Project } from './registry.ts';

type Setting = Pick<Project, 'stallDelay'>;

const PREFIX = 'stall-delay=';
const DEFAULT_MINUTES = 5;
const MINUTE_MS = 60_000;
const MINUTES = /^[1-9]\d{0,3}$/;

export const isStallDelayEntry = (entry: string): boolean =>
  entry.startsWith(PREFIX);

const minutesFrom = (entry: string): number => {
  const minutes = entry.slice(PREFIX.length);
  if (MINUTES.test(minutes)) return Number(minutes);
  throw new Error(`not a number of minutes from 1 to 9999: ${entry}`);
};

// The last entry wins, and each one is checked.
export const stallDelayFrom = (entries: readonly string[]): Setting => {
  const stallDelay = entries.map(minutesFrom).at(-1);
  return stallDelay === undefined ? {} : { stallDelay };
};

// In minutes. The record is read back unchecked: a value such as null would end the wait at once.
export const stallDelayOf = ({ stallDelay }: Setting): number =>
  typeof stallDelay === 'number' && MINUTES.test(String(stallDelay))
    ? stallDelay
    : DEFAULT_MINUTES;

export const stallDelayMsOf = (setting: Setting): number =>
  stallDelayOf(setting) * MINUTE_MS;

export const stallDelayEntryOf = (setting: Setting): string =>
  `${PREFIX}${stallDelayOf(setting)}`;
