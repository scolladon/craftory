import type { Item } from './backlog.ts';
import type { JournalEvent } from './journal.ts';

export type Standing = 'accepted' | 'parked' | 'proposed';

export const standingOf = (
  events: readonly JournalEvent[],
  path: string,
  id: string,
): Standing => {
  const order = events.findLast(
    (event) =>
      (event.kind === 'accept' || event.kind === 'park') &&
      event.path === path &&
      event.item === id,
  );
  if (order?.kind === 'accept') return 'accepted';
  if (order?.kind === 'park') return 'parked';
  return 'proposed';
};

export const openItems = (
  events: readonly JournalEvent[],
  path: string,
  items: readonly Item[],
): readonly Item[] =>
  items.filter(
    ({ done, id }) => !done && standingOf(events, path, id) === 'accepted',
  );
