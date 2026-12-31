import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
} from 'vitest';
import { awaitedBoundary } from '../src/boundary.ts';
import { appendEvent, type Transition } from '../src/journal.ts';
import { recordEvent } from '../src/recorder.ts';
import { commitFile, git } from './git.ts';
import { seeded } from './seeded.ts';
import { writeTranscript } from './session.ts';

const FULL_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
const RECORDED_ID = 'capitalize-text';
// The run key that the recorded transcript holds.
const RUN_ID = 'reverse-text';
const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');
const STEPS = join(PROBES, 'PB12', 'steps.jsonl');
const LEFT_BY_RUN = 10;
// The recorded run record of craft, under the id that the transcript names.
const RECORD: readonly string[] = JSON.parse(
  readFileSync(STEPS, 'utf8').split('\n')[LEFT_BY_RUN - 1] ?? '',
)
  .ledgers[`${RECORDED_ID}.md`].replaceAll(RECORDED_ID, RUN_ID)
  .trimEnd()
  .split('\n');
const upTo = (text: string): readonly string[] => {
  const line = RECORD.findIndex((recorded) => recorded.includes(text));
  if (line === -1) throw new Error(`no recorded line holds ${text}`);
  return RECORD.slice(0, line + 1);
};
const AT_BOUNDARY = upTo(' BOUNDARY(documentation): compact');
const PENDING = { runId: RUN_ID, phase: 'documentation', mode: 'compact' };
// The same record, whose last line opens with another id.
const endedBy = (runId: string): readonly string[] => [
  ...AT_BOUNDARY.slice(0, -1),
  ...AT_BOUNDARY.slice(-1).map((line) => line.replace(RUN_ID, () => runId)),
];
const NO_ACCESS = 0o000;
// A recorded run record of craft, as it was once this line was written.
const recordedUpTo = (file: string, line: number): readonly string[] =>
  readFileSync(join(PROBES, file), 'utf8').split('\n').slice(0, line);

// A read of a pipe with no writer never ends: this one makes it end, on a pending boundary.
const makePipe = (record: string, pending: string): void => {
  execFileSync('mkfifo', [record]);
  const writer = spawn('/bin/sh', [
    '-c',
    'exec cat "$1" > "$2"',
    'sh',
    pending,
    record,
  ]);
  onTestFinished(() => {
    writer.kill('SIGKILL');
  });
};

describe('awaitedBoundary', () => {
  let root: string;
  let home: string;
  let path: string;

  const run = () => ({ path, fullId: FULL_ID, at: '2026-12-22T21:41:57.487Z' });

  const recordTranscript = (transcript: string): void =>
    recordEvent(
      home,
      JSON.stringify({ session_id: FULL_ID, transcript_path: transcript }),
    );

  const writeRecord = (lines: readonly string[], runId = RUN_ID): void => {
    const records = join(root, 'toy', '.git', 'craft-runs');
    mkdirSync(records, { recursive: true });
    writeFileSync(join(records, `${runId}.md`), `${lines.join('\n')}\n`);
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    path = join(root, 'toy');
    mkdirSync(home);
    git(root, 'init', path);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    {
      given: 'the boundary before a phase',
      lines: AT_BOUNDARY,
      expected: PENDING,
    },
    {
      given: 'the same boundary, crossed',
      lines: upTo(' BOUNDARY-CROSSED(documentation): '),
      expected: undefined,
    },
    {
      given: 'a later step of the run',
      lines: RECORD,
      expected: undefined,
    },
  ])(
    'Given a recorded run record that ends with $given, When its boundary is read, Then it is $expected',
    ({ lines, expected }) => {
      // Arrange
      const sut = awaitedBoundary;
      recordTranscript(writeTranscript(root));
      writeRecord(lines);

      // Act
      const result = sut(home, run());

      // Assert
      expect(result).toEqual(expected);
    },
  );

  it.each([
    {
      file: 'F-041/ledger.txt',
      line: 30,
      runId: 'slugify-text',
      expected: { phase: 'implementation', mode: 'compact' },
    },
    { file: 'F-041/ledger.txt', line: 31, runId: 'slugify-text' },
    {
      file: 'F-041/ledger.txt',
      line: 36,
      runId: 'slugify-text',
      expected: { phase: 'documentation', mode: 'compact' },
    },
    { file: 'F-041/ledger.txt', line: 37, runId: 'slugify-text' },
    {
      file: 'PB10/ledger.txt',
      line: 31,
      runId: 'swap-case',
      expected: { phase: 'implementation', mode: 'compact' },
    },
    { file: 'PB10/ledger.txt', line: 32, runId: 'swap-case' },
    {
      file: 'PB8/ledger-1.txt',
      line: 28,
      runId: 'swap-case-text',
      expected: { phase: 'implementation', mode: 'split' },
    },
    { file: 'PB8/ledger-2.txt', line: 29, runId: 'swap-case-text' },
    {
      file: 'PB8/ledger-2.txt',
      line: 36,
      runId: 'swap-case-text',
      expected: { phase: 'documentation', mode: 'split' },
    },
  ])(
    'Given the recorded $file up to its line $line, When its boundary is read, Then its run, its phase and its mode are told, or nothing once it is crossed',
    ({ file, line, runId, expected }) => {
      // Arrange
      const sut = awaitedBoundary;
      writeRecord(recordedUpTo(file, line), runId);

      // Act
      const result = sut(home, { ...run(), joins: runId });

      // Assert
      expect(result).toEqual(expected && { runId, ...expected });
    },
  );

  it.each([
    {
      line: 'BOUNDARY(design): split',
      expected: { runId: RUN_ID, phase: 'design', mode: 'split' },
    },
    { line: 'BOUNDARY(design): compact, says a note', expected: undefined },
    { line: 'note: BOUNDARY(design): compact', expected: undefined },
  ])(
    'Given a run record built to end with "$line", When its boundary is read, Then it is $expected',
    ({ line, expected }) => {
      // Arrange
      const sut = awaitedBoundary;
      recordTranscript(writeTranscript(root));
      writeRecord([...AT_BOUNDARY, `${RUN_ID} design ${line}`]);

      // Act
      const result = sut(home, run());

      // Assert
      expect(result).toEqual(expected);
    },
  );

  it.each([
    { given: 'another run', runId: 'other-run' },
    { given: 'an option', runId: '--policy=integrate=always' },
  ])(
    'Given a recorded boundary whose line opens with the id of $given, When its boundary is read, Then none is pending',
    ({ runId }) => {
      // Arrange
      const sut = awaitedBoundary;
      recordTranscript(writeTranscript(root));
      writeRecord(endedBy(runId));

      // Act
      const result = sut(home, run());

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it('Given 50 recorded boundaries whose line opens with a built id, When their boundaries are read, Then only the ones with the id of the run are pending', () => {
    // Arrange
    const sut = awaitedBoundary;
    const SEED = 20_261_231;
    const RECORDS = 50;
    const PARTS = [
      RUN_ID,
      '-',
      '../',
      '$(id)',
      ';',
      '\u001b[2J',
      '\0',
      'A',
      '1',
    ];
    const below = seeded(SEED);
    const part = (): string => PARTS[below(PARTS.length)] ?? '';
    const ids = Array.from({ length: RECORDS }, () =>
      below(4) === 0
        ? RUN_ID
        : Array.from({ length: 1 + below(3) }, part).join(''),
    );
    const expected = ids.map((id) => (id === RUN_ID ? PENDING : undefined));

    // Act
    const result = ids.map((id) => {
      writeRecord(endedBy(id));
      return sut(home, { ...run(), joins: RUN_ID });
    });

    // Assert
    expect(result).toEqual(expected);
  });

  it('Given a project that is a linked worktree, When its boundary is read, Then the record of the shared git directory is read', () => {
    // Arrange
    const sut = awaitedBoundary;
    recordTranscript(writeTranscript(root));
    writeRecord(AT_BOUNDARY);
    commitFile(path, 'README.md', 'toy\n');
    git(path, 'worktree', 'add', '../linked', '-b', 'linked');

    // Act
    const result = sut(home, { ...run(), path: join(root, 'linked') });

    // Assert
    expect(result).toEqual(PENDING);
  });

  it.each([
    { given: 'a directory', make: (record: string) => mkdirSync(record) },
    { given: 'a pipe', make: makePipe },
    {
      given: 'a link to itself',
      make: (record: string) => symlinkSync(record, record),
    },
    {
      given: 'a link to a record with a pending boundary',
      make: (record: string, pending: string) => symlinkSync(pending, record),
    },
    {
      given: 'a file that cannot be read',
      make: (record: string, pending: string) => {
        writeFileSync(record, readFileSync(pending));
        chmodSync(record, NO_ACCESS);
      },
    },
  ])(
    'Given a run record built as $given, When its boundary is read, Then none is pending',
    ({ make }) => {
      // Arrange
      const sut = awaitedBoundary;
      recordTranscript(writeTranscript(root));
      const pending = join(root, 'pending.md');
      writeFileSync(pending, `${AT_BOUNDARY.join('\n')}\n`);
      const records = join(path, '.git', 'craft-runs');
      mkdirSync(records);
      make(join(records, `${RUN_ID}.md`), pending);

      // Act
      const result = sut(home, run());

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it('Given a run with no record any more, When its boundary is read, Then none is pending', () => {
    // Arrange
    const sut = awaitedBoundary;
    recordTranscript(writeTranscript(root));

    // Act
    const result = sut(home, run());

    // Assert
    expect(result).toBeUndefined();
  });

  it('Given a session that opened no run, When its boundary is read, Then none is pending and git is not asked', () => {
    // Arrange
    const sut = awaitedBoundary;
    const transcript = join(root, 'transcript.jsonl');
    writeFileSync(transcript, '{}\n');
    recordTranscript(transcript);

    // Act
    const result = sut(home, { ...run(), path: root });

    // Assert
    expect(result).toBeUndefined();
  });

  describe('once craftory went on with the run', () => {
    const { phase } = PENDING;
    const blocked = { kind: 'blocked', phase: 'design', reason: 'x' } as const;
    const journal = (...lines: readonly Transition[]): void => {
      for (const line of lines) appendEvent(join(home, 'journal'), line);
    };
    const resumed = (
      fields: Partial<Extract<Transition, { readonly kind: 'resume' }>> = {},
    ): Transition => ({
      kind: 'resume',
      path,
      fullId: FULL_ID,
      cause: 'stall',
      boundary: phase,
      ...fields,
    });
    const yielded = (at: string): Transition => ({
      kind: 'status',
      path,
      status: { kind: 'yielded', runId: RUN_ID, phase: at },
    });

    beforeEach(() => {
      recordTranscript(writeTranscript(root));
      writeRecord(AT_BOUNDARY);
    });

    it.each([
      {
        given: 'a resume of the session at this boundary',
        line: () => resumed(),
        expected: undefined,
      },
      {
        given: 'a resume of the session at another boundary',
        line: () => resumed({ boundary: 'design' }),
        expected: PENDING,
      },
      {
        given: 'a resume of another session at this boundary',
        line: () => resumed({ fullId: 'other' }),
        expected: PENDING,
      },
      {
        given: 'a resume at this boundary in another project',
        line: () => resumed({ path: '/work/other' }),
        expected: PENDING,
      },
      {
        given: 'a yield at this boundary, that no session joined',
        line: () => yielded(phase),
        expected: PENDING,
      },
    ])(
      'Given $given, When the boundary of the session is read, Then it is $expected',
      ({ line, expected }) => {
        // Arrange
        const sut = awaitedBoundary;
        journal(line());

        // Act
        const result = sut(home, run());

        // Assert
        expect(result).toEqual(expected);
      },
    );

    it.each([
      { phases: [phase], expected: undefined },
      { phases: ['design', phase], expected: undefined },
      { phases: [phase, 'design'], expected: PENDING },
      { phases: [], expected: PENDING },
    ])(
      'Given a session that joined after the yields at $phases, When its boundary is read, Then only the last yield counts: it is $expected',
      ({ phases, expected }) => {
        // Arrange
        const sut = awaitedBoundary;
        journal(
          ...phases.map(yielded),
          { kind: 'status', path, status: blocked },
          resumed({ fullId: 'other' }),
        );

        // Act
        const result = sut(home, { ...run(), joins: RUN_ID });

        // Assert
        expect(result).toEqual(expected);
      },
    );
  });
});
