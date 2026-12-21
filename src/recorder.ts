import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type HookPayload = Readonly<Record<string, unknown>>;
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
