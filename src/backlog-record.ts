import type { Item } from './backlog.ts';
import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent } from './journal.ts';
import type { Scope } from './scheduler.ts';

type Line = Extract<JournalEvent, { readonly kind: 'backlog' }>;

const linesIn = ({ events, path }: Scope): readonly Line[] =>
  events
    .filter((event) => event.kind === 'backlog')
    .filter((line) => line.path === path);

// An id written twice in the backlog is one item.
const newIds = (
  items: readonly Item[],
  known: readonly string[],
): readonly string[] => [
  ...new Set(items.map(({ id }) => id).filter((id) => !known.includes(id))),
];

// The first line of a project holds every id: the next ones are compared with it.
export const recordBacklog = (home: string, scope: Scope): void => {
  const { path, items } = scope;
  const lines = linesIn(scope);
  const appeared = newIds(
    items,
    lines.flatMap((line) => line.appeared),
  );
  const ticked = newIds(
    items.filter(({ done }) => done),
    lines.flatMap((line) => line.ticked),
  );
  if (appeared.length === 0 && ticked.length === 0) return;
  appendEvent(journalPath(home), { kind: 'backlog', path, appeared, ticked });
};
