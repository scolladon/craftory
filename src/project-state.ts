import type { Item } from './backlog.ts';
import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';
import { type OnBlocked, onBlockedOf } from './on-blocked.ts';
import { printable } from './printable.ts';
import type { Project } from './registry.ts';
import { nextItem, type Scope, unmetDependencies } from './scheduler.ts';
import {
  type AwaitingMerge,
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

const LINE_END = '\n';
const REASON_SEPARATOR = '; ';
const ITEM_ORDER = 'craftory retry, accept, skip or park <item>';
const CAPPED_ORDER = 'craftory retry --cap <tokens>, skip or park <item>';
const MIXED_ORDER = `${ITEM_ORDER}; for a capped item, ${CAPPED_ORDER}`;
export const PROPOSED_ORDER = 'craftory accept or park <item>';
export const ID_SEPARATOR = ', ';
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

export const pausedState = (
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

export const MERGE_ORDER = 'the pull request merged or closed';

export const mergeReason = ({ item, url }: AwaitingMerge): string =>
  `${item} waits for the merge of ${url}`;

const mergeState = (
  events: readonly JournalEvent[],
  path: string,
): ProjectState | undefined => {
  const merge = awaitedMerge(events, path);
  if (merge === undefined) return undefined;
  return {
    state: 'waiting',
    reason: mergeReason(merge),
    endedBy: MERGE_ORDER,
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

type Stop = Extract<JournalEvent, { readonly kind: 'blocked' | 'capped' }>;

const stopsOf = ({ events, path, items }: Scope): readonly Stop[] =>
  items.flatMap(({ done, id }) => {
    const last = standingEvent(events, path, id);
    if (done || (last?.kind !== 'blocked' && last?.kind !== 'capped'))
      return [];
    return [last];
  });

export const reasonOf = ({ item, kind, reason }: Stop): string =>
  `${item} is ${kind}: ${reason}`;

const isCapped = ({ kind }: Stop): boolean => kind === 'capped';

const unmetReason = ({ events, path, items }: Scope, item: Item): string => {
  const unmet = unmetDependencies(item, items).map(
    (dep) => `${printable(dep)} (${standingOf(events, path, dep)})`,
  );
  return `${item.id} depends on ${unmet.join(ID_SEPARATOR)}`;
};

const stalledState = (scope: Scope): ProjectState | undefined => {
  const open = openItems(scope.events, scope.path, scope.items);
  if (open.length === 0 || nextItem(scope) !== undefined) return undefined;
  const stops = stopsOf(scope);
  const unmet = open.map((item) => unmetReason(scope, item));
  const order = stops.some(isCapped) ? MIXED_ORDER : ITEM_ORDER;
  return {
    state: 'stalled',
    reason: [...stops.map(reasonOf), ...unmet].join(REASON_SEPARATOR),
    endedBy: `the dependency ticked, or ${order}`,
  };
};

// A capped item waits for the owner whatever the setting.
const isHeldBy = (
  scope: Scope,
  stops: readonly Stop[],
  onBlocked: OnBlocked,
): boolean =>
  stops.length > 0 &&
  (onBlocked === 'ask' ||
    stops.some(isCapped) ||
    nextItem(scope) === undefined);

const blockedState = (
  scope: Scope,
  onBlocked: OnBlocked,
): ProjectState | undefined => {
  const stops = stopsOf(scope);
  if (!isHeldBy(scope, stops, onBlocked)) return undefined;
  const mixed = stops.some(isCapped) ? MIXED_ORDER : ITEM_ORDER;
  return {
    state: 'waiting',
    reason: stops.map(reasonOf).join(REASON_SEPARATOR),
    endedBy: stops.every(isCapped) ? CAPPED_ORDER : mixed,
  };
};

export const proposedIds = ({
  events,
  path,
  items,
}: Scope): readonly string[] =>
  items
    .filter(
      ({ done, id }) => !done && standingOf(events, path, id) === 'proposed',
    )
    .map(({ id }) => id);

const proposedState = (scope: Scope): ProjectState | undefined => {
  const proposed = proposedIds(scope);
  if (proposed.length === 0) return undefined;
  return {
    state: 'waiting',
    reason: `not accepted yet: ${proposed.join(ID_SEPARATOR)}`,
    endedBy: PROPOSED_ORDER,
  };
};

// Undefined when an item can be built.
export const restingState = (
  scope: Scope,
  onBlocked: OnBlocked,
): ProjectState | undefined => {
  const resting =
    heldState(scope.events, scope.path) ??
    stalledState(scope) ??
    blockedState(scope, onBlocked);
  if (resting !== undefined || nextItem(scope) !== undefined) return resting;
  return proposedState(scope) ?? DONE;
};

export const isPassedOver = (
  project: Project,
  { events, path }: Scope,
  item: string,
): boolean =>
  onBlockedOf(project) === 'next' &&
  standingOf(events, path, item) === 'blocked';

// No accept: it does not help while the run of the item is open.
export const tellPassedOver = ({ name }: Project, scope: Scope): void => {
  for (const { item, reason } of stopsOf(scope))
    console.log(
      `${name} goes on without ${item}, blocked: ${reason}\n  ends with: craftory skip or park ${item}, or craftory retry ${item} once craftory start has ended`,
    );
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

export const endedBy = (order: string): string => `  ends with: ${order}`;

export const stateLines = (
  name: string,
  state: ProjectState,
): readonly string[] => [
  `${name} is ${state.state}: ${state.reason}`,
  endedBy(state.endedBy),
];

export const tell = (
  home: string,
  { name, path }: Project,
  state: ProjectState,
): void => {
  console.log(stateLines(name, state).join(LINE_END));
  const journal = journalPath(home);
  if (isTold(readJournalSoFar(journal), path, state)) return;
  appendEvent(journal, { kind: 'state', path, ...state });
};
