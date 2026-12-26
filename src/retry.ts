import { LIST_SEPARATOR } from './approvals.ts';
import { itemBudget, refuseNoRaise, refuseSpent } from './budget.ts';
import { capsOf } from './caps.ts';
import { discardOf, pendingDiscard } from './cleanup.ts';
import { runIdIfAny } from './craft.ts';
import {
  isOver,
  lastRunOf,
  linesOf,
  type Run,
  unsettledHandOff,
} from './hand-off.ts';
import { journalPath } from './home.ts';
import { isHookCopyChanged } from './hook-copy.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import type { Project } from './registry.ts';
import { awaitedMerge, isDoneAndHalted, standingOf } from './scope.ts';
import { isUnlisted, resumeSession } from './session-host.ts';

export type RetryOrder = {
  readonly item: string;
  readonly message: string | undefined;
  readonly mode: 'continue' | 'fresh';
  // In tokens. Undefined when the order raises no cap.
  readonly cap: number | undefined;
};

export type Host = {
  readonly claude: string;
  readonly home: string;
  // Throws when the owner does not say yes to the change.
  readonly confirm: (change: string) => Promise<void>;
};

const RETRY_MESSAGE =
  'The owner has removed what blocked this run. Continue the same run to its end.';
const PARAGRAPH = '\n\n';

const refuseBusy = (home: string, path: string): void => {
  const building = unsettledHandOff(home, path);
  if (building !== undefined)
    throw new Error(
      `${building.name} has not ended: craftory start goes on with it`,
    );
  const merge = awaitedMerge(readJournalSoFar(journalPath(home)), path);
  if (merge !== undefined)
    throw new Error(`${merge.item} waits for the merge of ${merge.url}`);
};

const runToRetry = (home: string, path: string, item: string): Run => {
  const run = lastRunOf(home, path, item);
  if (run === undefined) throw new Error(`${item} has no run to continue`);
  const events = readJournalSoFar(journalPath(home));
  if (isOver(run.stateDir) && standingOf(events, path, item) === 'done')
    throw new Error(`${item} is done`);
  if (isDoneAndHalted(events, path, item))
    throw new Error(`${item} is done: craftory skip ${item} ends its halt`);
  return run;
};

// Only the last discard of a project is carried out. A halt holds it back.
const refuseSecondDiscard = (home: string, { path, item }: Run): void => {
  const pending = pendingDiscard(home, path);
  if (pending !== undefined && pending.item !== item)
    throw new Error(
      `the discard of ${pending.item} has not ended: craftory start carries it out, craftory park ${pending.item} drops it`,
    );
};

const refuseOverCap = (
  home: string,
  project: Project,
  { item, cap }: RetryOrder,
): void => {
  const budget = itemBudget(home, project, item);
  if (cap === undefined) refuseSpent(budget, item);
  else refuseNoRaise(budget, item, cap);
};

const raiseOf = (
  home: string,
  project: Project,
  { item, cap }: RetryOrder,
): readonly string[] => {
  if (cap === undefined) return [];
  const { cap: held } = itemBudget(home, project, item);
  return [`raise the cap of ${item} from ${held} to ${cap} tokens`];
};

const refuseMoved = (home: string, path: string, seen: number): void => {
  if (linesOf(home, path).length > seen)
    throw new Error(
      'nothing changed: the project went on before your yes, give the order again',
    );
};

// An answer can take hours: a start may have gone on, or ended this run.
const confirmOrder = async (
  { home, confirm }: Host,
  { path }: Run,
  changes: readonly string[],
  refuse: () => void,
): Promise<void> => {
  const seen = linesOf(home, path).length;
  await confirm(changes.join(LIST_SEPARATOR));
  refuseMoved(home, path, seen);
  refuse();
  // `claude` may have been asked, and that takes time too.
  refuseMoved(home, path, seen);
};

const appendDiscard = (
  home: string,
  { path, item, stateDir }: Run,
  runId: string | undefined,
  cap: number | undefined,
): void =>
  appendEvent(journalPath(home), {
    kind: 'discard',
    path,
    item,
    stateDir,
    origin: 'cli',
    ...(runId === undefined ? {} : { runId }),
    ...(cap === undefined ? {} : { cap }),
  });

const orderFresh = async (
  host: Host,
  project: Project,
  run: Run,
  order: RetryOrder,
): Promise<void> => {
  const { home } = host;
  const { message, cap } = order;
  if (message !== undefined)
    throw new Error(`a new run of ${run.item} takes no message`);
  refuseSecondDiscard(home, run);
  // The transcript may be gone since the first discard.
  const runId = discardOf(home, run)?.runId ?? runIdIfAny(home, run);
  const discard = `discard ${run.name} and build ${run.item} again`;
  const changes = [discard, ...raiseOf(home, project, order)];
  await confirmOrder(host, run, changes, () =>
    refuseOverCap(home, project, order),
  );
  appendDiscard(home, run, runId, cap);
};

const refuseLost = (
  { claude, home }: Host,
  run: Run,
  { cap }: RetryOrder,
): void => {
  const { name, item, fullId } = run;
  const words = cap === undefined ? item : `--cap ${cap} ${item}`;
  const discard = `craftory retry --fresh ${words} discards its run`;
  if (isHookCopyChanged(home, run))
    throw new Error(`the hook copy of ${name} changed: ${discard}`);
  if (isUnlisted(claude, fullId))
    throw new Error(`the session of ${item} is no longer listed: ${discard}`);
};

const appendRetry = (
  home: string,
  { path, stateDir }: Run,
  { message, cap }: RetryOrder,
): void =>
  appendEvent(journalPath(home), {
    kind: 'retry',
    path,
    stateDir,
    origin: 'cli',
    ...(message === undefined ? {} : { message }),
    ...(cap === undefined ? {} : { cap }),
  });

const orderContinued = async (
  host: Host,
  project: Project,
  run: Run,
  order: RetryOrder,
): Promise<void> => {
  const { home } = host;
  refuseLost(host, run, order);
  // Another start may have gone on while `claude` answered.
  refuseBusy(home, run.path);
  const raise = raiseOf(home, project, order);
  if (raise.length > 0)
    await confirmOrder(host, run, raise, () => {
      refuseOverCap(home, project, order);
      refuseLost(host, run, order);
    });
  appendRetry(home, run, order);
};

export const orderRetry = async (
  host: Host,
  project: Project,
  order: RetryOrder,
): Promise<void> => {
  const { home } = host;
  const { item, mode } = order;
  capsOf(project);
  refuseBusy(home, project.path);
  const run = runToRetry(home, project.path, item);
  refuseOverCap(home, project, order);
  const isFresh =
    mode === 'fresh' ||
    isOver(run.stateDir) ||
    discardOf(home, run) !== undefined;
  const give = isFresh ? orderFresh : orderContinued;
  await give(host, project, run, order);
};

export const isRetryPending = ({ retry, since }: Run): boolean =>
  retry !== undefined && !since.some(({ kind }) => kind === 'resume');

export const resumeRetried = (claude: string, home: string, run: Run): void => {
  console.log(`${run.name} is resumed by a retry`);
  const words = run.retry?.message;
  const message =
    words === undefined
      ? RETRY_MESSAGE
      : [RETRY_MESSAGE, words].join(PARAGRAPH);
  resumeSession(claude, home, run, { cause: 'retry', message });
};
