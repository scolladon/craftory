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
import { isAtBoundary } from '../src/boundary.ts';
import { recordEvent } from '../src/recorder.ts';
import { commitFile, git } from './git.ts';
import { writeTranscript } from './session.ts';

const FULL_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
const RECORDED_ID = 'capitalize-text';
// The run key that the recorded transcript holds.
const RUN_ID = 'reverse-text';
const STEPS = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB12',
  'steps.jsonl',
);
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
const NO_ACCESS = 0o000;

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

describe('isAtBoundary', () => {
  let root: string;
  let home: string;
  let path: string;

  const run = () => ({ path, fullId: FULL_ID, at: '2026-12-22T21:41:57.487Z' });

  const recordTranscript = (transcript: string): void =>
    recordEvent(
      home,
      JSON.stringify({ session_id: FULL_ID, transcript_path: transcript }),
    );

  const writeRecord = (lines: readonly string[]): void => {
    const records = join(root, 'toy', '.git', 'craft-runs');
    mkdirSync(records);
    writeFileSync(join(records, `${RUN_ID}.md`), `${lines.join('\n')}\n`);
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
      expected: true,
    },
    {
      given: 'the same boundary, crossed',
      lines: upTo(' BOUNDARY-CROSSED(documentation): '),
      expected: false,
    },
    {
      given: 'a later step of the run',
      lines: RECORD,
      expected: false,
    },
  ])(
    'Given a recorded run record that ends with $given, When its boundary is read, Then it is pending: $expected',
    ({ lines, expected }) => {
      // Arrange
      const sut = isAtBoundary;
      recordTranscript(writeTranscript(root));
      writeRecord(lines);

      // Act
      const result = sut(home, run());

      // Assert
      expect(result).toBe(expected);
    },
  );

  it.each([
    { line: 'BOUNDARY(design): split', expected: true },
    { line: 'BOUNDARY(design): compact, says a note', expected: false },
    { line: 'note: BOUNDARY(design): compact', expected: false },
  ])(
    'Given a run record built to end with "$line", When its boundary is read, Then it is pending: $expected',
    ({ line, expected }) => {
      // Arrange
      const sut = isAtBoundary;
      recordTranscript(writeTranscript(root));
      writeRecord([...AT_BOUNDARY, `${RUN_ID} design ${line}`]);

      // Act
      const result = sut(home, run());

      // Assert
      expect(result).toBe(expected);
    },
  );

  it('Given a project that is a linked worktree, When its boundary is read, Then the record of the shared git directory is read', () => {
    // Arrange
    const sut = isAtBoundary;
    recordTranscript(writeTranscript(root));
    writeRecord(AT_BOUNDARY);
    commitFile(path, 'README.md', 'toy\n');
    git(path, 'worktree', 'add', '../linked', '-b', 'linked');

    // Act
    const result = sut(home, { ...run(), path: join(root, 'linked') });

    // Assert
    expect(result).toBe(true);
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
      const sut = isAtBoundary;
      recordTranscript(writeTranscript(root));
      const pending = join(root, 'pending.md');
      writeFileSync(pending, `${AT_BOUNDARY.join('\n')}\n`);
      const records = join(path, '.git', 'craft-runs');
      mkdirSync(records);
      make(join(records, `${RUN_ID}.md`), pending);

      // Act
      const result = sut(home, run());

      // Assert
      expect(result).toBe(false);
    },
  );

  it('Given a run with no record any more, When its boundary is read, Then none is pending', () => {
    // Arrange
    const sut = isAtBoundary;
    recordTranscript(writeTranscript(root));

    // Act
    const result = sut(home, run());

    // Assert
    expect(result).toBe(false);
  });

  it('Given a session that opened no run, When its boundary is read, Then none is pending and git is not asked', () => {
    // Arrange
    const sut = isAtBoundary;
    const transcript = join(root, 'transcript.jsonl');
    writeFileSync(transcript, '{}\n');
    recordTranscript(transcript);

    // Act
    const result = sut(home, { ...run(), path: root });

    // Assert
    expect(result).toBe(false);
  });
});
