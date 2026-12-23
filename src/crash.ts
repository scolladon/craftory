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

export const resumesOf = (
  home: string,
  { path, fullId }: Pick<CrashedRun, 'path' | 'fullId'>,
): number =>
  readJournalSoFar(journalPath(home)).filter(
    (event) =>
      event.kind === 'resume' && event.path === path && event.fullId === fullId,
  ).length;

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
  resumeSession(claude, home, run);
};
