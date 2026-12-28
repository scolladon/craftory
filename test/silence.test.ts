import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
const WAIT = `${NAME} waits on a background task: Design capitalize function`;
const DEAD = `${NAME} is dead, with no status`;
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
      const result = sut('alive', home, SESSION);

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
      const result = sut('alive', home, SESSION);

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it.each([
    {
      given: 'a dead session',
      liveness: 'dead',
      expected: DEAD,
    },
    {
      given: 'an empty listing',
      liveness: 'unknown',
      expected: `${NAME} may be alive or dead: the session listing does not show it`,
    },
  ] as const)(
    'Given $given whose last turn end holds a live task, When its silence is read, Then the task is not named',
    ({ liveness, expected }) => {
      // Arrange
      const sut = silenceOf;
      recordUpTo(LINE_OF.stopWithTask);

      // Act
      const result = sut(liveness, home, SESSION);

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
      const result = sut('dead', home, SESSION);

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
    const result = sut('alive', home, SESSION);

    // Assert
    expect(result).toBeUndefined();
  });

  it('Given a turn end with a live task, then a recorded notification, When the silence of the live session is read, Then the task is still named', () => {
    // Arrange
    const sut = silenceOf;
    recordUpTo(LINE_OF.stopWithTask);
    recordEvent(home, IDLE_PROMPT);

    // Act
    const result = sut('alive', home, SESSION);

    // Assert
    expect(result).toBe(WAIT);
  });

  it('Given a turn end with a live task, built to go on with a recorded compaction, When the silence of the live session is read, Then the task is still named', () => {
    // Arrange
    const sut = silenceOf;
    recordUpTo(LINE_OF.stopWithTask);
    recordEvent(home, PAYLOADS[LINE_OF.compaction - 1] ?? '');

    // Act
    const result = sut('alive', home, SESSION);

    // Assert
    expect(result).toBe(WAIT);
  });

  it('Given a call that a guard denied, then a turn end with a live task, When the silence of the live session is read, Then the task is named', () => {
    // Arrange
    const sut = silenceOf;
    for (const payload of DENIED_CALL) recordEvent(home, payload);
    recordStop(FULL_ID, 'Design');

    // Act
    const result = sut('alive', home, SESSION);

    // Assert
    expect(result).toBe(`${NAME} waits on a background task: Design`);
  });

  it('Given a live task of another session, When the silence of a live session is read, Then nothing is said', () => {
    // Arrange
    const sut = silenceOf;
    recordStop(FULL_ID);
    recordStop(OTHER_ID, 'Design');

    // Act
    const result = sut('alive', home, SESSION);

    // Assert
    expect(result).toBeUndefined();
  });

  it('Given two live tasks and control characters in the first, When the silence is read, Then the first is named on one line with none', () => {
    // Arrange
    const sut = silenceOf;
    recordStop(FULL_ID, '\u001b[31mDesign\r\nit\u009b0m', 'Plan');

    // Act
    const result = sut('alive', home, SESSION);

    // Assert
    expect(result).toBe(`${NAME} waits on a background task: [31mDesign it 0m`);
  });
});
