import { isDeepStrictEqual } from 'node:util';
import type { Run } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import { eventsOf, type HookPayload, type RecordedEvent } from './recorder.ts';

export type AskKind = 'question' | 'permission';
export type Ask = { readonly ask: AskKind; readonly since: string };

type AskedRun = Pick<Run, 'path' | 'fullId'>;

const QUESTION_TOOL = 'AskUserQuestion';

// A prompt dies with the process of its session.
const PROCESS_EVENTS: readonly unknown[] = ['SessionStart', 'SessionEnd'];
const THREAD_EVENTS: readonly unknown[] = [
  'PostToolBatch',
  'Stop',
  'SubagentStop',
  'UserPromptSubmit',
];

// An answered question ends with the answers added to its input.
const endsCall = (request: HookPayload, later: HookPayload): boolean =>
  later.hook_event_name === 'PostToolUse' &&
  later.tool_name === request.tool_name &&
  Object.entries(request.tool_input ?? {}).every(([field, value]) =>
    isDeepStrictEqual(later.tool_input?.[field], value),
  );

const closes = (request: HookPayload, later: HookPayload): boolean => {
  if (PROCESS_EVENTS.includes(later.hook_event_name)) return true;
  if (later.agent_id !== request.agent_id) return false;
  return (
    THREAD_EVENTS.includes(later.hook_event_name) || endsCall(request, later)
  );
};

const openRequests = (events: readonly RecordedEvent[]): readonly Ask[] =>
  events
    .filter(
      ({ payload }, index) =>
        payload.hook_event_name === 'PermissionRequest' &&
        !events.slice(index).some((later) => closes(payload, later.payload)),
    )
    .map(({ at, payload }) => ({
      ask: payload.tool_name === QUESTION_TOOL ? 'question' : 'permission',
      since: at,
    }));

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

export const recordAsks = (home: string, run: AskedRun): void => {
  const { path, fullId } = run;
  const journal = journalPath(home);
  const pending = pendingAsks(home, fullId);
  const open = openRequests(eventsOf(home, fullId));
  for (const { since } of pending.filter((ask) => !isIn(open, ask)))
    appendEvent(journal, { kind: 'ask-ended', path, fullId, since });
  for (const ask of open.filter((one) => !isIn(pending, one)))
    appendEvent(journal, { kind: 'ask', path, fullId, ...ask });
};
