import type { Ask } from './asks.ts';
import { printable } from './printable.ts';
import { mainThreadOf, type RecordedEvent } from './recorder.ts';
import { type ListedSession, livenessOf } from './session-host.ts';

export type SessionState = {
  readonly state: string;
  // Undefined when nothing recorded says it: the listing gives no time.
  readonly since: string | undefined;
};

type Read = {
  readonly events: readonly RecordedEvent[];
  readonly asks: readonly Ask[];
};

const TURN_ENDS: readonly unknown[] = ['Stop', 'SessionEnd'];

const endsTurn = ({ payload }: RecordedEvent): boolean =>
  TURN_ENDS.includes(payload.hook_event_name);

// None when the turn has ended.
export const turnStart = (
  events: readonly RecordedEvent[],
): RecordedEvent | undefined => {
  const main = mainThreadOf(events);
  return main[main.findLastIndex(endsTurn) + 1];
};

const idleSince = (events: readonly RecordedEvent[]): string | undefined => {
  const last = mainThreadOf(events).at(-1);
  return last !== undefined && endsTurn(last) ? last.at : undefined;
};

const waitingState = ({ waitingFor }: ListedSession): string =>
  waitingFor === undefined ? 'waiting' : `waiting (${printable(waitingFor)})`;

const aliveState = (
  listed: ListedSession,
  { events, asks }: Read,
): SessionState => {
  const { status } = listed;
  if (status === undefined) return { state: 'alive', since: undefined };
  if (status === 'waiting')
    return { state: waitingState(listed), since: asks[0]?.since };
  if (status === 'busy') return { state: status, since: turnStart(events)?.at };
  if (status === 'idle') return { state: status, since: idleSince(events) };
  return { state: printable(status), since: undefined };
};

export const sessionStateOf = (
  listed: ListedSession | undefined,
  read: Read,
): SessionState => {
  const liveness = livenessOf(listed);
  // A missing entry already reads as unknown: testing `listed` only narrows its type.
  if (listed === undefined || liveness === 'unknown')
    return { state: 'unknown', since: undefined };
  if (liveness === 'dead')
    return { state: 'dead', since: read.events.at(-1)?.at };
  return aliveState(listed, read);
};
