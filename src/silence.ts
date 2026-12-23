import { RESUME_LIMIT, resumesOf } from './crash.ts';
import { printable } from './printable.ts';
import { type BackgroundTask, eventsOf } from './recorder.ts';
import type { Liveness } from './session-host.ts';

type Session = {
  readonly name: string;
  readonly path: string;
  readonly shortId: string;
  readonly fullId: string;
};

const deadLine = (home: string, session: Session): string => {
  const line = `${session.name} is dead, with no status`;
  if (resumesOf(home, session) < RESUME_LIMIT) return line;
  return `${line}, after ${RESUME_LIMIT} resumes: claude attach ${session.shortId} opens it, craftory pause --now cuts it`;
};

// The hooks of a sub-agent carry the session id of its parent, and its own agent id.
const taskInFlight = (
  home: string,
  fullId: string,
): BackgroundTask | undefined =>
  eventsOf(home, fullId).findLast(
    ({ payload }) => payload.agent_id === undefined,
  )?.payload.background_tasks?.[0];

// Undefined when no sign says more: the absence of a status alone decides nothing.
export const silenceOf = (
  liveness: Liveness,
  home: string,
  session: Session,
): string | undefined => {
  const { name, fullId } = session;
  if (liveness === 'dead') return deadLine(home, session);
  if (liveness === 'unknown')
    return `${name} may be alive or dead: the session listing does not show it`;
  const task = taskInFlight(home, fullId);
  if (task === undefined) return undefined;
  return `${name} waits on a background task: ${printable(task.description)}`;
};
