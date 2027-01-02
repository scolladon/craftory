import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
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
// The name that a cut gives. A copy that its owner put in the home is not history to read or to remove.
const OLDER_EVENTS_FILE = /^events\.\d+\.\d+$/;
const NO_FILE = 'ENOENT';
const LINE_END = '\n';
const EMPTY_LINE = '';
const NOTIFICATION = 'Notification';
const COMPACTION = 'compact';

export const eventsPath = (home: string): string => join(home, EVENTS_FILE);

export const appendLines = (home: string, lines: readonly string[]): void =>
  appendFileSync(
    eventsPath(home),
    lines.map((line) => `${line}${LINE_END}`).join(''),
  );

export const recordEvent = (
  home: string | undefined,
  payload: string,
): void => {
  if (!home) throw new Error(MISSING_HOME);
  const event: RecordedEvent = {
    at: new Date().toISOString(),
    payload: JSON.parse(payload),
  };
  appendLines(home, [JSON.stringify(event)]);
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

const isFilled = (line: string): boolean => line !== EMPTY_LINE;

// What follows the last line end is a line that the session still writes.
// Claude Code can end a transcript with an empty line: it holds no entry.
export const endedLinesOf = <Entry>(file: string): readonly Entry[] =>
  readFileSync(file, 'utf8')
    .split(LINE_END)
    .slice(0, -1)
    .filter(isFilled)
    .map(parsedLine<Entry>(file));

// The start of another project can remove or rename an events file at any time.
export const unlessGone = <Answer>(act: () => Answer): Answer | undefined => {
  try {
    return act();
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code !== NO_FILE) throw error;
    return undefined;
  }
};

export const recordedLinesOf = (file: string): readonly string[] =>
  (unlessGone(() => readFileSync(file, 'utf8')) ?? '')
    .split(LINE_END)
    .filter(isFilled);

// The oldest first: their names hold the time of their cut.
export const olderFilesIn = (home: string): readonly string[] =>
  readdirSync(home)
    .filter((name) => OLDER_EVENTS_FILE.test(name))
    .toSorted()
    .map((name) => join(home, name));

const byTime = (one: RecordedEvent, other: RecordedEvent): number =>
  Date.parse(one.at) - Date.parse(other.at);

// A cut moves lines from `events` to an older file: read in the other order, they could be in neither.
// It then writes the lines it keeps after newer ones, and they are in two files for a time.
export const readEvents = (home: string): readonly RecordedEvent[] => {
  const events = eventsPath(home);
  const live = recordedLinesOf(events);
  const older = olderFilesIn(home).flatMap(recordedLinesOf);
  return [...new Set([...older, ...live])]
    .map(parsedLine<RecordedEvent>(events))
    .toSorted(byTime);
};

export const eventsOf = (
  home: string,
  fullId: string,
): readonly RecordedEvent[] =>
  readEvents(home).filter(({ payload }) => payload.session_id === fullId);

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
    readEvents(home).map(({ payload }) => [
      payload.session_id,
      payload.transcript_path,
    ]),
  );

export const transcriptOf = (
  home: string,
  fullId: string,
): string | undefined => transcriptsIn(home).get(fullId);
