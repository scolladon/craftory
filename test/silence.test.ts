import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendEvent } from '../src/journal.ts';
import { recordEvent } from '../src/recorder.ts';
import { silenceOf } from '../src/silence.ts';

const FULL_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
const OTHER_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
const NAME = 'toy-T-003-1';
const SESSION = {
  name: NAME,
  path: '/work/toy',
  shortId: '0a8cdda2',
  fullId: FULL_ID,
};
const LIVE_ENTRY = { sessionId: FULL_ID, pid: 4343 };
const DEAD_ENTRY = { sessionId: FULL_ID, state: 'failed' };
const LOST_ENTRY = { sessionId: FULL_ID, state: 'blocked' };
const WAIT = `${NAME} waits on a background task: Design capitalize function`;
const DEAD = `${NAME} is dead, with no status`;
const UNKNOWN = `${NAME} may be alive or dead: the session listing does not show it`;
const NO_PROCESS = `${NAME} may be alive or dead: the session listing shows it with no process`;
const FLAGGED = `${NAME} gives no sign of work: it is stuck or in a long call, claude attach 0a8cdda2 opens it`;
const FIRST_AT = '2026-12-22T14:02:10.000Z';
const LATER_AT = '2026-12-22T14:02:11.000Z';
const EVENTS = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB12',
  'events-t003.jsonl',
);
const DENIED_EVENTS = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB14',
  'events-a.jsonl',
);
const IDLE_EVENTS = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB2',
  'events-manual.jsonl',
);
const PAYLOADS = readFileSync(EVENTS, 'utf8')
  .split('\n')
  .filter((line) => line !== '')
  .map((line) => JSON.stringify(JSON.parse(line).payload));
// The push that a guard denied: it fires these two events, and none after the tool.
const DENIED_CALL = readFileSync(DENIED_EVENTS, 'utf8')
  .split('\n')
  .slice(16, 18)
  .map((line) => ({ ...JSON.parse(line).payload, session_id: FULL_ID }))
  .map((payload) => JSON.stringify(payload));
// What the CLI fires 60 s after a turn end.
const IDLE_PROMPT = JSON.stringify({
  ...JSON.parse(readFileSync(IDLE_EVENTS, 'utf8').split('\n')[23] ?? '')
    .payload,
  session_id: FULL_ID,
});
const LINE_OF = {
  runningTurn: 6,
  stopWithTask: 34,
  toolOfSubagent: 35,
  stopOfSubagent: 63,
  answer: 65,
  stopWithNoTask: 109,
  compaction: 174,
};

describe('silenceOf', () => {
  let root: string;
  let home: string;

  const recordUpTo = (line: number): void => {
    for (const payload of PAYLOADS.slice(0, line)) recordEvent(home, payload);
  };

  const recordStop = (
    fullId: string,
    ...descriptions: readonly string[]
  ): void =>
    recordEvent(
      home,
      JSON.stringify({
        session_id: fullId,
        hook_event_name: 'Stop',
        background_tasks: descriptions.map((description) => ({ description })),
      }),
    );

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    { given: 'a turn end with a live task', line: LINE_OF.stopWithTask },
    { given: 'a tool of the sub-agent', line: LINE_OF.toolOfSubagent },
    { given: 'the end of the sub-agent', line: LINE_OF.stopOfSubagent },
  ])(
    'Given a live session whose last event is $given, When its silence is read, Then it waits on that task',
    ({ line }) => {
      // Arrange
      const sut = silenceOf;
      recordUpTo(line);

      // Act
      const result = sut(LIVE_ENTRY, home, SESSION);

      // Assert
      expect(result).toBe(WAIT);
    },
  );

  it.each([
    { given: 'a tool of a running turn', line: LINE_OF.runningTurn },
    { given: 'the answer of the sub-agent', line: LINE_OF.answer },
    { given: 'a turn end with no task', line: LINE_OF.stopWithNoTask },
    { given: 'not recorded', line: 0 },
  ])(
    'Given a live session whose last event is $given, When its silence is read, Then nothing is said',
    ({ line }) => {
      // Arrange
      const sut = silenceOf;
      recordUpTo(line);

      // Act
      const result = sut(LIVE_ENTRY, home, SESSION);

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it.each([
    {
      given: 'a dead session',
      listed: DEAD_ENTRY,
      expected: DEAD,
    },
    {
      given: 'an empty listing',
      listed: undefined,
      expected: UNKNOWN,
    },
    {
      given: 'a session listed with no process and no end',
      listed: LOST_ENTRY,
      expected: NO_PROCESS,
    },
  ])(
    'Given $given whose last turn end holds a live task, When its silence is read, Then the task is not named',
    ({ listed, expected }) => {
      // Arrange
      const sut = silenceOf;
      recordUpTo(LINE_OF.stopWithTask);

      // Act
      const result = sut(listed, home, SESSION);

      // Assert
      expect(result).toBe(expected);
    },
  );

  it.each([
    { resumes: 1, expected: DEAD },
    {
      resumes: 2,
      expected: `${DEAD}, after 2 resumes: claude attach 0a8cdda2 opens it, craftory pause --now cuts it`,
    },
  ])(
    'Given a dead session with $resumes resumes in the journal, When its silence is read, Then it is "$expected"',
    ({ resumes, expected }) => {
      // Arrange
      const sut = silenceOf;
      const { path, fullId } = SESSION;
      for (let resume = 0; resume < resumes; resume += 1)
        appendEvent(join(home, 'journal'), { kind: 'resume', path, fullId });

      // Act
      const result = sut(DEAD_ENTRY, home, SESSION);

      // Assert
      expect(result).toBe(expected);
    },
  );

  it('Given a turn end with a live task, then a call that a guard denied, When the silence of the live session is read, Then nothing is said', () => {
    // Arrange
    const sut = silenceOf;
    recordUpTo(LINE_OF.stopWithTask);
    for (const payload of DENIED_CALL) recordEvent(home, payload);

    // Act
    const result = sut(LIVE_ENTRY, home, SESSION);

    // Assert
    expect(result).toBeUndefined();
  });

  it('Given a turn end with a live task, then a recorded notification, When the silence of the live session is read, Then the task is still named', () => {
    // Arrange
    const sut = silenceOf;
    recordUpTo(LINE_OF.stopWithTask);
    recordEvent(home, IDLE_PROMPT);

    // Act
    const result = sut(LIVE_ENTRY, home, SESSION);

    // Assert
    expect(result).toBe(WAIT);
  });

  it('Given a turn end with a live task, built to go on with a recorded compaction, When the silence of the live session is read, Then the task is still named', () => {
    // Arrange
    const sut = silenceOf;
    recordUpTo(LINE_OF.stopWithTask);
    recordEvent(home, PAYLOADS[LINE_OF.compaction - 1] ?? '');

    // Act
    const result = sut(LIVE_ENTRY, home, SESSION);

    // Assert
    expect(result).toBe(WAIT);
  });

  it('Given a call that a guard denied, then a turn end with a live task, When the silence of the live session is read, Then the task is named', () => {
    // Arrange
    const sut = silenceOf;
    for (const payload of DENIED_CALL) recordEvent(home, payload);
    recordStop(FULL_ID, 'Design');

    // Act
    const result = sut(LIVE_ENTRY, home, SESSION);

    // Assert
    expect(result).toBe(`${NAME} waits on a background task: Design`);
  });

  it('Given a live task of another session, When the silence of a live session is read, Then nothing is said', () => {
    // Arrange
    const sut = silenceOf;
    recordStop(FULL_ID);
    recordStop(OTHER_ID, 'Design');

    // Act
    const result = sut(LIVE_ENTRY, home, SESSION);

    // Assert
    expect(result).toBeUndefined();
  });

  it('Given two live tasks and control characters in the first, When the silence is read, Then the first is named on one line with none', () => {
    // Arrange
    const sut = silenceOf;
    recordStop(FULL_ID, '\u001b[31mDesign\r\nit\u009b0m', 'Plan');

    // Act
    const result = sut(LIVE_ENTRY, home, SESSION);

    // Assert
    expect(result).toBe(`${NAME} waits on a background task: [31mDesign it 0m`);
  });

  describe('a silence that was flagged', () => {
    const recordAt = (at: string, payload: object = {}): void => {
      vi.setSystemTime(at);
      recordEvent(
        home,
        JSON.stringify({
          session_id: FULL_ID,
          hook_event_name: 'PreToolUse',
          ...payload,
        }),
      );
    };
    // The time of a file is real: the clock of the test does not set it.
    const transcriptGrownAt = (at: string): string => {
      const transcript = join(root, 'transcript.jsonl');
      writeFileSync(transcript, '');
      utimesSync(transcript, new Date(at), new Date(at));
      return transcript;
    };
    const flag = (since: string, fullId = FULL_ID): void =>
      appendEvent(join(home, 'journal'), {
        kind: 'silent',
        path: SESSION.path,
        fullId,
        since,
      });

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      {
        given: 'an event, and no transcript path',
        since: FIRST_AT,
        arrange: () => recordAt(FIRST_AT),
      },
      {
        given: 'an event, and a transcript that is not there',
        since: FIRST_AT,
        arrange: () =>
          recordAt(FIRST_AT, { transcript_path: join(root, 'none.jsonl') }),
      },
      {
        given: 'an event that is later than its transcript',
        since: LATER_AT,
        arrange: () =>
          recordAt(LATER_AT, { transcript_path: transcriptGrownAt(FIRST_AT) }),
      },
      {
        given: 'a transcript that grew after the last event',
        since: LATER_AT,
        arrange: () =>
          recordAt(FIRST_AT, { transcript_path: transcriptGrownAt(LATER_AT) }),
      },
      {
        given: 'an event of a sub-agent',
        since: LATER_AT,
        arrange: () => {
          recordAt(FIRST_AT);
          recordAt(LATER_AT, { agent_id: 'a1' });
        },
      },
      {
        given: 'a turn end with a live task',
        since: FIRST_AT,
        arrange: () =>
          recordAt(FIRST_AT, {
            hook_event_name: 'Stop',
            background_tasks: [{ description: 'Design' }],
          }),
      },
    ])(
      'Given a live session whose last sign is $given, When that silence is flagged, Then it gives no sign of work',
      ({ since, arrange }) => {
        // Arrange
        const sut = silenceOf;
        arrange();
        flag(since);

        // Act
        const result = sut(LIVE_ENTRY, home, SESSION);

        // Assert
        expect(result).toBe(FLAGGED);
      },
    );

    it.each([
      {
        given: 'a flag of another session',
        arrange: () => {
          recordAt(FIRST_AT);
          flag(FIRST_AT, OTHER_ID);
        },
      },
      {
        given: 'a flag, then an event',
        arrange: () => {
          recordAt(FIRST_AT);
          flag(FIRST_AT);
          recordAt(LATER_AT);
        },
      },
      {
        given: 'a flag, then a transcript that grew',
        arrange: () => {
          recordAt(FIRST_AT, { transcript_path: transcriptGrownAt(FIRST_AT) });
          flag(FIRST_AT);
          transcriptGrownAt(LATER_AT);
        },
      },
      {
        given: 'an ask that was raised by the last event',
        arrange: () => {
          recordAt(FIRST_AT, { hook_event_name: 'PermissionRequest' });
          appendEvent(join(home, 'journal'), {
            kind: 'ask',
            path: SESSION.path,
            fullId: FULL_ID,
            ask: 'permission',
            since: FIRST_AT,
          });
        },
      },
      { given: 'a flag, and no recorded event', arrange: () => flag(FIRST_AT) },
    ])(
      'Given $given, When the silence of the live session is read, Then nothing is said',
      ({ arrange }) => {
        // Arrange
        const sut = silenceOf;
        arrange();

        // Act
        const result = sut(LIVE_ENTRY, home, SESSION);

        // Assert
        expect(result).toBeUndefined();
      },
    );

    it.each([
      { given: 'dead', listed: DEAD_ENTRY, expected: DEAD },
      { given: 'not listed', listed: undefined, expected: UNKNOWN },
      {
        given: 'listed with no process',
        listed: LOST_ENTRY,
        expected: NO_PROCESS,
      },
    ])(
      'Given a session that was flagged, When it is $given, Then it is "$expected"',
      ({ listed, expected }) => {
        // Arrange
        const sut = silenceOf;
        recordAt(FIRST_AT);
        flag(FIRST_AT);

        // Act
        const result = sut(listed, home, SESSION);

        // Assert
        expect(result).toBe(expected);
      },
    );
  });
});
