import { renameSync, rmSync, statSync } from 'node:fs';
import { openRequests } from './asks.ts';
import {
  appendLines,
  eventsPath,
  lastOfMainThread,
  olderFilesIn,
  type RecordedEvent,
  readEvents,
  recordedLinesOf,
  unlessGone,
} from './recorder.ts';
import { HOOK_TIMEOUT_SECONDS } from './session-settings.ts';
import { turnStart } from './session-state.ts';

const CAP_BYTES = 4_000_000;
// A hook that opened the file before its name changed can still write in it.
const LAST_WRITE_MS = HOOK_TIMEOUT_SECONDS * 1000;

// Of one session: the events that its readers ask for, whatever comes later.
export const neededOf = (
  events: readonly RecordedEvent[],
): readonly RecordedEvent[] => {
  const read = [
    ...openRequests(events),
    turnStart(events),
    lastOfMainThread(events),
    events.at(-1),
  ];
  return events.filter((event) => read.includes(event));
};

const neededLinesIn = (home: string): readonly string[] =>
  [
    ...Map.groupBy(
      readEvents(home),
      ({ payload }) => payload.session_id,
    ).values(),
  ]
    .flatMap(neededOf)
    .map((event) => JSON.stringify(event));

// The name is new each time: a rename over another file would lose it.
const setAside = (home: string): void => {
  const events = eventsPath(home);
  unlessGone(() => {
    if (statSync(events).size > CAP_BYTES)
      renameSync(events, `${events}.${Date.now()}.${process.pid}`);
  });
};

const isAtRest = (file: string): boolean =>
  Date.now() - Number(file.split('.').at(-2)) > LAST_WRITE_MS;

// The files go at a later look than the one that writes, once what is needed of them was read back.
// The oldest goes first: a newer one can hold the end of what an older one opened.
const fold = (home: string, older: readonly string[]): void => {
  const held = new Set(recordedLinesOf(eventsPath(home)));
  const missing = neededLinesIn(home).filter((line) => !held.has(line));
  if (missing.length > 0) appendLines(home, missing);
  else for (const file of older) rmSync(file, { force: true });
};

// One step at each look: a kill between two of them loses nothing.
export const cutEvents = (home: string): void => {
  const older = olderFilesIn(home);
  if (older.length === 0) setAside(home);
  else if (older.every(isAtRest)) fold(home, older);
};
