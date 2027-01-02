import { ageOf } from './age.ts';
import { type Ask, askLine, pendingAsks } from './asks.ts';
import { autoAcceptOf } from './auto-accept.ts';
import { readItems } from './backlog.ts';
import {
  itemBudgetIfRead,
  retryOrder,
  spendLine,
  spentRefusal,
} from './budget.ts';
import { shownCap } from './caps.ts';
import { itemOfDiscard, openRefusal, type Refusal } from './cleanup.ts';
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
  joinAfter,
  lastHandOff,
  openRun,
  promptAfter,
  type Run,
  runOf,
  unsettledHandOff,
} from './hand-off.ts';
import { journalPath } from './home.ts';
import { type JournalEvent, readJournalSoFar } from './journal.ts';
import { onBlockedOf } from './on-blocked.ts';
import { printable } from './printable.ts';
import {
  endedBy,
  heldState,
  ID_SEPARATOR,
  MERGE_ORDER,
  mergeReason,
  PROPOSED_ORDER,
  type ProjectState,
  proposedIds,
  reasonOf,
  restingState,
  stateLines,
} from './project-state.ts';
import { eventsOf } from './recorder.ts';
import type { Project } from './registry.ts';
import { phaseIn, runRecord } from './run-record.ts';
import { nextItem, type Scope } from './scheduler.ts';
import {
  awaitedMerge,
  openItems,
  type Standing,
  standingEvent,
  standingIn,
} from './scope.ts';
import {
  type ListedSession,
  type Liveness,
  listedSessions,
  livenessOf,
} from './session-host.ts';
import { type SessionState, sessionStateOf } from './session-state.ts';
import { silenceOf } from './silence.ts';
import { holdsStatus } from './state-dir.ts';

export type Look = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
};

type Read = Look & {
  readonly listing: readonly ListedSession[];
  readonly scope: Scope;
  readonly building: HandOff | undefined;
};
type Lines = readonly string[];
type Stopped = Extract<
  JournalEvent,
  { readonly kind: 'blocked' | 'capped' | 'awaiting-merge' }
>;

const RUN_ORDER =
  'its status; when no craftory start runs, craftory start goes on with it';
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
  return approvalState(item, `${figure}, ${shownCap(cap)}`);
};

const readyItem = ({ home, scope }: Read): string | undefined => {
  const last = lastHandOff(home, scope.path);
  return nextItem(scope, last && promptAfter(last));
};

const discardedItem = ({ home, scope }: Read): string | undefined =>
  heldState(scope.events, scope.path) === undefined
    ? itemOfDiscard(home, scope.path)
    : undefined;

const dropOrder = (item: string): string => `craftory skip or park ${item}`;

const refusalOf = (
  read: Read,
  item: string,
): Pick<Refusal, 'reason' | 'endedBy'> | undefined => {
  const { home, project } = read;
  const budget = itemBudgetIfRead(home, project, item);
  // Any retry reads the spend first: it is refused until the transcript is mended.
  if ('reason' in budget) return { ...budget, endedBy: dropOrder(item) };
  const spent = spentRefusal(budget, item);
  // A start removes what the discarded run left before it launches the item.
  if (spent !== undefined || item === discardedItem(read)) return spent;
  return openRefusal(home, project.path, item);
};

const refusedState = (read: Read, item: string): ProjectState | undefined => {
  const refusal = refusalOf(read, item);
  if (refusal === undefined) return undefined;
  const { reason, endedBy } = refusal;
  return { state: 'waiting', reason, endedBy };
};

const launchState = (read: Read, item: string): ProjectState | undefined =>
  refusedState(read, item) ?? estimateState(read, item);

// In the order in which a start meets them.
const restLines = (read: Read): Lines => {
  const { home, project, scope } = read;
  const discarded = discardedItem(read);
  const resting =
    discarded === undefined
      ? restingState(scope, onBlockedOf(project))
      : undefined;
  const item = discarded ?? readyItem(read);
  const state =
    resting ?? checkState(home) ?? (item && launchState(read, item));
  if (state) return stateLines(project.name, state);
  return [
    `${project.name} builds nothing: ${item} is next`,
    endedBy('craftory start'),
  ];
};

const isClosed = (home: string, { path, stateDir }: Run): boolean =>
  openRun(home, path)?.stateDir !== stateDir;

// An ask is pending only while its run is open.
const asksOf = (home: string, run: Run): readonly Ask[] =>
  isClosed(home, run) ? [] : pendingAsks(home, run.fullId);

const phaseLines = (home: string, run: Run): Lines => {
  if (run.cleans !== undefined) return [];
  try {
    const phase = phaseIn(runRecord(home, run) ?? '');
    return phase === undefined ? [] : [`  phase: ${phase}`];
  } catch (error) {
    // The transcript names the record: one that is broken must not hide the run.
    const { message } = error as Error;
    return [`  phase: cannot be read: ${printable(message)}`];
  }
};

const sessionLine = (
  { name, shortId }: Run,
  liveness: Liveness,
  { state, since }: SessionState,
): string => {
  const lasting = since === undefined ? '' : ` for ${ageOf(since)}`;
  const opening =
    liveness === 'alive' ? `: claude attach ${shortId} opens it` : '';
  return `  session: ${name}, ${state}${lasting}${opening}`;
};

// A session that wrote its status ends: its silence means nothing.
const silenceLines = (
  home: string,
  run: Run,
  listed: ListedSession | undefined,
): Lines => {
  if (isClosed(home, run) || holdsStatus(run.stateDir)) return [];
  const silence = silenceOf(listed, home, run);
  return silence === undefined ? [] : [`  silence: ${silence}`];
};

const sessionLines = (
  home: string,
  run: Run,
  listed: ListedSession | undefined,
): Lines => {
  const liveness = livenessOf(listed);
  const events = eventsOf(home, run.fullId);
  const state = sessionStateOf(listed, { events, asks: asksOf(home, run) });
  return [
    sessionLine(run, liveness, state),
    ...silenceLines(home, run, listed),
    ...phaseLines(home, run),
  ];
};

// Nobody can answer a dead session.
const askLines = (home: string, run: Run, liveness: Liveness): Lines =>
  liveness === 'dead'
    ? []
    : asksOf(home, run).map(
        (ask) => `  ask, for ${ageOf(ask.since)}: ${askLine(run, ask)}`,
      );

const runLines = (read: Read, building: HandOff): Lines => {
  const { home, project, listing } = read;
  const spend = `  spend: ${spendLine(home, project, building)}`;
  const run = runOf(building);
  if (run === undefined)
    return [`  session: ${building.name}, not seen yet`, spend];
  const listed = listing.find(({ sessionId }) => sessionId === run.fullId);
  return [
    ...sessionLines(home, run, listed),
    spend,
    ...askLines(home, run, livenessOf(listed)),
  ];
};

const buildingLines = (read: Read, building: HandOff): Lines => [
  `${read.project.name} is ${building.cleans === undefined ? 'building' : 'cleaning up after'} ${building.item}`,
  endedBy(RUN_ORDER),
  ...runLines(read, building),
];

const headLines = (read: Read): Lines => {
  const { building } = read;
  return building === undefined
    ? restLines(read)
    : buildingLines(read, building);
};

const isStop = (event: JournalEvent): event is Stopped =>
  event.kind === 'blocked' ||
  event.kind === 'capped' ||
  event.kind === 'awaiting-merge';

// A retry gives its item no new standing. A line lost from the backlog is no proof that its item is done.
const stoppedIn = ({ building, home, scope }: Read): readonly Stopped[] => {
  const { events, path } = scope;
  const retried = openRun(home, path) ?? (building && joinAfter(building));
  return events
    .filter(isStop)
    .filter((event) => standingEvent(events, path, event.item) === event)
    .filter(({ item }) => item !== retried?.item && !isTicked(scope, item));
};

// A retry is refused until then.
const busyWith = ({ building, scope }: Read): string | undefined =>
  building?.item ?? awaitedMerge(scope.events, scope.path)?.item;

const stoppedLines = (read: Read, stopped: Stopped): Lines => {
  if (stopped.kind === 'awaiting-merge')
    return [mergeReason(stopped), endedBy(MERGE_ORDER)];
  const { home, project } = read;
  const { item } = stopped;
  const budget = itemBudgetIfRead(home, project, item);
  if ('reason' in budget)
    return [reasonOf(stopped), `  ${budget.reason}`, endedBy(dropOrder(item))];
  const retry = retryOrder(budget, item);
  const busy = busyWith(read);
  const once = busy === undefined ? '' : ` once ${busy} has ended`;
  return [reasonOf(stopped), endedBy(`${dropOrder(item)}, or ${retry}${once}`)];
};

const estimateLines = (read: Read): Lines =>
  openItems(read.scope).flatMap(({ id }) => {
    const state = estimateState(read, id);
    return state === undefined ? [] : [state.reason, endedBy(state.endedBy)];
  });

const proposedLines = ({ scope }: Read): Lines => {
  const proposed = [...new Set(proposedIds(scope))];
  if (proposed.length === 0) return [];
  return [`proposed: ${proposed.join(ID_SEPARATOR)}`, endedBy(PROPOSED_ORDER)];
};

const countsLine = ({ scope }: Read): string => {
  const standings = [...new Set(scope.items.map(({ id }) => id))].map((id) =>
    isTicked(scope, id) ? 'done' : standingIn(scope, id),
  );
  return Object.entries(COUNTS)
    .map(([name, standing]) => {
      const { length } = standings.filter((other) => other === standing);
      return `${name} ${length}`;
    })
    .join(ID_SEPARATOR);
};

// The journal is read last: a run may end while git and claude answer.
const readAll = (look: Look): Read => {
  const { path, backlog } = look.project;
  fetchDefaultBranch(path, LOOK_BRANCH);
  const items = readItems(readFromDefaultBranch(path, backlog, LOOK_BRANCH));
  const listing = listedSessions(look.claude) ?? [];
  const events = readJournalSoFar(journalPath(look.home));
  const building = unsettledHandOff(look.home, path);
  const autoAccept = autoAcceptOf(look.project);
  const scope = { events, path, items, autoAccept };
  return { ...look, listing, scope, building };
};

export const statusView = (look: Look): Lines => {
  const read = readAll(look);
  const stopped = stoppedIn(read);
  return [
    ...headLines(read),
    ...stopped.flatMap((event) => stoppedLines(read, event)),
    ...estimateLines(read),
    ...proposedLines(read),
    countsLine(read),
  ];
};
