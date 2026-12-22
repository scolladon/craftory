import type { Item } from './backlog.ts';
import type { JournalEvent } from './journal.ts';

const STANDINGS = {
  accept: 'accepted',
  park: 'parked',
  done: 'done',
  'awaiting-merge': 'awaiting-merge',
  blocked: 'blocked',
} as const;

type StandingKind = keyof typeof STANDINGS;
type StandingEvent = Extract<JournalEvent, { readonly kind: StandingKind }>;

export type AwaitingMerge = Extract<
  JournalEvent,
  { readonly kind: 'awaiting-merge' }
>;
export type Standing = (typeof STANDINGS)[StandingKind] | 'proposed';

const setsStanding = (event: JournalEvent): event is StandingEvent =>
  event.kind in STANDINGS;

export const standingOf = (
  events: readonly JournalEvent[],
  path: string,
  id: string,
): Standing => {
  const last = events
    .filter(setsStanding)
    .findLast((event) => event.path === path && event.item === id);
  return last === undefined ? 'proposed' : STANDINGS[last.kind];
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

export const openItems = (
  events: readonly JournalEvent[],
  path: string,
  items: readonly Item[],
): readonly Item[] =>
  items.filter(
    ({ done, id }) => !done && standingOf(events, path, id) === 'accepted',
  );
