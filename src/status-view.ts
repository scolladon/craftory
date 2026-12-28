import { ageOf } from './age.ts';
import { type Ask, askLine, pendingAsks } from './asks.ts';
import { readItems } from './backlog.ts';
import { spendLine } from './budget.ts';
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
  type Run,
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
import { eventsOf } from './recorder.ts';
import type { Project } from './registry.ts';
import { phaseIn, runRecord } from './run-record.ts';
import { nextItem, type Scope } from './scheduler.ts';
import {
  awaitedMerge,
  openItems,
  type Standing,
  standingEvent,
  standingOf,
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
};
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

const isClosed = (home: string, { path, stateDir }: Run): boolean =>
  openRun(home, path)?.stateDir !== stateDir;

// An ask is pending only while its run is open.
const asksOf = (home: string, run: Run): readonly Ask[] =>
  isClosed(home, run) ? [] : pendingAsks(home, run.fullId);

const phaseLines = (home: string, run: Run): Lines => {
  if (run.cleans !== undefined) return [];
  const phase = phaseIn(runRecord(home, run) ?? '');
  return phase === undefined ? [] : [`  phase: ${phase}`];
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
const silenceLines = (home: string, run: Run, liveness: Liveness): Lines => {
  if (isClosed(home, run) || holdsStatus(run.stateDir)) return [];
  const silence = silenceOf(liveness, home, run);
  return silence === undefined ? [] : [`  silence: ${silence}`];
};

const sessionLines = ({ home, listing }: Read, run: Run): Lines => {
  const { fullId } = run;
  const listed = listing.find(({ sessionId }) => sessionId === fullId);
  const liveness = livenessOf(listed);
  const events = eventsOf(home, fullId);
  const state = sessionStateOf(listed, { events, asks: asksOf(home, run) });
  return [
    sessionLine(run, liveness, state),
    ...silenceLines(home, run, liveness),
    ...phaseLines(home, run),
  ];
};

const askLines = (home: string, run: Run): Lines =>
  asksOf(home, run).map(
    (ask) => `  ask, for ${ageOf(ask.since)}: ${askLine(run, ask)}`,
  );

const runLines = (read: Read, building: HandOff): Lines => {
  const { home, project } = read;
  const { name, session } = building;
  const spend = `  spend: ${spendLine(home, project, building)}`;
  if (session === undefined) return [`  session: ${name}, not seen yet`, spend];
  const { shortId, fullId } = session;
  const run = { ...building, shortId, fullId };
  return [...sessionLines(read, run), spend, ...askLines(home, run)];
};

const buildingLines = (read: Read, building: HandOff): Lines => [
  `${read.project.name} is ${building.cleans === undefined ? 'building' : 'cleaning up after'} ${building.item}`,
  endedBy(RUN_ORDER),
  ...runLines(read, building),
];

const headLines = (read: Read): Lines => {
  const building = unsettledHandOff(read.home, read.scope.path);
  return building === undefined
    ? restLines(read)
    : buildingLines(read, building);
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

// The journal is read last: a run may end while git and claude answer.
const readAll = (look: Look): Read => {
  const { path, backlog } = look.project;
  fetchDefaultBranch(path, LOOK_BRANCH);
  const items = readItems(readFromDefaultBranch(path, backlog, LOOK_BRANCH));
  const listing = listedSessions(look.claude) ?? [];
  const events = readJournalSoFar(journalPath(look.home));
  return { ...look, listing, scope: { events, path, items } };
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
