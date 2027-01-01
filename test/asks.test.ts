import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pendingAsks, recordAsks } from '../src/asks.ts';
import { awaitedBoundary } from '../src/boundary.ts';
import { appendEvent, readJournalSoFar } from '../src/journal.ts';
import type { RecordedEvent } from '../src/recorder.ts';
import type { ListedSession } from '../src/session-host.ts';

vi.mock(import('../src/boundary.ts'), () => ({ awaitedBoundary: vi.fn() }));

const OTHER_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
const SUBAGENT = 'a7e00773686aa29f4';

// The first probes wrote the time of an event as `ms`, the later ones as `at`.
const recordedIn = (...file: readonly string[]): readonly RecordedEvent[] =>
  readFileSync(
    join(import.meta.dirname, '..', 'docs', 'probes', ...file),
    'utf8',
  )
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line))
    .map(({ at, ms, payload }) => ({
      at: at ?? new Date(ms).toISOString(),
      payload,
    }));

const MANUAL = recordedIn('PB2', 'events-manual.jsonl');
const AUTO = recordedIn('PB2', 'events-auto.jsonl');
const PUSH = recordedIn('PB14', 'events-b.jsonl');
const WITH_TASK = recordedIn('PB12', 'events-t003.jsonl');
const COMPACTION_LINE = 174;
const QUESTION_AT = '2026-12-20T23:23:55.117Z';
const WRITE_AT = '2026-12-20T23:24:29.833Z';
const PUSH_AT = '2026-12-25T11:39:11.886Z';

const lineOf = (events: readonly RecordedEvent[], line: number) => {
  const event = events[line - 1];
  if (event === undefined) throw new Error(`no line ${line}`);
  return event;
};

// Built: a recorded line that comes a second after these events, whatever its own time.
const followedBy = (
  events: readonly RecordedEvent[],
  { payload }: RecordedEvent,
): readonly RecordedEvent[] => {
  const last = Date.parse(lineOf(events, events.length).at);
  return [...events, { at: new Date(last + 1000).toISOString(), payload }];
};

const changed = (
  { at, payload }: RecordedEvent,
  fields: Readonly<Record<string, unknown>>,
): RecordedEvent => ({ at, payload: { ...payload, ...fields } });

const runOf = (events: readonly RecordedEvent[]) => ({
  path: '/work/toy',
  fullId: String(lineOf(events, 1).payload.session_id),
  at: lineOf(events, 1).at,
});

const RUN = runOf(MANUAL);
// A prompt that the events hold ends on an event only: its listing says `busy` in each replay.
const BUSY: ListedSession = { pid: 4343, status: 'busy' };
const waitingFor = (prompt: string): ListedSession => ({
  pid: 4343,
  status: 'waiting',
  waitingFor: prompt,
});

describe('asks', () => {
  let root: string;
  let home: string;

  const journal = () => readJournalSoFar(join(home, 'journal'));
  const pending = (fullId = RUN.fullId) => pendingAsks(home, fullId);

  const record = (events: readonly RecordedEvent[]): void =>
    writeFileSync(
      join(home, 'events'),
      events.map((event) => `${JSON.stringify(event)}\n`).join(''),
    );

  // One look once these events are recorded, at the time of the last one.
  const lookAfter = (
    sut: typeof recordAsks,
    events: readonly RecordedEvent[],
    run = RUN,
  ): void => {
    record(events);
    vi.setSystemTime(events.at(-1)?.at ?? 0);
    sut(home, run, BUSY);
  };

  // One look after each line.
  const replay = (
    sut: typeof recordAsks,
    events: readonly RecordedEvent[],
    run = RUN,
  ): void => {
    for (const line of events.keys())
      lookAfter(sut, events.slice(0, line + 1), run);
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.mocked(awaitedBoundary).mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  describe('a question and a permission prompt', () => {
    it('Given a recorded question with no answer, When the asks are recorded 2 s later, Then it is journaled with its kind and the time it was raised', () => {
      // Arrange
      const sut = recordAsks;
      record(MANUAL.slice(0, 7));
      vi.setSystemTime('2026-12-20T23:23:57.117Z');

      // Act
      sut(home, RUN, BUSY);

      // Assert
      expect(journal()).toEqual([
        {
          kind: 'ask',
          ...RUN,
          ask: 'question',
          since: QUESTION_AT,
          at: '2026-12-20T23:23:57.117Z',
        },
      ]);
      expect(pending()).toEqual([{ ask: 'question', since: QUESTION_AT }]);
    });

    it.each([
      { probe: 'question', events: MANUAL, line: 6, expected: [] },
      {
        probe: 'question',
        events: MANUAL,
        line: 8,
        expected: [{ ask: 'question', since: QUESTION_AT }],
      },
      { probe: 'question', events: MANUAL, line: 9, expected: [] },
      {
        probe: 'write',
        events: MANUAL,
        line: 19,
        expected: [{ ask: 'permission', since: WRITE_AT }],
      },
      { probe: 'write', events: MANUAL, line: 20, expected: [] },
      {
        probe: 'push',
        events: PUSH,
        line: 15,
        expected: [{ ask: 'permission', since: PUSH_AT }],
      },
      { probe: 'push', events: PUSH, line: 16, expected: [] },
      {
        probe: 'question of the other run',
        events: AUTO,
        line: 8,
        expected: [{ ask: 'question', since: '2026-12-20T23:27:26.401Z' }],
      },
      {
        probe: 'question of the other run',
        events: AUTO,
        line: 9,
        expected: [],
      },
    ])(
      'Given the recorded $probe, When its first $line lines are replayed, Then $expected.length asks are pending',
      ({ events, line, expected }) => {
        // Arrange
        const sut = recordAsks;
        const run = runOf(events);

        // Act
        replay(sut, events.slice(0, line), run);

        // Assert
        expect(pending(run.fullId)).toEqual(expected);
      },
    );

    it('Given a recorded question, When it is answered, Then one line says that it is over', () => {
      // Arrange
      const sut = recordAsks;
      replay(sut, MANUAL.slice(0, 8));

      // Act
      lookAfter(sut, MANUAL.slice(0, 9));
      sut(home, RUN, BUSY);

      // Assert
      expect(journal().slice(1)).toEqual([
        {
          kind: 'ask-ended',
          ...RUN,
          since: QUESTION_AT,
          at: '2026-12-20T23:24:26.481Z',
        },
      ]);
    });

    it('Given a recorded question then a recorded write, When they are looked at twice each, Then they are two asks with one line each', () => {
      // Arrange
      const sut = recordAsks;

      // Act
      replay(sut, MANUAL.slice(0, 18));
      sut(home, RUN, BUSY);

      // Assert
      expect(journal().filter(({ kind }) => kind === 'ask')).toMatchObject([
        { ask: 'question', since: QUESTION_AT },
        { ask: 'permission', since: WRITE_AT },
      ]);
    });

    it('Given a recorded question answered between two looks, When the asks are recorded, Then nothing is journaled', () => {
      // Arrange
      const sut = recordAsks;

      // Act
      lookAfter(sut, MANUAL.slice(0, 10));

      // Assert
      expect(journal()).toEqual([]);
    });

    it('Given a recorded question of another session, When the asks are recorded, Then nothing is journaled', () => {
      // Arrange
      const sut = recordAsks;

      // Act
      lookAfter(sut, MANUAL.slice(0, 7), { ...RUN, fullId: OTHER_ID });

      // Assert
      expect(journal()).toEqual([]);
    });

    it('Given a pending ask in two sessions raised at the same time, When one is over, Then the other stays pending', () => {
      // Arrange
      const sut = pendingAsks;
      const file = join(home, 'journal');
      const { path } = RUN;
      const since = QUESTION_AT;
      appendEvent(file, {
        kind: 'session',
        path,
        name: 'toy-T-001-1',
        shortId: '12c837a3',
        fullId: RUN.fullId,
      });
      for (const fullId of [RUN.fullId, OTHER_ID])
        appendEvent(file, {
          kind: 'ask',
          path,
          fullId,
          ask: 'question',
          since,
        });
      appendEvent(file, { kind: 'ask-ended', path, fullId: OTHER_ID, since });

      // Act
      const result = [sut(home, RUN.fullId), sut(home, OTHER_ID)];

      // Assert
      expect(result).toEqual([[{ ask: 'question', since }], []]);
    });
  });

  describe('a turn that ended', () => {
    const STOP_AT = '2026-12-20T23:24:46.101Z';
    const ENDED = MANUAL.slice(0, 22);
    const PROSE = [{ ask: 'prose', since: STOP_AT }];
    const IDLE: ListedSession = { pid: 4343, status: 'idle' };
    const lookSince = (
      sut: typeof recordAsks,
      events: readonly RecordedEvent[],
      { after = 60_000, listed = IDLE, run = RUN } = {},
    ): void => {
      record(events);
      const last = events.findLast(
        ({ payload }) => payload.hook_event_name === 'Stop',
      );
      vi.setSystemTime(Date.parse(last?.at ?? '') + after);
      sut(home, run, listed);
    };

    it.each([
      { after: 59_999, lines: 22, expected: [] },
      { after: 60_000, lines: 22, expected: PROSE },
      { after: 60_079, lines: 24, expected: PROSE },
    ])(
      'Given the first $lines lines of the recorded run, When $after ms are over since its turn ended, Then $expected.length asks are pending',
      ({ after, lines, expected }) => {
        // Arrange
        const sut = recordAsks;

        // Act
        lookSince(sut, MANUAL.slice(0, lines), { after });

        // Assert
        expect(pending()).toEqual(expected);
      },
    );

    it.each([
      { status: 'idle', listed: IDLE, expected: PROSE },
      { status: 'no status', listed: { pid: 4343 }, expected: PROSE },
      { status: 'busy', listed: BUSY, expected: [] },
      {
        status: 'waiting',
        listed: waitingFor('input needed'),
        expected: [],
      },
    ])(
      'Given a turn that ended 60 s ago, When the session is listed as $status, Then $expected.length asks are pending',
      ({ listed, expected }) => {
        // Arrange
        const sut = recordAsks;

        // Act
        lookSince(sut, ENDED, { listed });

        // Assert
        expect(pending()).toEqual(expected);
      },
    );

    it('Given a recorded turn end built with no list of tasks, When 60 s are over, Then it is an ask', () => {
      // Arrange
      const sut = recordAsks;
      const stop = changed(lineOf(MANUAL, 22), { background_tasks: undefined });

      // Act
      lookSince(sut, [stop]);

      // Assert
      expect(pending()).toEqual(PROSE);
    });

    it('Given a recorded turn end with a task in flight, When 60 s are over, Then no ask is raised', () => {
      // Arrange
      const sut = recordAsks;
      const run = runOf(WITH_TASK);

      // Act
      lookSince(sut, WITH_TASK.slice(0, 34), { run });

      // Assert
      expect(journal()).toEqual([]);
    });

    it('Given a recorded turn end, When the context of the idle session is compacted, Then the ask is raised and stays pending', () => {
      // Arrange
      const sut = recordAsks;
      const run = runOf(WITH_TASK);
      const compacted = WITH_TASK.slice(0, COMPACTION_LINE);
      const expected = [{ ask: 'prose', since: '2026-12-22T21:45:23.785Z' }];

      // Act
      lookSince(sut, compacted.slice(0, -1), { run });
      const before = pending(run.fullId);
      lookSince(sut, compacted, { run, after: 65_000 });

      // Assert
      expect(before).toEqual(expected);
      expect(pending(run.fullId)).toEqual(expected);
    });

    it('Given a turn that ended at a boundary, When the boundary is crossed later, Then the ask is raised then, and not before', () => {
      // Arrange
      const sut = recordAsks;
      vi.mocked(awaitedBoundary).mockReturnValueOnce({
        runId: 'capitalize-text',
        phase: 'documentation',
        mode: 'compact',
      });

      // Act
      lookSince(sut, ENDED);
      const atBoundary = pending();
      lookSince(sut, ENDED, { after: 65_000 });

      // Assert
      expect(atBoundary).toEqual([]);
      expect(pending()).toEqual(PROSE);
      expect(awaitedBoundary).toHaveBeenCalledWith(home, RUN);
    });

    it('Given a turn that ended, When it is looked at before 60 s and after its ask, Then its boundary is read once', () => {
      // Arrange
      const sut = recordAsks;

      // Act
      for (const after of [59_999, 60_000, 65_000])
        lookSince(sut, ENDED, { after });

      // Assert
      expect(awaitedBoundary).toHaveBeenCalledOnce();
      expect(journal()).toHaveLength(1);
    });

    it.each([
      { given: 'the end of a sub-agent', line: 23, expected: PROSE },
      { given: 'a notification', line: 24, expected: PROSE },
      { given: 'a prompt of the owner', line: 5, expected: [] },
      { given: 'the end of the session', line: 25, expected: [] },
    ])(
      'Given a turn that ended and its ask, When the events are built to go on with $given, Then $expected.length asks are pending',
      ({ line, expected }) => {
        // Arrange
        const sut = recordAsks;
        lookSince(sut, ENDED);

        // Act
        lookSince(sut, followedBy(ENDED, lineOf(MANUAL, line)), {
          after: 65_000,
          listed: BUSY,
        });

        // Assert
        expect(pending()).toEqual(expected);
      },
    );
  });

  describe('built from recorded lines', () => {
    const WRITE = MANUAL.slice(0, 18);
    const OF_SUBAGENT = [
      ...MANUAL.slice(0, 17),
      changed(lineOf(MANUAL, 18), { agent_id: SUBAGENT }),
    ];
    const PENDING_WRITE = [{ ask: 'permission', since: WRITE_AT }];

    it.each([
      { given: 'the batch of a denied call', line: 21 },
      { given: 'the end of the turn', line: 22 },
      { given: 'a prompt of the owner', line: 5 },
      { given: 'a resume of the session', line: 4 },
      { given: 'the end of the session', line: 25 },
    ])(
      'Given a write with no answer, When it is followed by $given, Then the ask is over',
      ({ line }) => {
        // Arrange
        const sut = recordAsks;
        lookAfter(sut, WRITE);

        // Act
        lookAfter(sut, followedBy(WRITE, lineOf(MANUAL, line)));

        // Assert
        expect(pending()).toEqual([]);
        expect(journal()).toHaveLength(2);
      },
    );

    it('Given a write with no recorded input and no answer, When it ends, Then the ask is over', () => {
      // Arrange
      const sut = recordAsks;
      const asked = [
        ...WRITE.slice(0, -1),
        changed(lineOf(WRITE, 18), { tool_input: undefined }),
      ];
      lookAfter(sut, asked);
      const before = pending();

      // Act
      lookAfter(sut, [...asked, lineOf(MANUAL, 20)]);

      // Assert
      expect(before).toEqual(PENDING_WRITE);
      expect(pending()).toEqual([]);
    });

    it.each([
      { answered: 'the main thread', agent: undefined, left: 1 },
      { answered: 'the sub-agent', agent: SUBAGENT, left: 0 },
    ])(
      'Given a write that the main thread asks for and one that a sub-agent asks for, When $answered has its answer, Then only the other ask stays pending',
      ({ agent, left }) => {
        // Arrange
        const sut = recordAsks;
        const at = '2026-12-20T23:24:30.000Z';
        const { payload } = changed(lineOf(MANUAL, 18), { agent_id: SUBAGENT });
        const both = [...WRITE, { at, payload }];
        const asks = [...PENDING_WRITE, { ask: 'permission', since: at }];
        lookAfter(sut, both);
        const before = pending();

        // Act
        lookAfter(sut, [
          ...both,
          changed(lineOf(MANUAL, 20), { agent_id: agent }),
        ]);

        // Assert
        expect(before).toEqual(asks);
        expect(pending()).toEqual([asks[left]]);
      },
    );

    it.each([
      { given: 'the end of another tool', event: lineOf(MANUAL, 12) },
      {
        given: 'the end of a write of another file',
        event: changed(lineOf(MANUAL, 20), {
          tool_input: { file_path: '/work/other', content: 'Blue\n' },
        }),
      },
      {
        given: 'the end of another tool with the same input',
        event: changed(lineOf(MANUAL, 20), { tool_name: 'Edit' }),
      },
      {
        given: 'the end of a write with no recorded input',
        event: changed(lineOf(MANUAL, 20), { tool_input: undefined }),
      },
      {
        given: 'the same call before it runs',
        event: lineOf(MANUAL, 17),
      },
      {
        given: 'the same call of a sub-agent',
        event: changed(lineOf(MANUAL, 20), { agent_id: SUBAGENT }),
      },
      { given: 'the end of a sub-agent', event: lineOf(MANUAL, 23) },
    ])(
      'Given a write with no answer, When it is followed by $given, Then the ask stays pending',
      ({ event }) => {
        // Arrange
        const sut = recordAsks;
        lookAfter(sut, WRITE);

        // Act
        lookAfter(sut, [...WRITE, event]);

        // Assert
        expect(pending()).toEqual(PENDING_WRITE);
        expect(journal()).toHaveLength(1);
      },
    );

    it.each([
      {
        given: 'the turn of the main thread ends',
        event: lineOf(MANUAL, 22),
        expected: PENDING_WRITE,
      },
      {
        given: 'the sub-agent has its answer',
        event: changed(lineOf(MANUAL, 20), { agent_id: SUBAGENT }),
        expected: [],
      },
      {
        given: 'the sub-agent ends',
        event: changed(lineOf(MANUAL, 23), { agent_id: SUBAGENT }),
        expected: [],
      },
      {
        given: 'the context of the session is compacted',
        event: changed(lineOf(WITH_TASK, COMPACTION_LINE), {
          session_id: RUN.fullId,
        }),
        expected: PENDING_WRITE,
      },
      {
        given: 'the session is resumed',
        event: lineOf(MANUAL, 4),
        expected: [],
      },
    ])(
      'Given a write that a sub-agent asks for, When $given, Then $expected.length asks are pending',
      ({ event, expected }) => {
        // Arrange
        const sut = recordAsks;
        lookAfter(sut, OF_SUBAGENT);

        // Act
        lookAfter(sut, followedBy(OF_SUBAGENT, event));

        // Assert
        expect(pending()).toEqual(expected);
      },
    );
  });

  describe('built from the documented values of the listing', () => {
    const AT = '2026-12-28T10:00:00.000Z';
    const LATER = '2026-12-28T10:00:05.000Z';
    const lookAt = (
      sut: typeof recordAsks,
      at: string,
      listed: ListedSession,
    ): void => {
      vi.setSystemTime(at);
      sut(home, RUN, listed);
    };

    it.each([
      { prompt: 'sandbox request', ask: 'sandbox' },
      { prompt: 'dialog open', ask: 'dialog' },
      { prompt: 'worker request', ask: 'dialog' },
      { prompt: 'a prompt of a later version', ask: 'dialog' },
    ])(
      'Given a session that waits for "$prompt", When it is looked at twice, Then one ask of the kind $ask is raised at the first look',
      ({ prompt, ask }) => {
        // Arrange
        const sut = recordAsks;

        // Act
        lookAt(sut, AT, waitingFor(prompt));
        lookAt(sut, LATER, waitingFor(prompt));

        // Assert
        expect(journal()).toEqual([
          { kind: 'ask', ...RUN, ask, since: AT, at: AT },
        ]);
        expect(pending()).toEqual([{ ask, since: AT }]);
      },
    );

    it('Given a pending sandbox request, When the session works then waits for another one, Then the first is over and the second is another ask', () => {
      // Arrange
      const sut = recordAsks;
      lookAt(sut, AT, waitingFor('sandbox request'));

      // Act
      lookAt(sut, LATER, BUSY);
      const whileItWorks = pending();
      const again = '2026-12-28T10:00:10.000Z';
      lookAt(sut, again, waitingFor('sandbox request'));

      // Assert
      expect(whileItWorks).toEqual([]);
      expect(journal()[1]).toEqual({
        kind: 'ask-ended',
        ...RUN,
        since: AT,
        at: LATER,
      });
      expect(pending()).toEqual([{ ask: 'sandbox', since: again }]);
    });

    it('Given a pending sandbox request, When the session waits for a dialog, Then the sandbox request is over and the dialog is pending', () => {
      // Arrange
      const sut = recordAsks;
      lookAt(sut, AT, waitingFor('sandbox request'));

      // Act
      lookAt(sut, LATER, waitingFor('dialog open'));

      // Assert
      expect(pending()).toEqual([{ ask: 'dialog', since: LATER }]);
    });

    it.each([
      { given: 'input needed', listed: waitingFor('input needed') },
      { given: 'permission prompt', listed: waitingFor('permission prompt') },
      { given: 'nothing it names', listed: { pid: 4343, status: 'waiting' } },
      {
        given: 'a dialog that its status denies',
        listed: { ...waitingFor('dialog open'), status: 'busy' },
      },
    ])(
      'Given a session with no event that waits for $given, When it is looked at, Then no ask is raised',
      ({ listed }) => {
        // Arrange
        const sut = recordAsks;

        // Act
        lookAt(sut, AT, listed);

        // Assert
        expect(journal()).toEqual([]);
      },
    );

    it('Given a recorded push with no answer, When its session waits for a sandbox request then works, Then only the sandbox request is over', () => {
      // Arrange
      const sut = recordAsks;
      const run = runOf(PUSH);
      const push = { ask: 'permission', since: PUSH_AT };
      const events = PUSH.slice(0, 14);
      lookAfter(sut, events, run);

      // Act
      vi.setSystemTime(AT);
      sut(home, run, waitingFor('sandbox request'));
      const whileItWaits = pending(run.fullId);
      sut(home, run, BUSY);

      // Assert
      expect(whileItWaits).toEqual([push, { ask: 'sandbox', since: AT }]);
      expect(pending(run.fullId)).toEqual([push]);
    });
  });
});
