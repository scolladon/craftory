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

const confirmDiscard = async (
  { home, confirm }: Host,
  { name, path, item }: Run,
): Promise<void> => {
  const seen = linesOf(home, path).length;
  await confirm(`discard ${name} and build ${item} again`);
  // An answer can take hours: a start may have gone on, or ended this run.
  if (linesOf(home, path).length > seen)
    throw new Error(
      'nothing changed: the project went on before your yes, give the order again',
    );
};

const appendDiscard = (
  home: string,
  { path, item, stateDir }: Run,
  runId: string | undefined,
): void =>
  appendEvent(journalPath(home), {
    kind: 'discard',
    path,
    item,
    stateDir,
    origin: 'cli',
    ...(runId === undefined ? {} : { runId }),
  });

const orderFresh = async (
  host: Host,
  run: Run,
  message: string | undefined,
): Promise<void> => {
  const { home } = host;
  if (message !== undefined)
    throw new Error(`a new run of ${run.item} takes no message`);
  refuseSecondDiscard(home, run);
  // The transcript may be gone since the first discard.
  const runId = discardOf(home, run)?.runId ?? runIdIfAny(home, run);
  await confirmDiscard(host, run);
  appendDiscard(home, run, runId);
};

const refuseLost = ({ claude, home }: Host, run: Run): void => {
  const { name, item, fullId } = run;
  const discard = `craftory retry --fresh ${item} discards its run`;
  if (isHookCopyChanged(home, run))
    throw new Error(`the hook copy of ${name} changed: ${discard}`);
  if (isUnlisted(claude, fullId))
    throw new Error(`the session of ${item} is no longer listed: ${discard}`);
};

const orderContinued = (
  host: Host,
  run: Run,
  message: string | undefined,
): void => {
  const { home } = host;
  const { path, stateDir } = run;
  refuseLost(host, run);
  // Another start may have gone on while `claude` answered.
  refuseBusy(home, path);
  const words = message === undefined ? {} : { message };
  appendEvent(journalPath(home), {
    kind: 'retry',
    path,
    stateDir,
    origin: 'cli',
    ...words,
  });
};

export const orderRetry = async (
  host: Host,
  project: Project,
  { item, message, mode }: RetryOrder,
): Promise<void> => {
  const { home } = host;
  const { path } = project;
  capsOf(project);
  refuseBusy(home, path);
  const run = runToRetry(home, path, item);
  const isFresh =
    mode === 'fresh' ||
    isOver(run.stateDir) ||
    discardOf(home, run) !== undefined;
  const order = isFresh ? orderFresh : orderContinued;
  await order(host, run, message);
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
