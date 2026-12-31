import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { JournalEvent, Transition } from '../src/journal.ts';
import { workTimeOf } from '../src/work-time.ts';
import { seeded } from './seeded.ts';

const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');
const journalOf = (probe: string): readonly JournalEvent[] =>
  readFileSync(join(PROBES, probe, 'journal.jsonl'), 'utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));
const RECORDED = journalOf('F-041');
// The run of one item elects the next one there, in its own state directory.
const ELECTED = journalOf('F-021');
const MINUTE_MS = 60_000;
const SEED = 20_261_231;
const RUNS = 2000;

const path = '/work/toy';
const timeAt = (minute: number): string =>
  new Date(minute * MINUTE_MS).toISOString();
const at = (minute: number, line: Transition): JournalEvent => ({
  ...line,
  at: timeAt(minute),
});
// Each item has one run, named after it.
const launch = (item: string): Transition => ({
  kind: 'launch',
  path,
  item,
  name: item,
  prompt: item,
  flags: [],
  approvals: {},
  stateDir: `/runs/${item}`,
});
const retry = (item: string): Transition => ({
  kind: 'retry',
  path,
  stateDir: `/runs/${item}`,
  origin: 'cli',
});
const ask = (since: number, fullId = 'session-1'): Transition => ({
  kind: 'ask',
  path,
  fullId,
  ask: 'question',
  since: timeAt(since),
});
const askEnded = (since: number, fullId = 'session-1'): Transition => ({
  kind: 'ask-ended',
  path,
  fullId,
  since: timeAt(since),
});
const STATUS: Transition = {
  kind: 'status',
  path,
  status: { kind: 'finished', url: 'https://example.test/1' },
};
const BLOCKED: Transition = { kind: 'blocked', path, item: 'A', reason: 'red' };
const SETTLED: Transition = { kind: 'settled', path, stateDir: '/runs/A' };
const ENDS: readonly Transition[] = [
  STATUS,
  BLOCKED,
  { kind: 'capped', path, item: 'A', tokens: 1, reason: 'cap' },
  { kind: 'halted', path, item: 'A', reason: 'unknown' },
  SETTLED,
  launch('B'),
  {
    kind: 'cleanup',
    path,
    item: 'A',
    name: 'cleanup',
    prompt: 'clean',
    stateDir: '/runs/C',
    cleans: '/runs/A',
  },
  retry('B'),
];

describe('workTimeOf', () => {
  it('Given the recorded journal of a run cut during a question and retried, When its work time is read, Then it is that of its two attempts, with the wait in it', () => {
    // Arrange
    const sut = workTimeOf;

    // Act
    const result = sut(RECORDED, 'T-008');

    // Assert
    expect(result).toEqual({ workMs: 3_385_028, waitMs: 2_981_889 });
  });

  it('Given the recorded journal of an item that the run before it elected, When its work time is read, Then the attempts of that run do not count', () => {
    // Arrange
    const sut = workTimeOf;
    const ownLines = ELECTED.filter((line) => line.kind !== 'election');

    // Act
    const result = sut(ELECTED, 'T-006');

    // Assert
    expect(result.workMs).toBeGreaterThan(0);
    expect(result).toEqual(sut(ownLines, 'T-006'));
  });

  it.each(ENDS)(
    'Given an attempt followed by a line of kind $kind, When the work time is read, Then the attempt ends there',
    (end) => {
      // Arrange
      const sut = workTimeOf;
      const lines = [
        at(1, launch('A')),
        at(2, { kind: 'stop', path, shortId: 'a', cause: 'status' }),
        at(4, end),
        at(9, SETTLED),
      ];

      // Act
      const result = sut(lines, 'A');

      // Assert
      expect(result).toEqual({ workMs: 3 * MINUTE_MS, waitMs: 0 });
    },
  );

  it.each([
    {
      given: 'a yield then its join',
      lines: [
        at(0, launch('A')),
        at(10, STATUS),
        at(20, launch('A')),
        at(25, STATUS),
      ],
      work: 15,
    },
    {
      given: 'a launch that never started',
      lines: [
        at(0, launch('A')),
        at(3, SETTLED),
        at(5, launch('A')),
        at(9, STATUS),
      ],
      work: 7,
    },
    {
      given: 'an attempt with no end',
      lines: [at(0, launch('A'))],
      work: 0,
    },
    {
      given: 'another item built and retried between two attempts',
      lines: [
        at(0, launch('A')),
        at(5, BLOCKED),
        at(10, launch('B')),
        at(12, STATUS),
        at(20, retry('B')),
        at(30, STATUS),
        at(40, retry('A')),
        at(45, STATUS),
      ],
      work: 10,
    },
  ])(
    'Given $given, When the work time is read, Then only the attempts of the item count',
    ({ lines, work }) => {
      // Arrange
      const sut = workTimeOf;

      // Act
      const result = sut(lines, 'A');

      // Assert
      expect(result).toEqual({ workMs: work * MINUTE_MS, waitMs: 0 });
    },
  );

  it.each([
    {
      given: 'an ask still open at a cut, and ended after the retry',
      lines: [
        at(0, launch('A')),
        at(3, ask(2)),
        at(10, BLOCKED),
        at(600, retry('A')),
        at(601, askEnded(2)),
        at(610, STATUS),
      ],
      wait: 8,
    },
    {
      given: 'two asks that overlap',
      lines: [
        at(0, launch('A')),
        at(3, ask(2)),
        at(5, ask(4)),
        at(6, askEnded(2)),
        at(8, askEnded(4)),
        at(10, STATUS),
      ],
      wait: 6,
    },
    {
      given: 'an ask inside another one',
      lines: [
        at(0, launch('A')),
        at(3, ask(2)),
        at(5, ask(4)),
        at(6, askEnded(4)),
        at(9, askEnded(2)),
        at(10, STATUS),
      ],
      wait: 7,
    },
    {
      given: 'two asks apart, the later one written first',
      lines: [
        at(0, launch('A')),
        at(6, ask(6)),
        at(6, ask(2)),
        at(4, askEnded(2)),
        at(7, askEnded(6)),
        at(10, STATUS),
      ],
      wait: 3,
    },
    {
      given: 'an ask raised with the launch',
      lines: [
        at(1, launch('A')),
        at(2, ask(1)),
        at(3, askEnded(1)),
        at(10, STATUS),
      ],
      wait: 2,
    },
    {
      given: 'an ask whose end is of another session',
      lines: [
        at(0, launch('A')),
        at(3, ask(2)),
        at(4, askEnded(2, 'session-2')),
        at(10, STATUS),
      ],
      wait: 8,
    },
    {
      given: 'the end of an ask that no line raised',
      lines: [at(0, launch('A')), at(4, askEnded(2)), at(10, STATUS)],
      wait: 0,
    },
    {
      given: 'asks before and after the attempt',
      lines: [
        at(0, launch('B')),
        at(1, ask(1)),
        at(2, STATUS),
        at(3, launch('A')),
        at(5, STATUS),
        at(6, launch('B')),
        at(7, ask(7)),
        at(8, STATUS),
      ],
      wait: 0,
    },
  ])(
    'Given $given, When the wait is read, Then it is the time of the attempt with an ask pending',
    ({ lines, wait }) => {
      // Arrange
      const sut = workTimeOf;

      // Act
      const result = sut(lines, 'A');

      // Assert
      expect(result.waitMs).toBe(wait * MINUTE_MS);
    },
  );

  it('Given any journal in the order of time, When the work time is read, Then the wait is never over it nor under zero', () => {
    // Arrange
    const sut = workTimeOf;
    const below = seeded(SEED);
    const lineAt = (minute: number): JournalEvent => {
      const since = Math.max(0, minute - below(6));
      const lines = [
        launch('A'),
        launch('B'),
        retry('A'),
        STATUS,
        ask(since),
        ask(since, 'session-2'),
        askEnded(since),
        askEnded(since, 'session-2'),
      ];
      return at(minute, lines[below(lines.length)] ?? STATUS);
    };
    const journals = Array.from({ length: RUNS }, () =>
      Array.from({ length: 2 + below(20) }, (_, minute) => lineAt(minute)),
    );

    // Act
    const result = journals.map((lines) => sut(lines, 'A'));

    // Assert
    expect(result.some(({ waitMs }) => waitMs > 0)).toBe(true);
    expect(
      result.filter(({ workMs, waitMs }) => waitMs < 0 || waitMs > workMs),
    ).toEqual([]);
  });
});
