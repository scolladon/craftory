import { endedTurn, hasHeld } from './asks.ts';
import { awaitedBoundary, type Boundary } from './boundary.ts';
import type { Run } from './hand-off.ts';
import { eventsOf } from './recorder.ts';
import type { Project } from './registry.ts';
import { type ListedSession, resumeSession } from './session-host.ts';
import { stallDelayOf } from './stall-delay.ts';

const MINUTE_MS = 60_000;
const STALL_MESSAGE =
  'Your run stopped at a boundary between two phases, and nothing continued it. Continue the same run to its end.';

// The run record is read last: it takes a call to git and a read of the transcript.
export const stalledBoundary = (
  home: string,
  project: Project,
  run: Run,
  listed: ListedSession,
): Boundary | undefined =>
  endedTurn(eventsOf(home, run.fullId)).some((ended) =>
    hasHeld(listed, ended, stallDelayOf(project) * MINUTE_MS),
  )
    ? awaitedBoundary(home, run)
    : undefined;

export const resumeStalled =
  ({ phase }: Boundary) =>
  (claude: string, home: string, run: Run): void => {
    console.log(
      `${run.name} is resumed: it stalled at the boundary before ${phase}`,
    );
    resumeSession(claude, home, run, {
      cause: 'stall',
      message: STALL_MESSAGE,
      boundary: phase,
    });
  };
