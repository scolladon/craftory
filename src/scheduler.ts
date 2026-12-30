import type { AutoAccept } from './auto-accept.ts';
import type { Item } from './backlog.ts';
import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent } from './journal.ts';
import { openItems } from './scope.ts';
import type { Election } from './state-dir.ts';

export type Scope = {
  readonly events: readonly JournalEvent[];
  readonly path: string;
  readonly items: readonly Item[];
  readonly autoAccept?: AutoAccept;
};

type Verdict = { readonly item: string } | { readonly ignored: string };

const LINE_END = '\n';
const WORD = /[\w-]+/g;

const idsNamed = (
  prompt: string,
  items: readonly Item[],
): readonly string[] => {
  const [command = ''] = prompt.split(LINE_END, 1);
  const words: readonly string[] = command.match(WORD) ?? [];
  return items.map(({ id }) => id).filter((id) => words.includes(id));
};

export const unmetDependencies = (
  { deps }: Item,
  items: readonly Item[],
): readonly string[] =>
  deps.filter((dep) => !items.some(({ done, id }) => done && id === dep));

const judge = (prompt: string, scope: Scope): Verdict => {
  const { events, path, items } = scope;
  const [id, ...others] = idsNamed(prompt, items);
  if (id === undefined) return { ignored: 'no backlog id is named' };
  if (others.length > 0)
    return { ignored: `several ids are named: ${[id, ...others].join(', ')}` };
  const item = openItems(events, path, items).find((open) => open.id === id);
  if (item === undefined) return { ignored: `${id} is not open` };
  const unmet = unmetDependencies(item, items);
  if (unmet.length > 0)
    return { ignored: `${id} depends on ${unmet.join(', ')}` };
  return { item: id };
};

const firstReady = ({ events, path, items }: Scope): string | undefined =>
  openItems(events, path, items).find(
    (item) => unmetDependencies(item, items).length === 0,
  )?.id;

export const nextItem = (scope: Scope, prompt?: string): string | undefined => {
  if (prompt === undefined) return firstReady(scope);
  const verdict = judge(prompt, scope);
  return 'item' in verdict ? verdict.item : firstReady(scope);
};

export const recordElection = (
  home: string,
  scope: Scope,
  election: Election,
): void => {
  const isJournaled = scope.events.some(
    (event) =>
      event.kind === 'election' && event.stateDir === election.stateDir,
  );
  if (isJournaled) return;
  appendEvent(journalPath(home), {
    kind: 'election',
    ...election,
    ...judge(election.prompt, scope),
  });
};
