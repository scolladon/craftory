import type * as Fs from 'node:fs';
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endedTurn, openRequests } from '../src/asks.ts';
import { cutEvents, neededOf } from '../src/events-cut.ts';
import { spendOf } from '../src/meter.ts';
import {
  eventsOf,
  type HookPayload,
  lastOfMainThread,
  type RecordedEvent,
  readEvents,
  recordEvent,
} from '../src/recorder.ts';
import type { ListedSession } from '../src/session-host.ts';
import { sessionStateOf } from '../src/session-state.ts';
import { start } from '../src/start.ts';
import {
  nextPolls,
  openScene,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { seeded } from './seeded.ts';
import { writeStatus } from './session.ts';
import { recordFinished, recordSpend } from './spend.ts';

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
  { state: 'failed' },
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

  describe('with a file that no cut made', () => {
    it('Given events.bak and events over the cap, When the events are cut, Then they are set aside', () => {
      // Arrange
      const sut = cutEvents;
      writeFileSync(`${events}.bak`, textOf([STOP]));
      writeFileSync(events, lineOfSize(CAP + 1));

      // Act
      sut(home);

      // Assert
      expect(readdirSync(home).toSorted()).toEqual([
        `events.${INSTANT}.${process.pid}`,
        'events.bak',
      ]);
    });

    it('Given events.1.bak, When the events are cut at two looks, Then it stays as it is and nothing of it is in the events', () => {
      // Arrange
      const sut = cutEvents;
      writeFileSync(`${events}.1.bak`, textOf([STOP]));

      // Act
      sut(home);
      sut(home);

      // Assert
      expect(readdirSync(home)).toEqual(['events.1.bak']);
      expect(textIn(`${events}.1.bak`)).toBe(textOf([STOP]));
    });

    it('Given names drawn from a seed, When an older file is cut at two looks beside each, Then the cut ends and the file of that name stays', () => {
      // Arrange
      const sut = cutEvents;
      const draw = seeded(51);
      const pieces = ['.', '.', '1', '5', 'bak', '-', ' ', '\n', 'e3', '٣'];
      const isOfACut = (ending: string): boolean => {
        const parts = ending.split('.');
        return (
          parts.length === 2 &&
          parts.every(
            (part) =>
              part !== '' &&
              [...part].every((sign) => '0123456789'.includes(sign)),
          )
        );
      };
      const endings = Array.from({ length: 300 }, () =>
        Array.from({ length: draw(6) }, () => pieces[draw(pieces.length)]).join(
          '',
        ),
      ).filter((ending) => !isOfACut(ending));

      for (const ending of endings) {
        const foreign = `events.${ending}`;
        writeFileSync(join(home, foreign), textOf([OTHER]));
        writeFileSync(olderFile(TIMEOUT_MS + 1), textOf([STOP]));
        rmSync(events, { force: true });

        // Act
        sut(home);
        sut(home);

        // Assert
        expect(readdirSync(home).toSorted()).toEqual(['events', foreign]);
        expect(textIn(events)).toBe(textOf([STOP]));
        rmSync(join(home, foreign));
      }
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

describe('start with events over the cap', () => {
  // The new name, two looks at a file that a hook can still write in, the kept lines, the removal.
  const LOOKS = 5;
  const OPEN_SESSION = sessionIdOf(1);
  let scene: Scene;
  let events: string;

  beforeEach(() => {
    scene = openScene('working');
    events = join(scene.home, 'events');
  });

  afterEach(() => {
    scene.close();
  });

  const record = (payload: HookPayload): void =>
    recordEvent(scene.home, JSON.stringify(payload));
  // Each hook of a session gives the path of its transcript.
  const recordOpen = (payload: HookPayload): void =>
    record({
      session_id: OPEN_SESSION,
      transcript_path: join(scene.home, `${OPEN_SESSION}.jsonl`),
      ...payload,
    });
  const passTheCap = (): void => {
    for (let count = 0; count < 16; count += 1)
      record({ session_id: 's-0', said: 'x'.repeat(300_000) });
  };
  const sizes = (): readonly number[] =>
    readdirSync(scene.home)
      .filter((name) => name.startsWith('events'))
      .map((name) => statSync(join(scene.home, name)).size);
  const nextLook = () => nextPolls(5);

  // A promise returned as it is would be awaited with the set-up.
  type Building = { readonly started: Promise<void> };

  const openBuilding = async (sut: typeof start): Promise<Building> => {
    const started = sut(scene.run);
    await nextPolls(0);
    recordSpend(scene.home, OPEN_SESSION, 20);
    return { started };
  };
  // `toEnd` moves the clock too: it comes last.
  const finish = async ({ started }: Building): Promise<void> => {
    writeStatus(scene.launchesOf('T-001')[0] ?? [], 'BLOCKED build: red\n');
    expect(await toEnd(started)).toBe('T-001 is blocked: BLOCKED build: red');
  };

  // What the query answers now, then after each look of a whole cut.
  const throughTheCut = async <Answer>(
    query: () => Answer,
  ): Promise<readonly Answer[]> => {
    passTheCap();
    const answers = [query()];
    for (let look = 0; look < LOOKS; look += 1) {
      await nextLook();
      answers.push(query());
    }
    expect(sizes()).toHaveLength(1);
    expect(sizes()[0]).toBeLessThan(CAP);
    return answers;
  };

  it('Given events over the cap, When start has looked at its session for 25 seconds, Then the events file is under the cap and no other events file is left', async () => {
    // Arrange
    const sut = start;
    const building = await openBuilding(sut);

    // Act
    const [before = [], ...after] = await throughTheCut(sizes);

    // Assert
    expect(before[0]).toBeGreaterThan(CAP);
    expect(after.map(({ length }) => length)).toEqual([1, 1, 1, 2, 1]);
    await finish(building);
  });

  it('Given an item that is done, When the events are cut, Then its spend is the same after each look', async () => {
    // Arrange
    const sut = start;
    recordFinished(scene, 'T-009', 10);
    // It entered a worktree since: only its last event has the path of its transcript.
    record({
      session_id: `${basename(scene.path)}-T-009-1`,
      hook_event_name: 'Notification',
      transcript_path: recordSpend(scene.home, 'moved', 40),
    });
    const building = await openBuilding(sut);

    // Act
    const spends = await throughTheCut(() =>
      spendOf(scene.home, scene.path, ({ item }) => item === 'T-009').map(
        ({ tokens }) => tokens,
      ),
    );

    // Assert
    expect(spends).toEqual(Array(LOOKS + 1).fill([40]));
    await finish(building);
  });

  it('Given a permission prompt of a sub-agent with no answer, When the events are cut, Then it is journaled once and stays pending', async () => {
    // Arrange
    const sut = start;
    const building = await openBuilding(sut);
    recordOpen({ ...WRITE, hook_event_name: 'PreToolUse' });
    recordOpen({
      ...WRITE,
      hook_event_name: 'PermissionRequest',
      agent_id: SUBAGENT,
    });
    recordOpen({ hook_event_name: 'Notification' });

    // Act
    const asks = await throughTheCut(() =>
      scene.kinds().filter((kind) => kind.startsWith('ask')),
    );

    // Assert
    expect(asks).toEqual([[], ...Array(LOOKS).fill(['ask'])]);
    await finish(building);
  });

  it.each([
    {
      given: 'works in its second turn',
      names: ['UserPromptSubmit', 'Stop', 'UserPromptSubmit', 'PreToolUse'],
      since: [20, undefined, 30],
    },
    {
      given: 'has ended its turn',
      names: ['UserPromptSubmit', 'PreToolUse', 'Stop', 'Notification'],
      since: [undefined, 20, 30],
    },
  ])(
    'Given a session that $given, When the events are cut, Then its state is the same after each look, listed as busy, idle or dead',
    async ({ names, since }) => {
      // Arrange
      const sut = start;
      const building = await openBuilding(sut);
      const opened = Date.now();
      for (const [index, hook_event_name] of names.entries()) {
        vi.setSystemTime(opened + index * 10);
        recordOpen({ hook_event_name });
      }

      // Act
      const states = await throughTheCut(() => {
        const read = { events: eventsOf(scene.home, OPEN_SESSION), asks: [] };
        return LISTED.map((listed) => sessionStateOf(listed, read).since);
      });

      // Assert
      const expected = since.map(
        (ms) => ms && new Date(opened + ms).toISOString(),
      );
      expect(states).toEqual(Array(LOOKS + 1).fill(expected));
      await finish(building);
    },
  );

  it.each([
    { when: 'right after the file has its new name', look: 1 },
    { when: 'at the end of the time it has', look: 3 },
  ])(
    'Given a hook that opened the events before a cut, When it writes $when, Then its event is there once the cut is over',
    async ({ look }) => {
      // Arrange
      const sut = start;
      const building = await openBuilding(sut);
      const late = eventAt(0, { session_id: 's-2', hook_event_name: 'Stop' });
      const hook = openSync(events, 'a');

      // Act
      let looks = 0;
      await throughTheCut(() => {
        if (looks === look) writeSync(hook, textOf([late]));
        looks += 1;
      });
      closeSync(hook);

      // Assert
      expect(eventsOf(scene.home, 's-2')).toEqual([late]);
      await finish(building);
    },
  );
});
