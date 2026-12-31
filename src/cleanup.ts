import { basename } from 'node:path';
import { entriesOf } from './approvals.ts';
import { autoCompactWindowOf } from './auto-compact-window.ts';
import { findRunId } from './craft.ts';
import {
  isOver,
  lastItemRun,
  lastRunOf,
  linesOf,
  type Run,
} from './hand-off.ts';
import { journalPath } from './home.ts';
import { copyHooks, hookHash } from './hook-copy.ts';
import { appendEvent, type JournalEvent, type Transition } from './journal.ts';
import { printable } from './printable.ts';
import type { Project } from './registry.ts';
import { standingEvent } from './scope.ts';
import { launchSession, nextName } from './session-host.ts';
import { sessionSettings } from './session-settings.ts';
import { readStatus } from './state-dir.ts';
import { parseStatus, type Status } from './status.ts';

export type Leftovers = {
  readonly run: Run;
  readonly runId: string | undefined;
  readonly cause: 'merge' | 'discard';
};
// The leftovers that a session can be told of.
type NamedLeftovers = Leftovers & { readonly runId: string };

// Why start does not launch an item, and the order that changes it.
export type Refusal = {
  readonly reason: string;
  readonly endedBy: string;
  readonly effect: string;
};

type Discard = Extract<JournalEvent, { readonly kind: 'discard' }>;

type CleanupLaunch = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly stateDir: string;
};

const PURPOSE = 'cleanup';
const PUSH_ENTRY = 'push=';
const NAME_SEPARATOR = '-';
const LINE_END = '\n';

const reportWith = (line: string): string =>
  `printf '%s\\n' '${line}' > "$CRAFT_DRIVER_STATE/status.tmp" && mv "$CRAFT_DRIVER_STATE/status.tmp" "$CRAFT_DRIVER_STATE/status"`;

const mergeSteps = (runId: string): readonly string[] => [
  `The owner merged the pull request of the craft run ${runId}. Remove its worktree and its local branch.`,
  'First check that this pull request is merged and holds every commit of the local branch. If not, change nothing and end blocked.',
  '1. Remove the worktree with git worktree remove.',
  '2. Delete the local branch.',
];

const discardSteps = (runId: string, { stateDir }: Run): readonly string[] => [
  `The owner discards the craft run ${runId}. Remove what it left, so that a new run can take the same names.`,
  '1. Remove the worktree with git worktree remove.',
  `2. Keep its commits: rename the local branch to discarded/${runId}-${basename(stateDir)}.`,
  '3. Close the pull request of the branch if one is open, then delete the remote branch if there is one.',
  `4. Last, remove the ledger: the files craft-runs/${runId}.* in the directory that git rev-parse --git-common-dir prints.`,
];

const promptFor = ({ run, runId, cause }: NamedLeftovers): string =>
  [
    ...(cause === 'merge' ? mergeSteps(runId) : discardSteps(runId, run)),
    '',
    `The branch is <type>/${runId}: git worktree list shows it with its worktree. Touch nothing of another run. What is already gone is fine.`,
    'Never force the removal of a worktree. When a command refuses, stop there and end blocked. Ask no question: nobody answers.',
    'Your last tool call is one of these two. The reason is one line, with no quote.',
    reportWith('FINISHED'),
    reportWith('BLOCKED cleanup: <reason>'),
  ].join(LINE_END);

// The lines of the last cleanup of a run, up to its end. A cleanup that never started has none.
// A new discard asks for a new cleanup.
const cleanupLines = (
  home: string,
  { path, stateDir }: Run,
): readonly JournalEvent[] => {
  const events = linesOf(home, path);
  const last = events.findLastIndex(
    (event) =>
      (event.kind === 'cleanup' && event.cleans === stateDir) ||
      (event.kind === 'discard' && event.stateDir === stateDir),
  );
  if (events[last]?.kind !== 'cleanup') return [];
  const lines = events.slice(last);
  const end = lines.findIndex(
    ({ kind }) => kind === 'status' || kind === 'settled',
  );
  return lines.slice(0, end + 1);
};

const cleanupStatus = (home: string, run: Run): Status | undefined =>
  cleanupLines(home, run).find((line) => line.kind === 'status')?.status;

// One that was stopped at its cap would spend as much again.
const isCleanupOver = (home: string, run: Run): boolean =>
  cleanupLines(home, run).some(
    (line) =>
      line.kind === 'status' || (line.kind === 'stop' && line.cause === 'cap'),
  );

export const discardOf = (
  home: string,
  { path, stateDir }: Run,
): Discard | undefined =>
  linesOf(home, path)
    .filter((event) => event.kind === 'discard')
    .findLast((event) => event.stateDir === stateDir);

// No session can be told what a run with no id left: its discard needs no cleanup.
const needsNoCleanup = (home: string, run: Run): boolean => {
  const discard = discardOf(home, run);
  return discard !== undefined && discard.runId === undefined;
};

export const isCleaned = (home: string, run: Run): boolean =>
  needsNoCleanup(home, run) || cleanupStatus(home, run)?.kind === 'cleaned';

// A later launch or retry, or a later order on the item, ends the order.
export const pendingDiscard = (
  home: string,
  path: string,
): Discard | undefined => {
  const events = linesOf(home, path);
  const last = events.findLast(({ kind }) =>
    ['discard', 'launch', 'retry'].includes(kind),
  );
  if (last?.kind !== 'discard') return undefined;
  return standingEvent(events, path, last.item) === last ? last : undefined;
};

// craft removes what a run left when it merges by itself: the status is then `FINISHED`.
const mergedByOwner = (home: string, path: string): Run | undefined => {
  const run = lastItemRun(home, path);
  const isDone = run?.since.some(
    (event) => event.kind === 'done' && event.item === run.item,
  );
  const end = run?.since.find((event) => event.kind === 'status');
  return isDone && end?.status.kind !== 'finished' ? run : undefined;
};

export const leftoversOf = (
  home: string,
  path: string,
): Leftovers | undefined => {
  const discard = pendingDiscard(home, path);
  const run =
    discard === undefined
      ? mergedByOwner(home, path)
      : lastRunOf(home, path, discard.item);
  if (run === undefined || isCleanupOver(home, run)) return undefined;
  if (discard !== undefined)
    return { run, runId: discard.runId, cause: 'discard' };
  return { run, runId: findRunId(home, run), cause: 'merge' };
};

const discardedRun = (home: string, path: string): Run | undefined => {
  const item = pendingDiscard(home, path)?.item;
  return item === undefined ? undefined : lastRunOf(home, path, item);
};

export const itemToRebuild = (
  home: string,
  path: string,
): string | undefined => {
  const run = discardedRun(home, path);
  return run && isCleaned(home, run) ? run.item : undefined;
};

// The item that a start builds before any other, once what its run left is removed.
export const itemOfDiscard = (
  home: string,
  path: string,
): string | undefined => {
  const run = discardedRun(home, path);
  return run && !isCleanupOver(home, run)
    ? run.item
    : itemToRebuild(home, path);
};

export const openRefusal = (
  home: string,
  path: string,
  item: string,
): Refusal | undefined => {
  const last = lastRunOf(home, path, item);
  if (last === undefined || isCleaned(home, last)) return undefined;
  const endedBy = `craftory retry ${item}`;
  if (discardOf(home, last) !== undefined)
    return {
      reason: `what the run of ${item} left is not removed`,
      endedBy,
      effect: 'discards it again',
    };
  if (isOver(last.stateDir)) return undefined;
  return {
    reason: `the run of ${item} is still open`,
    endedBy,
    effect: 'continues it',
  };
};

export const refuse = (refusal: Refusal | undefined): void => {
  if (refusal === undefined) return;
  const { reason, endedBy, effect } = refusal;
  throw new Error(`${reason}: ${endedBy} ${effect}`);
};

// After a merge the item is done: a cleanup that failed changes nothing for it.
export const cleanupOutcome = (
  home: string,
  { path, item, stateDir }: Run,
): Transition | undefined => {
  const content = readStatus(stateDir);
  if (parseStatus(content).kind === 'cleaned') return undefined;
  if (pendingDiscard(home, path) === undefined) return undefined;
  return { kind: 'blocked', path, item, reason: printable(content) };
};

export const tellKept = ({ name }: Run): void =>
  console.log(`what ${name} left is not removed: no run id in its transcript`);

export const tellKeptByDiscard = (
  home: string,
  path: string,
  item: string,
): void => {
  const last = lastRunOf(home, path, item);
  if (last !== undefined && needsNoCleanup(home, last)) tellKept(last);
};

export const tellCleanup = ({ name, stateDir }: Run): void => {
  const content = readStatus(stateDir);
  if (parseStatus(content).kind === 'cleaned') return;
  console.log(`${name} left something: ${printable(content)}`);
};

// A discard deletes the remote branch, which can be a push. A cleanup after a merge sends nothing.
const approvalsFor = (
  cause: Leftovers['cause'],
  { policy }: Project,
): readonly string[] =>
  cause === 'discard'
    ? entriesOf(policy).filter((entry) => entry.startsWith(PUSH_ENTRY))
    : [];

export const launchCleanup = (
  { claude, home, project, stateDir }: CleanupLaunch,
  leftovers: NamedLeftovers,
): void => {
  const { item, stateDir: cleans } = leftovers.run;
  const { path } = project;
  const prompt = promptFor(leftovers);
  const name = nextName(home, project, [PURPOSE, item].join(NAME_SEPARATOR));
  copyHooks(home, stateDir);
  appendEvent(journalPath(home), {
    kind: 'cleanup',
    path,
    item,
    name,
    prompt,
    stateDir,
    cleans,
    hooks: hookHash(home, stateDir),
  });
  const approvals = approvalsFor(leftovers.cause, project);
  const window = autoCompactWindowOf(project);
  const settings = sessionSettings(home, stateDir, approvals, window);
  launchSession({ claude, home, project, name, prompt, settings });
};
