import { readItems } from './backlog.ts';
import { lastCheck } from './cli-check.ts';
import {
  fetchDefaultBranch,
  LOOK_BRANCH,
  readFromDefaultBranch,
} from './default-branch.ts';
import { approvalState, pendingEstimate } from './estimate.ts';
import { needsApproval } from './estimate-settings.ts';
import {
  type HandOff,
  lastHandOff,
  openRun,
  promptAfter,
  unsettledHandOff,
} from './hand-off.ts';
import { journalPath } from './home.ts';
import { type JournalEvent, readJournalSoFar } from './journal.ts';
import { onBlockedOf } from './on-blocked.ts';
import { printable } from './printable.ts';
import {
  endedBy,
  ID_SEPARATOR,
  PROPOSED_ORDER,
  type ProjectState,
  proposedIds,
  restingState,
  stateLines,
} from './project-state.ts';
import type { Project } from './registry.ts';
import { nextItem, type Scope } from './scheduler.ts';
import {
  awaitedMerge,
  openItems,
  type Standing,
  standingEvent,
  standingOf,
} from './scope.ts';

export type Look = { readonly home: string; readonly project: Project };

type Read = Look & { readonly scope: Scope };
type Lines = readonly string[];
type Stopped = Extract<
  JournalEvent,
  { readonly kind: 'blocked' | 'capped' | 'awaiting-merge' }
>;

const RUN_ORDER =
  'its status; when no craftory start runs, craftory start goes on with it';
const MERGE_ORDER = 'the pull request merged or closed';
const COUNTS: Readonly<Record<string, Standing>> = {
  done: 'done',
  open: 'accepted',
  skipped: 'skipped',
  proposed: 'proposed',
};

const isTicked = ({ items }: Scope, id: string): boolean =>
  items.some((item) => item.id === id && item.done);

// The CLI is checked right before a launch: its failure holds a project only when an item is ready.
const checkState = (home: string): ProjectState | undefined => {
  const { version, failure } = lastCheck(home) ?? {};
  if (failure === undefined) return undefined;
  return {
    state: 'halted',
    reason: printable(`claude ${version}: ${failure.problem}`),
    endedBy: printable(failure.fix),
  };
};

const estimateState = (
  { project, scope }: Read,
  item: string,
): ProjectState | undefined => {
  const pending = pendingEstimate(scope.events, scope.path, item);
  if (pending === undefined) return undefined;
  const { tokens, cap } = pending;
  if (!needsApproval(project.estimates, tokens)) return undefined;
  const figure = tokens === undefined ? 'no estimate' : `${tokens} tokens`;
  return approvalState(item, `${figure}, cap ${cap} tokens`);
};

const readyItem = ({ home, scope }: Read): string | undefined => {
  const last = lastHandOff(home, scope.path);
  return nextItem(scope, last && promptAfter(last));
};

// In the order in which a start meets them.
const restLines = (read: Read): Lines => {
  const { home, project, scope } = read;
  const item = readyItem(read);
  const state =
    restingState(scope, onBlockedOf(project)) ??
    checkState(home) ??
    (item && estimateState(read, item));
  if (state) return stateLines(project.name, state);
  return [
    `${project.name} builds nothing: ${item} is next`,
    endedBy('craftory start'),
  ];
};

const runLines = ({ project }: Read, { item, cleans }: HandOff): Lines => [
  `${project.name} is ${cleans === undefined ? 'building' : 'cleaning up after'} ${item}`,
  endedBy(RUN_ORDER),
];

const headLines = (read: Read): Lines => {
  const building = unsettledHandOff(read.home, read.scope.path);
  return building === undefined ? restLines(read) : runLines(read, building);
};

const isStop = (event: JournalEvent): event is Stopped =>
  event.kind === 'blocked' ||
  event.kind === 'capped' ||
  event.kind === 'awaiting-merge';

// A retry gives its item no new standing. A line lost from the backlog is no proof that its item is done.
const stoppedIn = ({ home, scope }: Read): readonly Stopped[] => {
  const { events, path } = scope;
  const retried = openRun(home, path)?.item;
  return events
    .filter(isStop)
    .filter((event) => standingEvent(events, path, event.item) === event)
    .filter(({ item }) => item !== retried && !isTicked(scope, item));
};

// A retry is refused until then.
const busyWith = ({ home, scope }: Read): string | undefined =>
  unsettledHandOff(home, scope.path)?.item ??
  awaitedMerge(scope.events, scope.path)?.item;

const stoppedLines = (read: Read, stopped: Stopped): Lines => {
  const { item, kind } = stopped;
  if (kind === 'awaiting-merge')
    return [
      `${item} waits for the merge of ${stopped.url}`,
      endedBy(MERGE_ORDER),
    ];
  const retry = kind === 'capped' ? `--cap <tokens> ${item}` : item;
  const busy = busyWith(read);
  const once = busy === undefined ? '' : ` once ${busy} has ended`;
  return [
    `${item} is ${kind}: ${stopped.reason}`,
    endedBy(`craftory skip or park ${item}, or craftory retry ${retry}${once}`),
  ];
};

const estimateLines = (read: Read): Lines => {
  const { events, path, items } = read.scope;
  return openItems(events, path, items).flatMap(({ id }) => {
    const state = estimateState(read, id);
    return state === undefined ? [] : [state.reason, endedBy(state.endedBy)];
  });
};

const proposedLines = ({ scope }: Read): Lines => {
  const proposed = [...new Set(proposedIds(scope))];
  if (proposed.length === 0) return [];
  return [`proposed: ${proposed.join(ID_SEPARATOR)}`, endedBy(PROPOSED_ORDER)];
};

const countsLine = ({ scope }: Read): string => {
  const { events, path, items } = scope;
  const standings = [...new Set(items.map(({ id }) => id))].map((id) =>
    isTicked(scope, id) ? 'done' : standingOf(events, path, id),
  );
  return Object.entries(COUNTS)
    .map(([name, standing]) => {
      const { length } = standings.filter((other) => other === standing);
      return `${name} ${length}`;
    })
    .join(ID_SEPARATOR);
};

// The journal is read last: a run may end while git answers.
const scopeOf = ({ home, project }: Look): Scope => {
  const { path, backlog } = project;
  fetchDefaultBranch(path, LOOK_BRANCH);
  const items = readItems(readFromDefaultBranch(path, backlog, LOOK_BRANCH));
  return { events: readJournalSoFar(journalPath(home)), path, items };
};

export const statusView = (look: Look): Lines => {
  const read = { ...look, scope: scopeOf(look) };
  const stopped = stoppedIn(read);
  return [
    ...headLines(read),
    ...stopped.flatMap((event) => stoppedLines(read, event)),
    ...estimateLines(read),
    ...proposedLines(read),
    countsLine(read),
  ];
};
