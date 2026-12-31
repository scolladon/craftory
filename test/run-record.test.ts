import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recordEvent } from '../src/recorder.ts';
import {
  isCompacted,
  keepRecord,
  outcomesIn,
  phaseIn,
  readKeptRecord,
} from '../src/run-record.ts';
import { start } from '../src/start.ts';
import { createStateDir } from '../src/state-dir.ts';
import { calls } from './claude.ts';
import {
  COMPACT_ONCE,
  NEVER_COMPACT,
  recordedText,
  SPLIT,
} from './recorded.ts';
import {
  nextPolls,
  openScene,
  PULL_REQUEST,
  RUN_ID,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { seeded } from './seeded.ts';
import { stateDirIn, writeStatus, writeTranscript } from './session.ts';

const STEPS = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB12',
  'steps.jsonl',
);
const LEFT_BY_RUN = 10;
// The recorded run record of craft.
const RECORD: string = JSON.parse(
  readFileSync(STEPS, 'utf8').split('\n')[LEFT_BY_RUN - 1] ?? '',
).ledgers['capitalize-text.md'];
const cutBefore = (text: string): string => {
  const index = RECORD.indexOf(text);
  if (index === -1) throw new Error(`no recorded line holds ${text}`);
  return RECORD.slice(0, RECORD.lastIndexOf('\n', index) + 1);
};
const START = 'toy-1 design PHASE-START(design): 2026-12-22T21:43:39Z\n';

describe('phaseIn', () => {
  it.each([
    { given: 'whole', record: RECORD, expected: 'propose' },
    {
      given: 'cut before the implementation ends',
      record: cutBefore(' PHASE-DONE(implementation)'),
      expected: 'implementation',
    },
    {
      given: 'cut before the implementation starts',
      record: cutBefore(' PHASE-START(implementation)'),
      expected: 'planning',
    },
  ])(
    'Given the recorded run record $given, When its phase is read, Then it is $expected',
    ({ record, expected }) => {
      // Arrange
      const sut = phaseIn;

      // Act
      const result = sut(record);

      // Assert
      expect(result).toBe(expected);
    },
  );

  it.each([
    {
      given: 'the start of a phase told in a note',
      line: 'toy-1 build NOTE: then PHASE-START(build): 2026-12-22T21:44:47Z',
    },
    {
      given: 'a start whose two names differ',
      line: 'toy-1 build PHASE-START(verify): 2026-12-22T21:44:47Z',
    },
    {
      given: 'a start with more words after its time',
      line: 'toy-1 build PHASE-START(build): 2026-12-22T21:44:47Z again',
    },
    {
      given: 'a phase that ended',
      line: 'toy-1 build PHASE-DONE(build): all green',
    },
  ])(
    'Given $given as the last line, When the phase is read, Then it is the one that started before',
    ({ line }) => {
      // Arrange
      const sut = phaseIn;

      // Act
      const result = sut(`${START}${line}\n`);

      // Assert
      expect(result).toBe('design');
    },
  );

  // A regex takes each of these for the end of a line. The record ends its lines with \n alone.
  const SEPARATORS = ['\r', '\u2028', '\u2029'];

  it.each(
    SEPARATORS.flatMap((separator) => [
      {
        code: separator.charCodeAt(0),
        place: 'before',
        line: `toy-1 build NOTE: x${separator}toy-1 build PHASE-START(build): Z`,
      },
      {
        code: separator.charCodeAt(0),
        place: 'after',
        line: `toy-1 build PHASE-START(build): Z${separator}x`,
      },
    ]),
  )(
    'Given the start of a phase with the character $code $place it in its line, When the phase is read, Then it is the one that started before',
    ({ line }) => {
      // Arrange
      const sut = phaseIn;

      // Act
      const result = sut(`${START}${line}\n`);

      // Assert
      expect(result).toBe('design');
    },
  );

  it('Given 2000 records that hold starts inside other lines, When their phases are read, Then each one is that of the last line that is wholly a start', () => {
    // Arrange
    const sut = phaseIn;
    const SEED = 20_261_228;
    const RECORDS = 2000;
    const PHASES = ['design', 'planning', 'build', 'verify'];
    const below = seeded(SEED);
    const pick = (values: readonly string[]): string =>
      values[below(values.length)] ?? '';
    const startOf = (phase: string): string =>
      `toy-1 ${phase} PHASE-START(${phase}): 2026-12-22T21:43:39Z`;
    const lineOf = (): { text: string; phase?: string } => {
      const phase = pick(PHASES);
      const start = startOf(phase);
      const separator = pick([...SEPARATORS, ' ']);
      const texts = [
        `toy-1 build NOTE: x${separator}${start}`,
        `${start}${separator}x`,
        `${start}${separator}${startOf(pick(PHASES))}`,
      ];
      return below(3) === 0 ? { text: start, phase } : { text: pick(texts) };
    };
    const records = Array.from({ length: RECORDS }, () =>
      Array.from({ length: 1 + below(5) }, lineOf),
    );
    const expected = records.map(
      (lines) => lines.findLast(({ phase }) => phase !== undefined)?.phase,
    );

    // Act
    const result = records.map((lines) =>
      sut(lines.map(({ text }) => `${text}\n`).join('')),
    );

    // Assert
    expect(result).toEqual(expected);
  });

  it('Given a record where no phase started, When the phase is read, Then there is none', () => {
    // Arrange
    const sut = phaseIn;

    // Act
    const result = sut('toy-1 workspace NOTE: opened\n');

    // Assert
    expect(result).toBeUndefined();
  });
});

describe('outcomesIn', () => {
  it.each([
    {
      given: 'a run that compacted at its first boundary alone',
      record: COMPACT_ONCE,
      expected: [
        { phase: 'implementation', outcome: 'compacted 129256->31175' },
        {
          phase: 'documentation',
          outcome: 'not compacted: context 100089 below 120000',
        },
      ],
    },
    {
      given: 'a run that compacted at no boundary',
      record: NEVER_COMPACT,
      expected: [
        {
          phase: 'implementation',
          outcome: 'not compacted: context 86665 below 120000',
        },
        {
          phase: 'documentation',
          outcome: 'not compacted: context 96553 below 120000',
        },
      ],
    },
    {
      given: 'a split run',
      record: SPLIT,
      expected: [
        { phase: 'implementation', outcome: 'joined' },
        { phase: 'documentation', outcome: 'joined' },
      ],
    },
  ])(
    'Given the recorded run record of $given, When its outcomes are read, Then there is one for each boundary, in order',
    ({ record, expected }) => {
      // Arrange
      const sut = outcomesIn;

      // Act
      const result = sut(recordedText(record));

      // Assert
      expect(result).toEqual(expected);
    },
  );

  it('Given a phase whose name holds a digit and a hyphen, When the outcomes are read, Then its own is there', () => {
    // Arrange
    const sut = outcomesIn;

    // Act
    const result = sut('toy-1 verify-2 BOUNDARY-CROSSED(verify-2): joined\n');

    // Assert
    expect(result).toEqual([{ phase: 'verify-2', outcome: 'joined' }]);
  });

  it.each([
    {
      given: 'the recorded line that opens a boundary',
      line: recordedText(COMPACT_ONCE, 30, 30),
    },
    {
      given: 'a boundary whose two names differ',
      line: 'toy-1 build BOUNDARY-CROSSED(verify): joined',
    },
    {
      given: 'a boundary told in a note',
      line: 'toy-1 build NOTE: build BOUNDARY-CROSSED(build): joined',
    },
    {
      given: 'a boundary with no outcome',
      line: 'toy-1 build BOUNDARY-CROSSED(build): ',
    },
    {
      given: 'an outcome cut by a carriage return',
      line: 'toy-1 build BOUNDARY-CROSSED(build): joined\rx',
    },
  ])(
    'Given $given, When the outcomes are read, Then there is none',
    ({ line }) => {
      // Arrange
      const sut = outcomesIn;

      // Act
      const result = sut(`${line}\n`);

      // Assert
      expect(result).toEqual([]);
    },
  );
});

describe('isCompacted', () => {
  it.each([
    {
      given: 'compacted at its first boundary alone',
      record: COMPACT_ONCE,
      expected: [true, false],
    },
    { given: 'was split', record: SPLIT, expected: [false, false] },
  ])(
    'Given the recorded outcomes of a run that $given, When each is asked if it compacted, Then the answers are $expected',
    ({ record, expected }) => {
      // Arrange
      const sut = isCompacted;

      // Act
      const result = outcomesIn(recordedText(record)).map(sut);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

const BEFORE_BOUNDARIES = 30;
const LOOK_POLLS = 5;
const STDOUT_OBJECT = JSON.stringify({ toolUseResult: { stdout: {} } });

describe('keepRecord', () => {
  let scene: Scene;
  let stateDir: string;
  let record: string;

  // A join names its run on its launch line.
  const joined = () => ({
    path: scene.path,
    fullId: 'session-1',
    at: '2026-12-31T09:00:00.000Z',
    joins: RUN_ID,
    stateDir,
  });

  beforeEach(() => {
    scene = openScene('working');
    stateDir = createStateDir(scene.root);
    const records = join(scene.path, '.git', 'craft-runs');
    mkdirSync(records);
    record = join(records, `${RUN_ID}.md`);
  });

  afterEach(() => {
    scene.close();
  });

  it('Given a kept record that craft goes on with and then removes, When it is read, Then it holds every line', () => {
    // Arrange
    const sut = keepRecord;
    writeFileSync(record, 'one\n');

    // Act
    sut(scene.home, joined());
    appendFileSync(record, 'two\n');
    rmSync(record);
    const result = readKeptRecord(stateDir);

    // Assert
    expect(result).toBe('one\ntwo\n');
  });

  it('Given a run that only the transcript of its session names, When its record is kept, Then it is found', () => {
    // Arrange
    const sut = keepRecord;
    writeFileSync(record, 'one\n');
    const { joins: _, ...opening } = joined();
    recordEvent(
      scene.home,
      JSON.stringify({
        session_id: opening.fullId,
        transcript_path: writeTranscript(stateDir),
      }),
    );

    // Act
    sut(scene.home, opening);

    // Assert
    expect(readKeptRecord(stateDir)).toBe('one\n');
  });

  it('Given a record that is kept, When another file takes its name and it is kept again, Then the first one stays', () => {
    // Arrange
    const sut = keepRecord;
    writeFileSync(record, 'one\n');
    sut(scene.home, joined());
    rmSync(record);
    writeFileSync(record, 'another\n');

    // Act
    sut(scene.home, joined());

    // Assert
    expect(readKeptRecord(stateDir)).toBe('one\n');
  });

  it('Given a record that is not there yet, When it is kept at two looks, Then the second one finds it', () => {
    // Arrange
    const sut = keepRecord;
    sut(scene.home, joined());
    const atFirst = readKeptRecord(stateDir);
    writeFileSync(record, 'one\n');

    // Act
    sut(scene.home, joined());

    // Assert
    expect(atFirst).toBeUndefined();
    expect(readKeptRecord(stateDir)).toBe('one\n');
  });

  it('Given a cleanup, When its record is kept, Then nothing is', () => {
    // Arrange
    const sut = keepRecord;
    writeFileSync(record, 'one\n');

    // Act
    sut(scene.home, { ...joined(), cleans: '/runs/run-1' });

    // Assert
    expect(readKeptRecord(stateDir)).toBeUndefined();
  });

  it('Given a session that named no run yet, When its record is kept, Then nothing is, not even the record of no run', () => {
    // Arrange
    const sut = keepRecord;
    writeFileSync(join(scene.path, '.git', 'craft-runs', 'undefined.md'), 'x');
    const { joins: _, ...opening } = joined();

    // Act
    sut(scene.home, opening);

    // Assert
    expect(readKeptRecord(stateDir)).toBeUndefined();
  });

  it.each([
    { given: 'a stdout that is no string', line: STDOUT_OBJECT },
    { given: 'no entry', line: 'null' },
    { given: 'no JSON', line: '[broken' },
  ])(
    'Given a session whose transcript has a line with $given, When its record is kept, Then nothing is, and the look goes on',
    ({ line }) => {
      // Arrange
      const sut = keepRecord;
      writeFileSync(record, 'one\n');
      const { joins: _, ...opening } = joined();
      const transcript = writeTranscript(stateDir);
      writeFileSync(transcript, `${line}\n`);
      recordEvent(
        scene.home,
        JSON.stringify({
          session_id: opening.fullId,
          transcript_path: transcript,
        }),
      );

      // Act
      const result = () => sut(scene.home, opening);

      // Assert
      expect(result).not.toThrow();
      expect(readKeptRecord(stateDir)).toBeUndefined();
    },
  );

  it('Given a checkout whose git config is broken, When the record of its run is kept, Then nothing is, and the look goes on', () => {
    // Arrange
    const sut = keepRecord;
    writeFileSync(record, 'one\n');
    appendFileSync(join(scene.path, '.git', 'config'), '[broken\n');

    // Act
    const result = () => sut(scene.home, joined());

    // Assert
    expect(result).not.toThrow();
    expect(readKeptRecord(stateDir)).toBeUndefined();
  });

  it('Given a run that craftory looked at once, When craft goes on and removes its record at the end, Then the state directory holds the whole record', async () => {
    // Arrange
    const sut = start;
    scene.close();
    scene = openScene(
      'working',
      'MERGED',
      '- [ ] **T-001** Item\n  - deps: none\n',
    );
    const started = sut(scene.run);
    await nextPolls(0);
    const launch =
      calls(scene.root).find(({ args }) => args.at(-1)?.startsWith('/craft:'))
        ?.args ?? [];
    const file = join(scene.path, '.git', 'craft-runs', `${RUN_ID}.md`);
    mkdirSync(join(scene.path, '.git', 'craft-runs'));
    writeFileSync(file, recordedText(COMPACT_ONCE, 1, BEFORE_BOUNDARIES));
    recordEvent(
      scene.home,
      JSON.stringify({
        session_id: sessionIdOf(1),
        transcript_path: writeTranscript(stateDirIn(launch)),
      }),
    );

    // Act
    await nextPolls(LOOK_POLLS);
    appendFileSync(file, recordedText(COMPACT_ONCE, BEFORE_BOUNDARIES + 1));
    rmSync(file);
    writeStatus(launch, `FINISHED ${PULL_REQUEST}\n`);

    // Assert
    expect(await toEnd(started)).toBe('ended');
    expect(readKeptRecord(stateDirIn(launch))).toBe(recordedText(COMPACT_ONCE));
  });
});
