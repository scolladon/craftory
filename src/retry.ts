import { isOver, lastRunOf, type Run, unsettledHandOff } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import { printable } from './printable.ts';
import type { Project } from './registry.ts';
import { awaitedMerge } from './scope.ts';
import { resumeSession } from './session-host.ts';
import { readStatus } from './state-dir.ts';

export type RetryOrder = {
  readonly item: string;
  readonly message: string | undefined;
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

const stateDirToRetry = (home: string, path: string, item: string): string => {
  const run = lastRunOf(home, path, item);
  if (run === undefined) throw new Error(`${item} has no run to continue`);
  const { stateDir } = run;
  if (!isOver(stateDir)) return stateDir;
  const status = printable(readStatus(stateDir));
  throw new Error(`the run of ${item} is over: ${status}`);
};

export const orderRetry = (
  home: string,
  { path }: Project,
  { item, message }: RetryOrder,
): void => {
  refuseBusy(home, path);
  const stateDir = stateDirToRetry(home, path, item);
  const words = message === undefined ? {} : { message };
  appendEvent(journalPath(home), {
    kind: 'retry',
    path,
    stateDir,
    origin: 'cli',
    ...words,
  });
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
