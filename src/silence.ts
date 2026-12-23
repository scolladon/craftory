import { printable } from './printable.ts';
import { type BackgroundTask, eventsOf } from './recorder.ts';
import { livenessOf } from './session-host.ts';

type Session = { readonly name: string; readonly fullId: string };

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
  claude: string,
  home: string,
  { name, fullId }: Session,
): string | undefined => {
  const liveness = livenessOf(claude, fullId);
  if (liveness === 'dead') return `${name} is dead, with no status`;
  if (liveness === 'unknown')
    return `${name} may be alive or dead: the session listing does not show it`;
  const task = taskInFlight(home, fullId);
  if (task === undefined) return undefined;
  return `${name} waits on a background task: ${printable(task.description)}`;
};
