import { openRun, type Run } from './hand-off.ts';
import { journalPath } from './home.ts';
import { changedCopyHalt } from './hook-copy.ts';
import { appendEvent, type Transition } from './journal.ts';
import { settleAfterExit } from './leftovers.ts';
import type { Project } from './registry.ts';
import { pidOf, stopSession } from './session-host.ts';
import { holdsStatus } from './state-dir.ts';

const CUT = 'cut by craftory pause --now';

// A cleanup that was cut is launched again by the next start.
const blockedByCut = ({ path, item, cleans }: Run): Transition | undefined =>
  cleans === undefined
    ? { kind: 'blocked', path, item, reason: CUT }
    : undefined;

export const cutRun = async (
  claude: string,
  home: string,
  { path }: Project,
): Promise<void> => {
  const run = openRun(home, path);
  if (run === undefined || holdsStatus(run.stateDir)) return;
  const pid = pidOf(claude, run.fullId);
  stopSession(claude, home, run, 'pause');
  if (holdsStatus(run.stateDir)) return;
  const outcome = changedCopyHalt(home, run) ?? blockedByCut(run);
  if (outcome !== undefined) appendEvent(journalPath(home), outcome);
  await settleAfterExit(home, run, pid);
};
