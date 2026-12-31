import { journalPath } from './home.ts';
import { readJournalSoFar } from './journal.ts';
import { resumeSession } from './session-host.ts';

type CrashedRun = {
  readonly name: string;
  readonly path: string;
  readonly shortId: string;
  readonly fullId: string;
};

// The supervisor of Claude Code may restart a dead session by itself.
export const GRACE_PERIOD_MS = 90_000;
export const RESUME_LIMIT = 2;
const RESUME_MESSAGE =
  'Your session ended before the run did. Check the state of the work, then continue the same run to its end. If you were waiting for an answer from the owner, ask again: do not answer in their place.';

// A retry starts the count again. A stall is no crash.
export const resumesOf = (
  home: string,
  { path, fullId }: Pick<CrashedRun, 'path' | 'fullId'>,
): number => {
  const resumes = readJournalSoFar(journalPath(home))
    .filter((event) => event.kind === 'resume')
    .filter((event) => event.path === path && event.fullId === fullId)
    .filter(({ cause }) => cause !== 'stall');
  const retried = resumes.findLastIndex(({ cause }) => cause === 'retry');
  return resumes.slice(retried + 1).length;
};

export const resumeCrashed = (
  claude: string,
  home: string,
  run: CrashedRun,
): void => {
  const resumes = resumesOf(home, run);
  if (resumes >= RESUME_LIMIT) return;
  console.log(
    `${run.name} is resumed after a crash, ${resumes + 1} of ${RESUME_LIMIT}`,
  );
  resumeSession(claude, home, run, { cause: 'crash', message: RESUME_MESSAGE });
};
