import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';
import { endProcess, exited, processesOf } from './processes.ts';

type EndedRun = { readonly path: string; readonly stateDir: string };

// While the session exits, its own last hooks still run: they are not leftovers.
export const endLeftovers = async (
  home: string,
  { path, stateDir }: EndedRun,
  sessionPid: number | undefined,
): Promise<void> => {
  await exited(sessionPid);
  for (const { pid, command } of processesOf(stateDir)) {
    endProcess(pid);
    appendEvent(journalPath(home), { kind: 'leftover', path, pid, command });
  }
};
