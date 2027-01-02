import { askLine, pendingAsks, recordAsks } from './asks.ts';
import { autoAcceptOf } from './auto-accept.ts';
import { autoCompactWindowOf } from './auto-compact-window.ts';
import { readItems } from './backlog.ts';
import { recordBacklog } from './backlog-record.ts';
import type { Boundary } from './boundary.ts';
import { cappedOutcome, excessOf, itemBudget, refuseSpent } from './budget.ts';
import { type Awake, awakeBy } from './caffeinate.ts';
import { capsOf } from './caps.ts';
import {
  cleanupOutcome,
  itemToRebuild,
  type Leftovers,
  launchCleanup,
  leftoversOf,
  openRefusal,
  refuse,
  tellCleanup,
  tellKept,
  tellKeptByDiscard,
} from './cleanup.ts';
import {
  checkCli,
  hasPassed,
  lastCheck,
  untestedWarning,
} from './cli-check.ts';
import { joinedRun, launchCraft, launchJoin, recordRunId } from './craft.ts';
import {
  GRACE_PERIOD_MS,
  RESUME_LIMIT,
  resumeCrashed,
  resumesOf,
} from './crash.ts';
import { recordCuts } from './cuts.ts';
import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
import { delay } from './delay.ts';
import { type Offer, offerOf, recordOffer } from './estimate.ts';
import { cutEvents } from './events-cut.ts';
import {
  findLaunched,
  isCutCleanup,
  type Join,
  joinAfter,
  lastHandOff,
  openRun,
  promptAfter,
  type Run,
  settle,
  stillUnsettled,
  unsettledHandOff,
  unsettledRun,
} from './hand-off.ts';
import { journalPath } from './home.ts';
import { changedCopyHalt, isHookCopyChanged } from './hook-copy.ts';
import {
  appendEvent,
  type JournalEvent,
  readJournalSoFar,
  type StopCause,
  type Transition,
} from './journal.ts';
import { keepAwakeOf } from './keep-awake.ts';
import { settleAfterExit } from './leftovers.ts';
import { onBlockedOf } from './on-blocked.ts';
import { cutOpenRun } from './pause.ts';
import { printable } from './printable.ts';
import { exited } from './processes.ts';
import {
  heldState,
  isPassedOver,
  type ProjectState,
  pausedState,
  restingState,
  tell,
  tellPassedOver,
} from './project-state.ts';
import type { Project } from './registry.ts';
import { isRetryPending, resumeRetried } from './retry.ts';
import { keepRecord } from './run-record.ts';
import { nextItem, recordElection, type Scope } from './scheduler.ts';
import { type AwaitingMerge, awaitedMerge, standingEvent } from './scope.ts';
import {
  isUnlisted,
  type ListedSession,
  listedSession,
  livenessOf,
  pidOf,
  stopSession,
} from './session-host.ts';
import { recordSilence, silenceOf } from './silence.ts';
import { resumeStalled, stalledBoundary } from './stall.ts';
import {
  type Election,
  holdsStatus,
  newStateDir,
  readElection,
  readJoinPrompt,
  readStatus,
  removeStatus,
  removeYield,
} from './state-dir.ts';
import { deliveryOf, parseStatus, type Status } from './status.ts';
import { outcomeOf } from './vcs-host.ts';

export type Start = {
  readonly caffeinate: string;
  readonly claude: string;
  readonly gh: string;
  readonly home: string;
  readonly project: Project;
  readonly item: string | undefined;
};

type Ordered = Start & {
  // The number of starts of the project, this one included.
  readonly order: number;
  readonly awake: Awake;
};

type Delivery = {
  readonly path: string;
  readonly item: string;
  readonly url: string;
};

type Turn = {
  readonly item: string;
  readonly stateDir: string;
  readonly election: Election | undefined;
};

// A run whose hook copy changed has no status, even when the session wrote one. A cut cleanup has none either.
type End = {
  readonly status?: Status;
  readonly outcome: Transition | undefined;
};

// What this start printed of a run: its last line of silence, and when each ask was raised.
type Told = {
  readonly silence: string | undefined;
  readonly asks: readonly string[];
};

const OUTCOMES: readonly string[] = [
  'done',
  'awaiting-merge',
  'blocked',
  'capped',
  'halted',
];
const POLL_INTERVAL_MS = 1000;
const POLLS_PER_LOOK = 5;
const LOOK_INTERVAL_MS = POLLS_PER_LOOK * POLL_INTERVAL_MS;
// The longest exit that was measured is 2.4 s.
const EXIT_LIMIT_MS = 5000;
const MERGE_POLL_INTERVAL_MS = 60_000;

const deliveryOutcome = (
  gh: string,
  { path, item, url }: Delivery,
): Transition => {
  const kind = outcomeOf(gh, path, url);
  if (kind === 'done') return { kind, path, item };
  if (kind === 'awaiting-merge') return { kind, path, item, url };
  const reason = printable(
    `the pull request is closed or not one of the project: ${url}`,
  );
  return { kind, path, item, reason };
};

const undelivered = (
  { path, item }: Run,
  status: Status,
  content: string,
): Transition => {
  const said = printable(content);
  if (status.kind !== 'unknown')
    return { kind: 'blocked', path, item, reason: said };
  const reason = `ended with an unknown status: ${said}`;
  return { kind: 'halted', path, item, reason };
};

// None when its run goes on in a new session.
const yieldOutcome = (
  { home, project }: Start,
  run: Run,
  runId: string,
): Transition | undefined => {
  const { path, item, stateDir } = run;
  if (joinedRun(readJoinPrompt(stateDir) ?? '') !== runId) {
    const reason = `yielded, but its resume.prompt does not name the run ${runId}`;
    return { kind: 'blocked', path, item, reason };
  }
  const excess = excessOf(home, project, run);
  return excess && cappedOutcome(home, run, excess);
};

const reportedEnd = (start: Start, run: Run): End => {
  const { gh, home } = start;
  const { name, path, item, stateDir, cleans } = run;
  if (!holdsStatus(stateDir))
    throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
  const content = readStatus(stateDir);
  const status = parseStatus(content);
  if (cleans !== undefined)
    return { status, outcome: cleanupOutcome(home, run) };
  if (status.kind === 'yielded')
    return { status, outcome: yieldOutcome(start, run, status.runId) };
  const url = deliveryOf(status);
  if (url !== undefined)
    return { status, outcome: deliveryOutcome(gh, { path, item, url }) };
  return { status, outcome: undelivered(run, status, content) };
};

// The files of a yield are removed right before the launch of the next session.
const isJoining = (run: Run): boolean =>
  joinAfter(run) !== undefined && !holdsStatus(run.stateDir);

const endOf = (start: Start, run: Run): End => {
  const halt = changedCopyHalt(start.home, run);
  if (halt !== undefined) return { outcome: halt };
  return isCutCleanup(run) || isJoining(run)
    ? { outcome: undefined }
    : reportedEnd(start, run);
};

const hasOutcome = ({ item, since }: Run): boolean =>
  since.some(
    (event) =>
      OUTCOMES.includes(event.kind) && 'item' in event && event.item === item,
  );

const journalEnd = (start: Start, run: Run): void => {
  const { home } = start;
  if (hasOutcome(run)) return;
  const { path } = run;
  const { status, outcome } = endOf(start, run);
  const last = stillUnsettled(home, run);
  if (last === undefined || hasOutcome(last)) return;
  const journal = journalPath(home);
  if (status !== undefined && openRun(home, path) !== undefined)
    appendEvent(journal, { kind: 'status', path, status });
  if (outcome !== undefined) appendEvent(journal, outcome);
  if (status !== undefined && run.cleans !== undefined) tellCleanup(run);
};

const stopCauseOf = ({ since }: Run): StopCause => {
  if (since.some(({ kind }) => kind === 'status')) return 'status';
  if (since.some(({ kind }) => kind === 'capped')) return 'cap';
  return since.some(({ kind }) => kind === 'halted') ? 'halt' : 'pause';
};

const settleRun = async (
  { claude, home }: Start,
  ended: Run,
): Promise<void> => {
  const run = stillUnsettled(home, ended);
  if (run === undefined) return;
  const cause = stopCauseOf(run);
  const isDue = joinAfter(run) !== undefined;
  const pid = pidOf(claude, run.fullId);
  // A retry may have resumed the session while `claude` answered.
  if (stillUnsettled(home, run) === undefined) return;
  stopSession(claude, home, run, cause);
  // The listing can drop the pid before the exit: a time stands for it then.
  if (isDue && pid === undefined) await delay(EXIT_LIMIT_MS);
  await settleAfterExit(home, run, pid);
  if (cause === 'status' && run.cleans === undefined && !isDue)
    recordRunId(home, run);
};

const endRun = async (start: Start, run: Run | undefined): Promise<void> => {
  if (run === undefined) return;
  journalEnd(start, run);
  await settleRun(start, run);
};

const recordEnd = (run: Start): Promise<void> =>
  endRun(run, openRun(run.home, run.project.path));

const heldIn = ({ home, project }: Start): ProjectState | undefined =>
  heldState(readJournalSoFar(journalPath(home)), project.path);

const awaitedIn = (run: Start): AwaitingMerge | undefined => {
  if (heldIn(run)?.state !== 'waiting') return undefined;
  const events = readJournalSoFar(journalPath(run.home));
  return awaitedMerge(events, run.project.path);
};

const lookAtMerge = async (
  run: Ordered,
  merge: AwaitingMerge,
): Promise<void> => {
  const outcome = deliveryOutcome(run.gh, merge);
  // Another start may have written its outcome while `gh` answered.
  if (awaitedIn(run)?.at !== merge.at) return;
  if (outcome.kind !== 'awaiting-merge')
    return appendEvent(journalPath(run.home), outcome);
  run.awake.release();
  await delay(MERGE_POLL_INTERVAL_MS);
  // Another start may have launched an item during the delay: this throws then.
  await recordEnd(run);
};

const mergeDecided = async (run: Ordered): Promise<void> => {
  const held = heldIn(run);
  if (held?.state !== 'waiting') return;
  tell(run.home, run.project, held);
  let merge = awaitedIn(run);
  while (merge !== undefined) {
    await lookAtMerge(run, merge);
    merge = awaitedIn(run);
  }
};

const startsOf = ({ home, project }: Start): number =>
  readJournalSoFar(journalPath(home)).filter(
    (event) => event.kind === 'start' && event.path === project.path,
  ).length;

// Two starts that end the same run would launch the next item at the same time.
const refuseReplaced = (run: Ordered): void => {
  if (startsOf(run) > run.order)
    throw new Error(`a newer craftory start took over ${run.project.name}`);
};

// It takes seconds: each reading of the journal that a launch needs comes after it.
const refuseFailingCli = async ({
  claude,
  home,
  project,
}: Start): Promise<void> => {
  if (hasPassed(claude, home)) return;
  await checkCli({ claude, home, project });
  const checked = lastCheck(home);
  if (checked?.failure === undefined) return;
  const { problem, fix } = checked.failure;
  const reason = `claude ${checked.version}: ${problem}`;
  tell(home, project, { state: 'halted', reason, endedBy: fix });
  throw new Error(`${project.name} is halted: ${reason}`);
};

const tellUntested = ({ claude }: Start): void => {
  const warning = untestedWarning(claude);
  if (warning !== undefined) console.log(warning);
};

const silentRun = (run: Ordered, stateDir: string): Run | undefined => {
  refuseReplaced(run);
  if (holdsStatus(stateDir)) return undefined;
  const open = openRun(run.home, run.project.path);
  if (open === undefined || isHookCopyChanged(run.home, open)) return undefined;
  return open;
};

const stopAtCap = async (
  run: Ordered,
  open: Run | undefined,
): Promise<void> => {
  const { claude, home, project } = run;
  const excess = open && excessOf(home, project, open);
  if (open === undefined || excess === undefined) return;
  console.log(`${open.name} stops: ${excess.reason}`);
  await cutOpenRun({ claude, home }, open, {
    cause: 'cap',
    refuse: () => refuseReplaced(run),
    outcomeOf: (ended) => cappedOutcome(home, ended, excess),
  });
};

const silentRunAtNextLook = async (
  run: Ordered,
  stateDir: string,
): Promise<Run | undefined> => {
  let open = silentRun(run, stateDir);
  for (let poll = 0; poll < POLLS_PER_LOOK && open !== undefined; poll += 1) {
    await delay(POLL_INTERVAL_MS);
    await stopAtCap(run, silentRun(run, stateDir));
    open = silentRun(run, stateDir);
  }
  return open;
};

// `craftory pause --now` may cut the run while `claude` answers, before or during the resume.
const resumeRun = (
  run: Ordered,
  stopped: Run,
  resume: (claude: string, home: string, run: Run) => void,
): void => {
  const { claude, home } = run;
  if (silentRun(run, stopped.stateDir) === undefined) return;
  resume(claude, home, stopped);
  if (openRun(home, stopped.path) === undefined)
    stopSession(claude, home, stopped, 'pause');
};

const stopAndExit = async (
  run: Ordered,
  old: Run,
  cause: 'retry' | 'discard' | 'stall',
): Promise<void> => {
  const { claude, home } = run;
  const pid = pidOf(claude, old.fullId);
  refuseReplaced(run);
  stopSession(claude, home, old, cause);
  await exited(pid);
};

type Read = Pick<Scope, 'events' | 'path'>;

const isPause = ({ kind }: JournalEvent): boolean => kind === 'pause';

const holdsBack = (event: JournalEvent, item: string): boolean =>
  isPause(event) ||
  ((event.kind === 'park' || event.kind === 'skip') && event.item === item);

// An order given since these events were read is not in them.
const orderSince = (
  { home }: Start,
  { events, path }: Read,
  isOrder: (event: JournalEvent) => boolean,
): JournalEvent | undefined =>
  readJournalSoFar(journalPath(home))
    .slice(events.length)
    .find((event) => 'path' in event && event.path === path && isOrder(event));

const refuseHeldBack = (run: Start, scope: Read, item: string): void => {
  const order = orderSince(run, scope, (event) => holdsBack(event, item));
  if (order !== undefined)
    throw new Error(
      `craftory ${order.kind} came before the launch of ${item}: craftory start goes on`,
    );
};

// A park or a skip of the item stops no retry: given before the start, it does not either.
const refusePaused = (run: Start, read: Read, item: string): void => {
  if (orderSince(run, read, isPause) !== undefined)
    throw new Error(
      `craftory pause came before the resume of ${item}: craftory start goes on`,
    );
};

// A retry cut before its resume is carried out from its first step.
const carryOutRetry = async (run: Ordered, open: Run): Promise<void> => {
  const { path, item } = open;
  const events = readJournalSoFar(journalPath(run.home));
  await refuseFailingCli(run);
  refuseReplaced(run);
  // `craftory pause --now` may have cut the run during the check.
  if (openRun(run.home, path) === undefined) return;
  // It cuts no run that still holds a status: its order is then the only sign.
  refusePaused(run, { events, path }, item);
  removeStatus(open.stateDir);
  await stopAndExit(run, open, 'retry');
  resumeRun(run, open, resumeRetried);
};

const resumeDead = async (run: Ordered, open: Run): Promise<void> => {
  // At the limit nothing is launched: nothing is checked.
  if (resumesOf(run.home, open) < RESUME_LIMIT) await refuseFailingCli(run);
  resumeRun(run, open, resumeCrashed);
};

// `claude` takes time: the run may be over, or another start may have it.
const canAsk = (
  run: Ordered,
  open: Run,
  listed: ListedSession | undefined,
): listed is ListedSession =>
  livenessOf(listed) === 'alive' && silentRun(run, open.stateDir) !== undefined;

const tellLook = (
  run: Ordered,
  open: Run,
  listed: ListedSession | undefined,
  told: Told,
): Told => {
  const isOpen = canAsk(run, open, listed);
  if (isOpen) recordSilence(run.home, run.project, open, listed);
  const silence = silenceOf(livenessOf(listed), run.home, open);
  if (silence !== undefined && silence !== told.silence) console.log(silence);
  if (!isOpen) return { ...told, silence };
  recordAsks(run.home, open, listed);
  const asks = pendingAsks(run.home, open.fullId).filter(
    ({ since }) => !told.asks.includes(since),
  );
  for (const ask of asks) console.log(askLine(open, ask));
  return { silence, asks: [...told.asks, ...asks.map(({ since }) => since)] };
};

const stalledNow = (
  run: Ordered,
  open: Run,
  listed: ListedSession | undefined,
): Boundary | undefined =>
  canAsk(run, open, listed)
    ? stalledBoundary(run.home, run.project, open, listed)
    : undefined;

// The line is the one of a yield whose status was read: the join follows it.
const yieldStalled = async (
  run: Ordered,
  open: Run,
  { runId, phase }: Boundary,
): Promise<void> => {
  const { name, path } = open;
  console.log(`${name} stops: it stalled at the boundary before ${phase}`);
  const status = { kind: 'yielded', runId, phase } as const;
  appendEvent(journalPath(run.home), { kind: 'status', path, status });
  await settleRun(run, open);
};

const continueStalled = async (
  run: Ordered,
  open: Run,
  boundary: Boundary,
): Promise<void> => {
  await stopAndExit(run, open, 'stall');
  resumeRun(run, open, resumeStalled(boundary));
};

const passStalled = async (
  run: Ordered,
  open: Run,
  listed: ListedSession | undefined,
): Promise<void> => {
  if (stalledNow(run, open, listed) === undefined) return;
  await refuseFailingCli(run);
  // The session may have gone on during the check.
  const boundary = stalledNow(run, open, listed);
  if (boundary === undefined) return;
  const pass = boundary.mode === 'split' ? yieldStalled : continueStalled;
  await pass(run, open, boundary);
};

const stayAwake = ({ awake, project }: Ordered): void => {
  if (keepAwakeOf(project) === 'always') awake.hold();
};

const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
  stayAwake(run);
  let told: Told = { silence: undefined, asks: [] };
  let deadLooks = 0;
  let open = await silentRunAtNextLook(run, stateDir);
  while (open !== undefined) {
    keepRecord(run.home, open);
    cutEvents(run.home);
    const listed = listedSession(run.claude, open.fullId);
    told = tellLook(run, open, listed, told);
    deadLooks = livenessOf(listed) === 'dead' ? deadLooks + 1 : 0;
    if (deadLooks * LOOK_INTERVAL_MS > GRACE_PERIOD_MS) {
      await resumeDead(run, open);
      deadLooks = 0;
    }
    await passStalled(run, open, listed);
    open = await silentRunAtNextLook(run, stateDir);
  }
};

// A pause takes effect at the end of a session, and the next start joins the run.
// A halt cannot hold it back: the one of an item that was retried still stands.
const dueJoin = (run: Ordered): Join | undefined => {
  refuseReplaced(run);
  const { home, project } = run;
  const events = readJournalSoFar(journalPath(home));
  if (pausedState(events, project.path) !== undefined) return undefined;
  const last = unsettledHandOff(home, project.path);
  return last && joinAfter(last);
};

const haltJoin = (home: string, join: Join, halt: Transition): void => {
  appendEvent(journalPath(home), halt);
  settle(home, join);
};

// Launches nothing when the session of the join was found, or when an order holds it back.
const launchDue = (run: Ordered): void => {
  const join = dueJoin(run);
  if (join === undefined) return;
  const halt = changedCopyHalt(run.home, join);
  if (halt !== undefined) {
    haltJoin(run.home, join, halt);
    return;
  }
  const { item, runId, session, stateDir } = join;
  console.log(`the run ${runId} of ${item} goes on in a new session`);
  // With no session line, a status is the one of the join itself, and nobody read it.
  if (session !== undefined) removeYield(stateDir);
  launchJoin(run, join);
};

const joinYielded = async (run: Ordered): Promise<void> => {
  let due = dueJoin(run);
  while (due !== undefined) {
    const { path, stateDir } = due;
    await refuseFailingCli(run);
    // Another start may have launched this join since.
    await findLaunched(run.claude, run.home, path);
    launchDue(run);
    await handedOff(run, stateDir);
    await recordEnd(run);
    due = dueJoin(run);
  }
};

const adopt = async (run: Ordered, last: Run): Promise<void> => {
  const { name, stateDir } = last;
  if (isRetryPending(last)) await carryOutRetry(run, last);
  if (silentRun(run, stateDir) === undefined) return;
  console.log(`${name} is already building: start waits for its status`);
  await handedOff(run, stateDir);
};

const freshScope = ({ home, project }: Start): Scope => {
  const { path, backlog } = project;
  fetchDefaultBranch(path);
  const items = readItems(readFromDefaultBranch(path, backlog));
  const events = readJournalSoFar(journalPath(home));
  return { events, path, items, autoAccept: autoAcceptOf(project) };
};

const recordScope = (home: string, scope: Scope): void => {
  recordBacklog(home, scope);
  recordCuts(home, scope);
};

const refuseStopped = ({ events, path }: Scope, item: string): void => {
  const last = standingEvent(events, path, item);
  if (last !== undefined && 'reason' in last)
    throw new Error(`${item} is ${last.kind}: ${last.reason}`);
};

const itemToBuild = (
  { project }: Start,
  scope: Scope,
  prompt?: string,
): string | undefined =>
  restingState(scope, onBlockedOf(project)) === undefined
    ? nextItem(scope, prompt)
    : undefined;

const tellRest = ({ home, project }: Start, scope: Scope): void => {
  const state = restingState(scope, onBlockedOf(project));
  if (state === undefined) tellPassedOver(project, scope);
  else tell(home, project, state);
};

const namedItem = (run: Start, item?: string): string | undefined =>
  heldIn(run) === undefined ? item : undefined;

// Another start may have launched an item while this one waited for a session to exit.
const refuseBuilding = (run: Ordered): void => {
  refuseReplaced(run);
  const { home, project } = run;
  const building = unsettledHandOff(home, project.path);
  if (building !== undefined)
    throw new Error(`an item is building: ${building.name}`);
};

const leftoversIn = (run: Start): Leftovers | undefined =>
  heldIn(run) === undefined
    ? leftoversOf(run.home, run.project.path)
    : undefined;

// With no run id, nothing is launched: nothing is checked.
const leftoversOnceChecked = async (
  run: Start,
): Promise<Leftovers | undefined> => {
  if (leftoversIn(run)?.runId !== undefined) await refuseFailingCli(run);
  return leftoversIn(run);
};

const cleanUp = async (run: Ordered): Promise<void> => {
  const found = await leftoversOnceChecked(run);
  // The owner may have the old session open in this worktree.
  if (found?.cause === 'discard' && !isUnlisted(run.claude, found.run.fullId))
    await stopAndExit(run, found.run, 'discard');
  const leftovers = leftoversIn(run);
  if (leftovers === undefined) return;
  const { run: old, runId, cause } = leftovers;
  if (runId === undefined) {
    // What a discard left is told when its item is built again.
    if (cause === 'merge') tellKept(old);
    return;
  }
  refuseBuilding(run);
  const stateDir = newStateDir(run.home);
  launchCleanup({ ...run, stateDir }, { run: old, runId, cause });
  await handedOff(run, stateDir);
  await recordEnd(run);
};

const build = async (
  run: Ordered,
  item: string,
  stateDir: string,
): Promise<void> => {
  tellKeptByDiscard(run.home, run.project.path, item);
  tellUntested(run);
  launchCraft({ ...run, item, stateDir });
  await handedOff(run, stateDir);
  await recordEnd(run);
  await joinYielded(run);
  await mergeDecided(run);
  await cleanUp(run);
};

// The owner or another start can act while the transcripts are read: each check comes after.
const refuseToLaunch = (run: Ordered, scope: Scope, item: string): void => {
  const budget = itemBudget(run.home, run.project, item);
  refuseBuilding(run);
  refuseHeldBack(run, scope, item);
  refuseSpent(budget, item);
  refuse(openRefusal(run.home, run.project.path, item));
};

const tellElected = (run: Start, scope: Scope, election?: Election): void => {
  if (election !== undefined) recordElection(run.home, scope, election);
  tellRest(run, scope);
};

const endTurn = (
  run: Start,
  scope: Scope,
  { item, stateDir, election }: Turn,
): void => {
  tellElected(run, scope, election);
  if (isPassedOver(run.project, scope, item)) return;
  refuseStopped(scope, item);
  // A cut run leaves no status, even when its item was accepted again since.
  if (!holdsStatus(stateDir)) throw new Error(`the run of ${item} was cut`);
};

// Answers the offer that it recorded, if any.
const offerToLaunch = async (
  run: Ordered,
  scope: Scope,
  item: string,
): Promise<Offer | undefined> => {
  await refuseFailingCli(run);
  const offer = offerOf(run.home, run.project, scope.items, item);
  refuseToLaunch(run, scope, item);
  if (offer !== undefined) recordOffer(run.home, run.project, offer);
  return offer;
};

// An item that was passed over is blocked still at the end, unless the owner gave an order or ticked it.
const refuseLeftBlocked = (scope: Scope, built: readonly string[]): void => {
  const open = built.filter(
    (id) => !scope.items.some((item) => item.id === id && item.done),
  );
  for (const id of open) refuseStopped(scope, id);
};

const buildFrom = async (
  run: Ordered,
  fetched: Scope,
  first?: string,
): Promise<void> => {
  let scope = fetched;
  let item = first;
  let built: readonly string[] = [];
  while (item !== undefined) {
    if ((await offerToLaunch(run, scope, item))?.needsApproval) break;
    const stateDir = newStateDir(run.home);
    await build(run, item, stateDir);
    built = [...built, item];
    scope = freshScope(run);
    recordScope(run.home, scope);
    const election = readElection(stateDir);
    endTurn(run, scope, { item, stateDir, election });
    item = itemToBuild(run, scope, election?.prompt);
  }
  refuseLeftBlocked(scope, built);
};

const buildNext = (run: Ordered, scope: Scope): Promise<void> => {
  const last = lastHandOff(run.home, scope.path);
  const election = last && readElection(last.stateDir);
  tellElected(run, scope, election);
  return buildFrom(
    run,
    scope,
    itemToBuild(run, scope, last && promptAfter(last)),
  );
};

const recordStart = ({ home, project }: Start): void =>
  appendEvent(journalPath(home), {
    kind: 'start',
    path: project.path,
    ...autoCompactWindowOf(project),
    origin: 'cli',
  });

const buildProject = async (run: Ordered): Promise<void> => {
  const { claude, home, project, item } = run;
  const { path } = project;
  await findLaunched(claude, home, path);
  const last = unsettledRun(home, path);
  const ended = unsettledHandOff(home, path) ?? awaitedIn(run);
  if (last !== undefined) await adopt(run, last);
  await endRun(run, unsettledRun(home, path));
  await joinYielded(run);
  await mergeDecided(run);
  await cleanUp(run);
  const scope = freshScope(run);
  recordScope(home, scope);
  // The item that ended above is the one asked for: it is not built a second time.
  const wanted = ended?.item === item ? undefined : item;
  const named = namedItem(run, wanted ?? itemToRebuild(home, path));
  if (named !== undefined) return buildFrom(run, scope, named);
  return buildNext(run, scope);
};

export const start = async (asked: Start): Promise<void> => {
  capsOf(asked.project);
  recordStart(asked);
  const awake = awakeBy(asked.caffeinate);
  try {
    await buildProject({ ...asked, order: startsOf(asked), awake });
  } finally {
    awake.release();
  }
};
