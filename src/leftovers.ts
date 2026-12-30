import { joinAfter, type Run, settle, stillUnsettled } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';
import { endProcess, exited, processesOf } from './processes.ts';

// While the session exits, its own last hooks still run: they are not leftovers.
export const settleAfterExit = async (
  home: string,
  run: Run,
  sessionPid: number | undefined,
): Promise<void> => {
  await exited(sessionPid);
  const last = stillUnsettled(home, run);
  if (last === undefined) return;
  const { path, stateDir } = run;
  for (const { pid, command } of processesOf(stateDir)) {
    endProcess(pid);
    appendEvent(journalPath(home), { kind: 'leftover', path, pid, command });
  }
  // The launch line of the next session closes the one that yielded.
  if (joinAfter(last) === undefined) settle(home, run);
};
