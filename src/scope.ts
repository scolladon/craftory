import type { Item } from './backlog.ts';
import type { JournalEvent } from './journal.ts';
import type { Scope } from './scheduler.ts';

const STANDINGS = {
  accept: 'accepted',
  discard: 'accepted',
  park: 'parked',
  done: 'done',
  'awaiting-merge': 'awaiting-merge',
  blocked: 'blocked',
  capped: 'capped',
  skip: 'skipped',
  halted: 'halted',
} as const;

type StandingKind = keyof typeof STANDINGS;
type StandingEvent = Extract<JournalEvent, { readonly kind: StandingKind }>;

export type AwaitingMerge = Extract<
  JournalEvent,
  { readonly kind: 'awaiting-merge' }
>;
type HaltedItem = Extract<JournalEvent, { readonly kind: 'halted' }>;

export type Standing = (typeof STANDINGS)[StandingKind] | 'proposed';

const setsStanding = (event: JournalEvent): event is StandingEvent =>
  event.kind in STANDINGS;

export const standingEvent = (
  events: readonly JournalEvent[],
  path: string,
  id: string,
): StandingEvent | undefined =>
  events
    .filter(setsStanding)
    .findLast((event) => event.path === path && event.item === id);

export const standingOf = (
  events: readonly JournalEvent[],
  path: string,
  id: string,
): Standing => {
  const last = standingEvent(events, path, id);
  return last === undefined ? 'proposed' : STANDINGS[last.kind];
};

export const haltedItem = (
  events: readonly JournalEvent[],
  path: string,
): HaltedItem | undefined =>
  events
    .filter((event) => event.kind === 'halted')
    .findLast((event) => standingEvent(events, path, event.item) === event);

// The halt of a cleanup after a merge: no launch came since its item was done.
export const isDoneAndHalted = (
  events: readonly JournalEvent[],
  path: string,
  id: string,
): boolean => {
  if (standingOf(events, path, id) !== 'halted') return false;
  const last = events
    .filter((event) => event.kind === 'launch' || event.kind === 'done')
    .findLast((event) => event.path === path && event.item === id);
  return last?.kind === 'done';
};

export const awaitedMerge = (
  events: readonly JournalEvent[],
  path: string,
): AwaitingMerge | undefined => {
  const last = events
    .filter((event) => event.kind === 'awaiting-merge')
    .findLast((event) => event.path === path);
  if (last === undefined) return undefined;
  return standingOf(events, path, last.item) === last.kind ? last : undefined;
};

// The one place that reads the setting: what start builds and what status shows are the same items.
export const standingIn = (
  { events, path, autoAccept }: Scope,
  id: string,
): Standing => {
  const standing = standingOf(events, path, id);
  return standing === 'proposed' && autoAccept === 'always'
    ? 'accepted'
    : standing;
};

export const openItems = (
  events: readonly JournalEvent[],
  path: string,
  items: readonly Item[],
): readonly Item[] =>
  items.filter(
    ({ done, id }) => !done && standingOf(events, path, id) === 'accepted',
  );
