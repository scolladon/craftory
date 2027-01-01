import { isDeepStrictEqual } from 'node:util';
import { awaitedBoundary } from './boundary.ts';
import type { Run } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import {
  eventsOf,
  type HookPayload,
  isCompaction,
  lastOfMainThread,
  type RecordedEvent,
} from './recorder.ts';
import type { ListedSession } from './session-host.ts';

export type AskKind =
  'question' | 'permission' | 'sandbox' | 'dialog' | 'prose';
export type Ask = { readonly ask: AskKind; readonly since: string };

type AskedRun = Pick<Run, 'path' | 'fullId' | 'at' | 'joins'>;
type NamedRun = Pick<Run, 'name' | 'shortId'>;

const QUESTION_TOOL = 'AskUserQuestion';

// A prompt dies with the process of its session.
const PROCESS_EVENTS: readonly unknown[] = ['SessionStart', 'SessionEnd'];
const THREAD_EVENTS: readonly unknown[] = [
  'PostToolBatch',
  'Stop',
  'SubagentStop',
  'UserPromptSubmit',
];
const WAITING = 'waiting';
const SANDBOX_REQUEST = 'sandbox request';
// The recorded events hold these two, with the time they were raised.
const PROMPTS_WITH_EVENT = ['input needed', 'permission prompt'];
const IDLE = 'idle';
// A turn that ends at a boundary goes on by itself in less.
const PROSE_DELAY_MS = 60_000;
const WAITS: Readonly<Record<AskKind, string>> = {
  question: 'waits for the owner on a question',
  permission: 'waits for the owner on a permission prompt',
  sandbox: 'waits for the owner on a sandbox request',
  dialog: 'waits for the owner on an open dialog',
  // It can be a question or a stall: the state is the same.
  prose: 'waits for the owner, its turn ended with no status',
};

// An answered question ends with the answers added to its input.
const endsCall = (request: HookPayload, later: HookPayload): boolean =>
  later.hook_event_name === 'PostToolUse' &&
  later.tool_name === request.tool_name &&
  Object.entries(request.tool_input ?? {}).every(([field, value]) =>
    isDeepStrictEqual(later.tool_input?.[field], value),
  );

const closes = (request: HookPayload, later: HookPayload): boolean => {
  if (isCompaction(later)) return false;
  if (PROCESS_EVENTS.includes(later.hook_event_name)) return true;
  if (later.agent_id !== request.agent_id) return false;
  return (
    THREAD_EVENTS.includes(later.hook_event_name) || endsCall(request, later)
  );
};

export const openRequests = (
  events: readonly RecordedEvent[],
): readonly RecordedEvent[] =>
  events.filter(
    ({ payload }, index) =>
      payload.hook_event_name === 'PermissionRequest' &&
      !events.slice(index).some((later) => closes(payload, later.payload)),
  );

const askOf = ({ at, payload }: RecordedEvent): Ask => ({
  ask: payload.tool_name === QUESTION_TOOL ? 'question' : 'permission',
  since: at,
});

// The listing gives no time: a prompt it still shows is the one that is pending.
const listedAsks = (
  { status, waitingFor }: ListedSession,
  pending: readonly Ask[],
): readonly Ask[] => {
  if (status !== WAITING || waitingFor === undefined) return [];
  if (PROMPTS_WITH_EVENT.includes(waitingFor)) return [];
  const kind = waitingFor === SANDBOX_REQUEST ? 'sandbox' : 'dialog';
  const known = pending.find(({ ask }) => ask === kind);
  return [known ?? { ask: kind, since: new Date().toISOString() }];
};

export const endedTurn = (events: readonly RecordedEvent[]): readonly Ask[] => {
  const last = lastOfMainThread(events);
  if (last?.payload.hook_event_name !== 'Stop') return [];
  if (last.payload.background_tasks?.[0] !== undefined) return [];
  return [{ ask: 'prose', since: last.at }];
};

export const pendingAsks = (home: string, fullId: string): readonly Ask[] => {
  const lines = readJournalSoFar(journalPath(home));
  const ended = lines
    .filter((line) => line.kind === 'ask-ended')
    .filter((line) => line.fullId === fullId)
    .map(({ since }) => since);
  return lines
    .filter((line) => line.kind === 'ask')
    .filter((line) => line.fullId === fullId && !ended.includes(line.since))
    .map(({ ask, since }) => ({ ask, since }));
};

const isIn = (asks: readonly Ask[], { since }: Ask): boolean =>
  asks.some((ask) => ask.since === since);

// The session did nothing since its turn ended, and for that long.
export const hasHeld = (
  { status = IDLE }: ListedSession,
  { since }: Ask,
  delayMs: number,
): boolean => status === IDLE && Date.now() - Date.parse(since) >= delayMs;

// The boundary is read last: it takes a call to git and a read of the transcript.
const isDue = (
  home: string,
  run: AskedRun,
  listed: ListedSession,
  ask: Ask,
): boolean => {
  if (ask.ask !== 'prose') return true;
  if (!hasHeld(listed, ask, PROSE_DELAY_MS)) return false;
  return awaitedBoundary(home, run) === undefined;
};

const openAsks = (
  events: readonly RecordedEvent[],
  listed: ListedSession,
  pending: readonly Ask[],
): readonly Ask[] => [
  ...openRequests(events).map(askOf),
  ...listedAsks(listed, pending),
  ...endedTurn(events),
];

export const recordAsks = (
  home: string,
  run: AskedRun,
  listed: ListedSession,
): void => {
  const { path, fullId } = run;
  const journal = journalPath(home);
  const pending = pendingAsks(home, fullId);
  const open = openAsks(eventsOf(home, fullId), listed, pending);
  for (const { since } of pending.filter((ask) => !isIn(open, ask)))
    appendEvent(journal, { kind: 'ask-ended', path, fullId, since });
  for (const ask of open.filter((one) => !isIn(pending, one)))
    if (isDue(home, run, listed, ask))
      appendEvent(journal, { kind: 'ask', path, fullId, ...ask });
};

export const askLine = ({ name, shortId }: NamedRun, { ask }: Ask): string =>
  `${name} ${WAITS[ask]}: claude attach ${shortId} opens it`;
