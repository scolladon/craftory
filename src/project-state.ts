import type { Item } from './backlog.ts';
import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';
import { printable } from './printable.ts';
import type { Project } from './registry.ts';
import { nextItem, type Scope, unmetDependencies } from './scheduler.ts';
import {
  awaitedMerge,
  haltedItem,
  isDoneAndHalted,
  openItems,
  standingEvent,
  standingOf,
} from './scope.ts';

export type ProjectState = {
  readonly state: 'done' | 'stalled' | 'waiting' | 'paused' | 'halted';
  readonly reason: string;
  readonly endedBy: string;
};

const REASON_SEPARATOR = '; ';
const ID_SEPARATOR = ', ';
const ITEM_ORDER = 'craftory retry, accept, skip or park <item>';
const DONE: ProjectState = {
  state: 'done',
  reason: 'every accepted item is done or skipped',
  endedBy: 'a new item, accepted',
};

const haltedState = (
  events: readonly JournalEvent[],
  path: string,
): ProjectState | undefined => {
  const halted = haltedItem(events, path);
  if (halted === undefined) return undefined;
  const { item, reason } = halted;
  return {
    state: 'halted',
    reason: `${item}: ${reason}`,
    endedBy: isDoneAndHalted(events, path, item)
      ? `craftory skip ${item}`
      : ITEM_ORDER,
  };
};

const pausedState = (
  events: readonly JournalEvent[],
  path: string,
): ProjectState | undefined => {
  const last = events.findLast(
    (event) =>
      (event.kind === 'pause' || event.kind === 'start') && event.path === path,
  );
  if (last?.kind !== 'pause') return undefined;
  return {
    state: 'paused',
    reason: 'craftory pause',
    endedBy: 'craftory start',
  };
};

const mergeState = (
  events: readonly JournalEvent[],
  path: string,
): ProjectState | undefined => {
  const merge = awaitedMerge(events, path);
  if (merge === undefined) return undefined;
  return {
    state: 'waiting',
    reason: `${merge.item} waits for the merge of ${merge.url}`,
    endedBy: 'the pull request merged or closed',
  };
};

// The states read from the journal alone, with no fetch.
export const heldState = (
  events: readonly JournalEvent[],
  path: string,
): ProjectState | undefined =>
  haltedState(events, path) ??
  pausedState(events, path) ??
  mergeState(events, path);

const blockedReasons = ({ events, path, items }: Scope): readonly string[] =>
  items.flatMap(({ done, id }) => {
    const last = standingEvent(events, path, id);
    if (done || (last?.kind !== 'blocked' && last?.kind !== 'capped'))
      return [];
    return [`${id} is ${last.kind}: ${last.reason}`];
  });

const unmetReason = ({ events, path, items }: Scope, item: Item): string => {
  const unmet = unmetDependencies(item, items).map(
    (dep) => `${printable(dep)} (${standingOf(events, path, dep)})`,
  );
  return `${item.id} depends on ${unmet.join(ID_SEPARATOR)}`;
};

const stalledState = (scope: Scope): ProjectState | undefined => {
  const open = openItems(scope.events, scope.path, scope.items);
  if (open.length === 0 || nextItem(scope) !== undefined) return undefined;
  const unmet = open.map((item) => unmetReason(scope, item));
  return {
    state: 'stalled',
    reason: [...blockedReasons(scope), ...unmet].join(REASON_SEPARATOR),
    endedBy: `the dependency ticked, or ${ITEM_ORDER}`,
  };
};

const blockedState = (scope: Scope): ProjectState | undefined => {
  const blocked = blockedReasons(scope);
  if (blocked.length === 0) return undefined;
  return {
    state: 'waiting',
    reason: blocked.join(REASON_SEPARATOR),
    endedBy: ITEM_ORDER,
  };
};

const proposedState = ({
  events,
  path,
  items,
}: Scope): ProjectState | undefined => {
  const proposed = items
    .filter(
      ({ done, id }) => !done && standingOf(events, path, id) === 'proposed',
    )
    .map(({ id }) => id);
  if (proposed.length === 0) return undefined;
  return {
    state: 'waiting',
    reason: `not accepted yet: ${proposed.join(ID_SEPARATOR)}`,
    endedBy: 'craftory accept or park <item>',
  };
};

// Undefined when an item can be built.
export const restingState = (scope: Scope): ProjectState | undefined => {
  const resting =
    heldState(scope.events, scope.path) ??
    stalledState(scope) ??
    blockedState(scope);
  if (resting !== undefined || nextItem(scope) !== undefined) return resting;
  return proposedState(scope) ?? DONE;
};

const isTold = (
  events: readonly JournalEvent[],
  path: string,
  { state, reason }: ProjectState,
): boolean => {
  const last = events
    .filter((event) => event.kind === 'state' || event.kind === 'launch')
    .findLast((event) => event.path === path);
  return (
    last?.kind === 'state' && last.state === state && last.reason === reason
  );
};

export const tell = (
  home: string,
  { name, path }: Project,
  state: ProjectState,
): void => {
  console.log(
    `${name} is ${state.state}: ${state.reason}\n  ends with: ${state.endedBy}`,
  );
  const journal = journalPath(home);
  if (isTold(readJournalSoFar(journal), path, state)) return;
  appendEvent(journal, { kind: 'state', path, ...state });
};
