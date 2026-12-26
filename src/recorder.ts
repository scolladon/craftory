import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type BackgroundTask = { readonly description: string };
export type HookPayload = Readonly<Record<string, unknown>> & {
  readonly background_tasks?: readonly BackgroundTask[];
  readonly transcript_path?: string;
};
export type RecordedEvent = {
  readonly at: string;
  readonly payload: HookPayload;
};

const MISSING_HOME = 'the craftory home argument is missing';
const EVENTS_FILE = 'events';
const LINE_END = '\n';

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

export const readEvents = (home: string): readonly RecordedEvent[] =>
  readFileSync(join(home, EVENTS_FILE), 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map((line): RecordedEvent => JSON.parse(line));

export const eventsOf = (
  home: string,
  fullId: string,
): readonly RecordedEvent[] => {
  const events = join(home, EVENTS_FILE);
  if (lstatSync(events, { throwIfNoEntry: false }) === undefined) return [];
  return readEvents(home).filter(
    ({ payload }) => payload.session_id === fullId,
  );
};

// A session that enters a worktree takes its transcript along: only its last event has the path.
export const transcriptOf = (
  home: string,
  fullId: string,
): string | undefined => eventsOf(home, fullId).at(-1)?.payload.transcript_path;
