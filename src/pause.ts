import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';
import type { Project } from './registry.ts';
import { stopSession } from './session-host.ts';
import { openRun } from './start.ts';
import { holdsStatus } from './state-dir.ts';

const CUT = 'cut by craftory pause --now';

export const cutRun = (
  claude: string,
  home: string,
  { path }: Project,
): void => {
  const run = openRun(home, path);
  if (run === undefined || holdsStatus(run.stateDir)) return;
  const { item, shortId, stateDir } = run;
  stopSession(claude, path, shortId);
  if (holdsStatus(stateDir)) return;
  appendEvent(journalPath(home), { kind: 'blocked', path, item, reason: CUT });
};
