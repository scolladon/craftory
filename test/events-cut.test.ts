import type * as Fs from 'node:fs';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endedTurn, openRequests } from '../src/asks.ts';
import { cutEvents, neededOf } from '../src/events-cut.ts';
import {
  type HookPayload,
  lastOfMainThread,
  type RecordedEvent,
  readEvents,
} from '../src/recorder.ts';
import type { ListedSession } from '../src/session-host.ts';
import { sessionStateOf } from '../src/session-state.ts';
import { seeded } from './seeded.ts';

// What another craftory does while this one lists its home or removes a file. By default, nothing.
const meanwhile = vi.hoisted(() => ({
  listed: undefined as ((names: string[]) => string[]) | undefined,
  removing: undefined as ((file: string) => void) | undefined,
}));

vi.mock('node:fs', async (original) => {
  const real = await original<typeof Fs>();
  return {
    ...real,
    readdirSync: (directory: string, options?: object) =>
      meanwhile.listed?.(real.readdirSync(directory)) ??
      real.readdirSync(directory, options),
    rmSync: (file: string, options?: object) => {
      meanwhile.removing?.(file);
      real.rmSync(file, options);
    },
  };
});

const CAP = 4_000_000;
const INSTANT = Date.parse('2026-12-31T10:00:00.000Z');
const TIMEOUT_MS = 10_000;
const SUBAGENT = 'a7e00773686aa29f4';
const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');

const recordedIn = (file: string): readonly RecordedEvent[] =>
  readFileSync(join(PROBES, file), 'utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));

// The event of this second.
const eventAt = (second: number, payload: HookPayload): RecordedEvent => ({
  at: new Date(INSTANT + second * 1000).toISOString(),
  payload: { session_id: 's-1', ...payload },
});
const textOf = (events: readonly RecordedEvent[]): string =>
  events.map((event) => `${JSON.stringify(event)}\n`).join('');
// One line of this size, its end included.
const lineOfSize = (size: number): string => {
  const { length } = textOf([
    eventAt(0, { hook_event_name: 'Stop', said: '' }),
  ]);
  return textOf([
    eventAt(0, { hook_event_name: 'Stop', said: 'x'.repeat(size - length) }),
  ]);
};

const WRITE = { tool_name: 'Write', tool_input: { file_path: '/work/a' } };
const LISTED: readonly ListedSession[] = [
  { pid: 4343, status: 'busy' },
  { pid: 4343, status: 'idle' },
  {},
];

// All that craftory reads from the events of a session.
const readingsOf = (events: readonly RecordedEvent[]) => ({
  requests: openRequests(events),
  ended: endedTurn(events),
  last: lastOfMainThread(events),
  states: LISTED.map((listed) => sessionStateOf(listed, { events, asks: [] })),
  transcript: events.at(-1)?.payload.transcript_path,
});

describe('neededOf', () => {
  const START = eventAt(0, {
    hook_event_name: 'SessionStart',
    source: 'startup',
  });
  const PROMPT = eventAt(1, { hook_event_name: 'UserPromptSubmit' });
  const TOOL = eventAt(2, { ...WRITE, hook_event_name: 'PreToolUse' });
  const ASKED = eventAt(3, { ...WRITE, hook_event_name: 'PermissionRequest' });
  const DONE = eventAt(4, { ...WRITE, hook_event_name: 'PostToolUse' });
  const STOP = eventAt(5, { hook_event_name: 'Stop' });
  const NOTIFIED = eventAt(6, { hook_event_name: 'Notification' });
  const NEXT_PROMPT = eventAt(7, { hook_event_name: 'UserPromptSubmit' });
  const NEXT_TOOL = eventAt(8, { ...WRITE, hook_event_name: 'PreToolUse' });
  const OF_AGENT = eventAt(3, {
    hook_event_name: 'PermissionRequest',
    ...WRITE,
    agent_id: SUBAGENT,
  });
  const END = eventAt(9, { hook_event_name: 'SessionEnd' });

  it.each([
    {
      given: 'a first turn that works',
      events: [START, PROMPT, TOOL],
      expected: [START, TOOL],
    },
    {
      given: 'a request with no answer',
      events: [START, PROMPT, TOOL, ASKED, NOTIFIED],
      expected: [START, ASKED, NOTIFIED],
    },
    {
      given: 'a request that was answered',
      events: [START, PROMPT, TOOL, ASKED, DONE],
      expected: [START, DONE],
    },
    {
      given: 'a request of a sub-agent and a turn that ended',
      events: [START, PROMPT, OF_AGENT, STOP],
      expected: [OF_AGENT, STOP],
    },
    {
      given: 'a turn that ended, then a notification',
      events: [START, PROMPT, STOP, NOTIFIED],
      expected: [STOP, NOTIFIED],
    },
    {
      given: 'a second turn that works',
      events: [START, PROMPT, STOP, NEXT_PROMPT, TOOL, NEXT_TOOL],
      expected: [NEXT_PROMPT, NEXT_TOOL],
    },
    {
      given: 'a session that ended',
      events: [START, PROMPT, STOP, END],
      expected: [END],
    },
  ])(
    'Given $given, When the events that are needed are asked, Then only those that a reader asks for are given, in order',
    ({ events, expected }) => {
      // Arrange
      const sut = neededOf;

      // Act
      const result = sut(events);

      // Assert
      expect(result).toEqual(expected);
    },
  );

  it.each(['PB12/events-t003.jsonl', 'PB9/events-a.jsonl'])(
    'Given the recorded session of %s, When it is cut after any of its events, Then what is read from it is the same, at once and at its end',
    (file) => {
      // Arrange
      const sut = neededOf;
      const events = recordedIn(file);

      for (let cut = 1; cut <= events.length; cut += 1) {
        const soFar = events.slice(0, cut);

        // Act
        const result = sut(soFar);

        // Assert
        expect(readingsOf(result)).toEqual(readingsOf(soFar));
        expect(readingsOf([...result, ...events.slice(cut)])).toEqual(
          readingsOf(events),
        );
      }
    },
  );

  // The recorded calls have it so: a request comes right after the `PreToolUse` of its call.
  it('Given turns drawn from a seed, When they are cut after any event, Then what is read once they went on is the same as with no cut', () => {
    // Arrange
    const sut = neededOf;
    const draw = seeded(49);
    const steps = [
      ['SessionStart'],
      ['UserPromptSubmit'],
      ['PreToolUse', 'PermissionRequest'],
      ['PreToolUse', 'PermissionRequest'],
      ['Notification'],
      ['PostToolUse'],
      ['PostToolBatch'],
      ['Stop'],
      ['SubagentStop'],
      ['SessionEnd'],
    ];
    const drawStep = (): readonly HookPayload[] => {
      const fields = {
        ...WRITE,
        source: draw(2) === 0 ? 'startup' : 'compact',
        ...(draw(3) === 0 && { agent_id: SUBAGENT }),
      };
      const names = steps[draw(steps.length)] ?? [];
      return names.map((hook_event_name) => ({ ...fields, hook_event_name }));
    };

    for (let round = 0; round < 500; round += 1) {
      const events = Array.from({ length: 12 }, drawStep)
        .flat()
        .map((payload, second) =>
          eventAt(second, {
            ...payload,
            transcript_path: `/transcripts/${second}.jsonl`,
          }),
        );
      const cut = 1 + draw(events.length);

      // Act
      const result = sut(events.slice(0, cut));

      // Assert
      expect(readingsOf([...result, ...events.slice(cut)])).toEqual(
        readingsOf(events),
      );
    }
  });
});

describe('cutEvents', () => {
  let home: string;
  let events: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
    events = join(home, 'events');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(INSTANT);
  });

  afterEach(() => {
    meanwhile.listed = undefined;
    meanwhile.removing = undefined;
    vi.useRealTimers();
    rmSync(home, { recursive: true, force: true });
  });

  const olderFile = (ageMs: number): string =>
    `${events}.${INSTANT - ageMs}.4343`;
  const textIn = (file: string): string => readFileSync(file, 'utf8');

  const PROMPT = eventAt(1, { hook_event_name: 'UserPromptSubmit' });
  const TOOL = eventAt(2, { hook_event_name: 'PreToolUse' });
  const STOP = eventAt(3, { hook_event_name: 'Stop' });
  const OTHER = eventAt(2, { hook_event_name: 'Stop', session_id: 's-2' });
  const THIRD = eventAt(3, { hook_event_name: 'Stop', session_id: 's-3' });
  const NEXT = eventAt(4, { hook_event_name: 'UserPromptSubmit' });

  describe('with no older file', () => {
    it('Given events one byte over the cap, When they are cut, Then they are in an older file that has the time and the process in its name', () => {
      // Arrange
      const sut = cutEvents;
      const text = lineOfSize(CAP + 1);
      writeFileSync(events, text);

      // Act
      sut(home);

      // Assert
      const older = `events.${INSTANT}.${process.pid}`;
      expect(readdirSync(home)).toEqual([older]);
      expect(textIn(join(home, older))).toBe(text);
    });

    it('Given events at the cap, When they are cut, Then they stay as they are', () => {
      // Arrange
      const sut = cutEvents;
      const text = lineOfSize(CAP);
      writeFileSync(events, text);

      // Act
      sut(home);

      // Assert
      expect(readdirSync(home)).toEqual(['events']);
      expect(textIn(events)).toBe(text);
    });

    it('Given no recorded event, When the events are cut, Then nothing is written', () => {
      // Arrange
      const sut = cutEvents;

      // Act
      sut(home);

      // Assert
      expect(readdirSync(home)).toEqual([]);
    });
  });

  describe('with an older file', () => {
    it('Given an older file of the time a hook has to write, When the events are cut, Then nothing changes', () => {
      // Arrange
      const sut = cutEvents;
      const older = olderFile(TIMEOUT_MS);
      writeFileSync(older, textOf([PROMPT, STOP]));
      writeFileSync(events, lineOfSize(CAP + 1));

      // Act
      sut(home);

      // Assert
      expect(textIn(older)).toBe(textOf([PROMPT, STOP]));
      expect(textIn(events)).toBe(lineOfSize(CAP + 1));
    });

    it('Given an older file no hook can write in, When the events are cut, Then what is needed of each session and is not in the events is added to them, and the file stays', () => {
      // Arrange
      const sut = cutEvents;
      const older = olderFile(TIMEOUT_MS + 1);
      writeFileSync(older, textOf([PROMPT, TOOL, OTHER, STOP, THIRD]));
      writeFileSync(events, textOf([NEXT]));

      // Act
      sut(home);

      // Assert
      expect(textIn(events)).toBe(textOf([NEXT, OTHER, THIRD]));
      expect(existsSync(older)).toBe(true);
    });

    it('Given an older file and events that hold all that is needed of it, When the events are cut, Then the older file is gone and the events stay as they are', () => {
      // Arrange
      const sut = cutEvents;
      writeFileSync(olderFile(TIMEOUT_MS + 1), textOf([PROMPT, OTHER, STOP]));
      writeFileSync(events, textOf([OTHER, STOP]));

      // Act
      sut(home);

      // Assert
      expect(readdirSync(home)).toEqual(['events']);
      expect(textIn(events)).toBe(textOf([OTHER, STOP]));
    });

    it('Given an older file that another craftory removed since it was listed, When the events are cut, Then the cut goes on', () => {
      // Arrange
      const sut = cutEvents;
      writeFileSync(events, textOf([STOP]));
      meanwhile.listed = () => [`events.${INSTANT - TIMEOUT_MS - 1}.4343`];

      // Act
      sut(home);

      // Assert
      expect(textIn(events)).toBe(textOf([STOP]));
    });
  });

  describe('with two older files', () => {
    it('Given one that a hook can still write in, When the events are cut, Then nothing changes', () => {
      // Arrange
      const sut = cutEvents;
      writeFileSync(olderFile(TIMEOUT_MS + 1), textOf([PROMPT]));
      writeFileSync(olderFile(TIMEOUT_MS), textOf([STOP]));

      // Act
      sut(home);

      // Assert
      expect(readdirSync(home)).toHaveLength(2);
      expect(existsSync(events)).toBe(false);
    });

    it('Given a request in the oldest and its answer in the other, When craftory is killed between the two removals, Then the request is not open again', () => {
      // Arrange
      const sut = cutEvents;
      const newest = olderFile(TIMEOUT_MS + 1);
      const request = eventAt(1, {
        ...WRITE,
        hook_event_name: 'PermissionRequest',
      });
      const answer = eventAt(2, { ...WRITE, hook_event_name: 'PostToolUse' });
      writeFileSync(olderFile(TIMEOUT_MS + 2), textOf([request]));
      writeFileSync(newest, textOf([answer]));
      writeFileSync(events, textOf([STOP]));
      meanwhile.listed = (names) => names.toReversed();
      meanwhile.removing = (file) => {
        if (file === newest) throw new Error('killed');
      };

      // Act
      expect(() => sut(home)).toThrow('killed');

      // Assert
      expect(readdirSync(home)).toHaveLength(2);
      expect(readEvents(home)).toEqual([answer, STOP]);
    });
  });

  it('Given events that another craftory renames right after the home is listed, When they are read, Then each one is there', () => {
    // Arrange
    const sut = readEvents;
    writeFileSync(events, textOf([PROMPT, STOP]));
    meanwhile.listed = (names) => {
      renameSync(events, olderFile(0));
      return names.filter((name) => name !== 'events');
    };

    // Act
    const result = sut(home);

    // Assert
    expect(result).toEqual([PROMPT, STOP]);
  });
});
