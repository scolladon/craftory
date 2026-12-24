import { discardOf } from './cleanup.ts';
import { runIdOf } from './craft.ts';
import { isOver, lastRunOf, type Run, unsettledHandOff } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import type { Project } from './registry.ts';
import { awaitedMerge, standingOf } from './scope.ts';
import { resumeSession } from './session-host.ts';

export type RetryOrder = {
  readonly item: string;
  readonly message: string | undefined;
  readonly mode: 'continue' | 'fresh';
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
  return run;
};

const orderFresh = (
  home: string,
  run: Run,
  message: string | undefined,
): void => {
  const { path, item, stateDir, fullId } = run;
  if (message !== undefined)
    throw new Error(`a new run of ${item} takes no message`);
  // The transcript may be gone since the first discard.
  const runId = discardOf(home, run)?.runId ?? runIdOf(home, fullId);
  appendEvent(journalPath(home), {
    kind: 'discard',
    path,
    item,
    stateDir,
    runId,
    origin: 'cli',
  });
};

const orderContinued = (
  home: string,
  { path, stateDir }: Run,
  message: string | undefined,
): void => {
  const words = message === undefined ? {} : { message };
  appendEvent(journalPath(home), {
    kind: 'retry',
    path,
    stateDir,
    origin: 'cli',
    ...words,
  });
};

export const orderRetry = (
  home: string,
  { path }: Project,
  { item, message, mode }: RetryOrder,
): void => {
  refuseBusy(home, path);
  const run = runToRetry(home, path, item);
  const isFresh =
    mode === 'fresh' ||
    isOver(run.stateDir) ||
    discardOf(home, run) !== undefined;
  const order = isFresh ? orderFresh : orderContinued;
  order(home, run, message);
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
