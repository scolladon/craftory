import { openRun, type Run, stillUnsettled } from './hand-off.ts';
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

type Host = { readonly claude: string; readonly home: string };

type Cut = {
  readonly cause: 'pause' | 'cap';
  // Throws when another process took over: asked again after each answer of `claude`.
  readonly refuse?: () => void;
  readonly outcomeOf: (run: Run) => Transition | undefined;
};

// `claude` takes time: another start may have ended the run, and a status that came wins.
export const cutOpenRun = async (
  { claude, home }: Host,
  run: Run,
  { cause, refuse, outcomeOf }: Cut,
): Promise<void> => {
  const pid = pidOf(claude, run.fullId);
  if (stillUnsettled(home, run) === undefined) return;
  refuse?.();
  stopSession(claude, home, run, cause);
  if (holdsStatus(run.stateDir) || stillUnsettled(home, run) === undefined)
    return;
  refuse?.();
  const outcome = changedCopyHalt(home, run) ?? outcomeOf(run);
  if (outcome !== undefined) appendEvent(journalPath(home), outcome);
  await settleAfterExit(home, run, pid);
};

export const cutRun = async (
  claude: string,
  home: string,
  { path }: Project,
): Promise<void> => {
  const run = openRun(home, path);
  if (run === undefined || holdsStatus(run.stateDir)) return;
  await cutOpenRun({ claude, home }, run, {
    cause: 'pause',
    outcomeOf: blockedByCut,
  });
};
