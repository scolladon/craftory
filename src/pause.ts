import { openRun, settle } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';
import { endLeftovers } from './leftovers.ts';
import type { Project } from './registry.ts';
import { pidOf, stopSession } from './session-host.ts';
import { holdsStatus } from './state-dir.ts';

const CUT = 'cut by craftory pause --now';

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
  const { item } = run;
  appendEvent(journalPath(home), { kind: 'blocked', path, item, reason: CUT });
  await endLeftovers(home, run, pid);
  settle(home, run);
};
