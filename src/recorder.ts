import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type BackgroundTask = { readonly description: string };
export type HookPayload = Readonly<Record<string, unknown>> & {
  readonly background_tasks?: readonly BackgroundTask[];
  readonly transcript_path?: string;
  readonly hook_event_name?: string;
  // What a session starts from.
  readonly source?: string;
  // The hooks of a sub-agent carry the session id of its parent, and its own agent id.
  readonly agent_id?: string;
  readonly tool_name?: string;
  readonly tool_input?: Readonly<Record<string, unknown>>;
};
export type RecordedEvent = {
  readonly at: string;
  readonly payload: HookPayload;
};

const MISSING_HOME = 'the craftory home argument is missing';
const EVENTS_FILE = 'events';
const LINE_END = '\n';
const NOTIFICATION = 'Notification';
const COMPACTION = 'compact';

export const recordEvent = (
  home: string | undefined,
  payload: string,
): void => {
  if (!home) throw new Error(MISSING_HOME);
  const event: RecordedEvent = {
    at: new Date().toISOString(),
    payload: JSON.parse(payload),
  };
  appendFileSync(
    join(home, EVENTS_FILE),
    `${JSON.stringify(event)}${LINE_END}`,
  );
};

// The error of `JSON.parse` holds a piece of the line: a transcript can hold a secret.
const parsedLine =
  <Entry>(file: string) =>
  (line: string): Entry => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`a line of ${file} is not JSON`);
    }
  };

// What follows the last line end is a line that the session still writes.
export const endedLinesOf = <Entry>(file: string): readonly Entry[] =>
  readFileSync(file, 'utf8')
    .split(LINE_END)
    .slice(0, -1)
    .map(parsedLine<Entry>(file));

export const readEvents = (home: string): readonly RecordedEvent[] => {
  const events = join(home, EVENTS_FILE);
  return readFileSync(events, 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map(parsedLine<RecordedEvent>(events));
};

const readEventsSoFar = (home: string): readonly RecordedEvent[] => {
  const events = join(home, EVENTS_FILE);
  if (lstatSync(events, { throwIfNoEntry: false }) === undefined) return [];
  return readEvents(home);
};

export const eventsOf = (
  home: string,
  fullId: string,
): readonly RecordedEvent[] =>
  readEventsSoFar(home).filter(({ payload }) => payload.session_id === fullId);

// Claude Code fires a start of the session there too: its process goes on.
export const isCompaction = ({
  hook_event_name,
  source,
}: HookPayload): boolean =>
  hook_event_name === 'SessionStart' && source === COMPACTION;

// A notification only tells of a wait, and a compaction ends none: nothing went on.
export const mainThreadOf = (
  events: readonly RecordedEvent[],
): readonly RecordedEvent[] =>
  events.filter(
    ({ payload }) =>
      payload.agent_id === undefined &&
      payload.hook_event_name !== NOTIFICATION &&
      !isCompaction(payload),
  );

// Where the main thread stands.
export const lastOfMainThread = (
  events: readonly RecordedEvent[],
): RecordedEvent | undefined => mainThreadOf(events).at(-1);

// By session id. A session that enters a worktree takes its transcript along: only its last event has the path.
export const transcriptsIn = (
  home: string,
): ReadonlyMap<unknown, string | undefined> =>
  new Map(
    readEventsSoFar(home).map(({ payload }) => [
      payload.session_id,
      payload.transcript_path,
    ]),
  );

export const transcriptOf = (
  home: string,
  fullId: string,
): string | undefined => transcriptsIn(home).get(fullId);
