import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ItemCuts, RunCuts } from '../src/cuts.ts';
import { cutsView } from '../src/cuts-view.ts';
import { journalPath } from '../src/home.ts';
import { appendEvent } from '../src/journal.ts';
import { outcomesIn } from '../src/run-record.ts';
import { COMPACT_ONCE, NEVER_COMPACT, recordedText } from './recorded.ts';

const TOY = '/work/toy';
const MINUTE_MS = 60_000;
const COMPACTED_ONCE = outcomesIn(recordedText(COMPACT_ONCE));
const NOT_COMPACTED = outcomesIn(recordedText(NEVER_COMPACT));
const CONTINUE: RunCuts = { mode: 'continue', windows: [null] };
const cutsOf = (item: string, more: Partial<ItemCuts> = {}): ItemCuts => ({
  item,
  size: 'S',
  runs: [CONTINUE],
  sessions: 1,
  tokens: 100,
  subAgents: 30,
  workMs: 6 * MINUTE_MS,
  waitMs: 0,
  ...more,
});

describe('cutsView', () => {
  let home: string;

  const record = (path: string, ...items: readonly ItemCuts[]): void => {
    for (const cuts of items)
      appendEvent(journalPath(home), { kind: 'cuts', path, ...cuts });
  };
  const groupsIn = (lines: readonly string[]): readonly string[] =>
    lines
      .filter((line) => /^ {2}\S/.test(line))
      .map((line) => line.trim().replace(/: .*/, ''));

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('Given items of two sizes in several modes, When the cuts are viewed, Then each size stands apart, with a group for each mode and window', () => {
    // Arrange
    const sut = cutsView;
    const compact = { mode: 'compact' } as const;
    record(
      TOY,
      cutsOf('T-011', {
        size: 'M',
        runs: [{ mode: 'split', windows: [null, null, null] }],
        sessions: 3,
        tokens: undefined,
        subAgents: undefined,
        workMs: 56 * MINUTE_MS,
        waitMs: 49 * MINUTE_MS,
      }),
      cutsOf('T-012', { size: undefined }),
      cutsOf('T-005', { tokens: 8_246_744, subAgents: 1_500_000 }),
      cutsOf('T-008', {
        runs: [{ ...compact, windows: [null], boundaries: COMPACTED_ONCE }],
        tokens: 6_927_507,
        subAgents: 900_000,
        workMs: 56 * MINUTE_MS,
        waitMs: 49 * MINUTE_MS,
      }),
      cutsOf('T-010', {
        runs: [{ ...compact, windows: [140_000], boundaries: NOT_COMPACTED }],
        tokens: 5_457_312,
        subAgents: 700_000,
        workMs: 7 * MINUTE_MS,
      }),
      cutsOf('T-013', { size: undefined }),
    );
    // A line that names an item, but holds no cuts.
    appendEvent(journalPath(home), { kind: 'done', path: TOY, item: 'T-005' });

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toEqual([
      'size S',
      '  continue: median 8246744 tokens, items with known tokens: 1',
      '    T-005: 8246744 tokens, main thread 6746744, sub-agents 1500000',
      '      sessions: 1, work time: 6 min, waiting for the owner in it: less than 1 min',
      '  compact: median 6927507 tokens, items with known tokens: 1',
      '    T-008: 6927507 tokens, main thread 6027507, sub-agents 900000',
      '      sessions: 1, work time: 56 min, waiting for the owner in it: 49 min',
      '      before implementation: compacted 129256->31175',
      '      before documentation: not compacted: context 100089 below 120000',
      '  compact, window 140000: median 5457312 tokens, items with known tokens: 1',
      '    T-010: 5457312 tokens, main thread 4757312, sub-agents 700000',
      '      sessions: 1, work time: 7 min, waiting for the owner in it: less than 1 min',
      '      not compacted: no boundary compacted this run',
      '      before implementation: not compacted: context 86665 below 120000',
      '      before documentation: not compacted: context 96553 below 120000',
      'size M',
      '  split: no median, items with known tokens: 0',
      '    T-011: tokens not known, a session has no transcript',
      '      sessions: 3, work time: 56 min, waiting for the owner in it: 49 min',
      '      boundaries: not recorded',
      'not compared, their size in the backlog is not S, M or L: T-012, T-013',
    ]);
  });

  it('Given no finished item but one of another project, When the cuts are viewed, Then the text says that there is none', () => {
    // Arrange
    const sut = cutsView;
    record('/work/other', cutsOf('T-001'));

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toEqual(['no finished item to compare']);
  });

  it('Given items of one group, one with tokens not known, When the cuts are viewed, Then the median is that of the others', () => {
    // Arrange
    const sut = cutsView;
    record(
      TOY,
      cutsOf('T-001', { tokens: 100 }),
      cutsOf('T-002', { tokens: undefined, subAgents: undefined }),
      cutsOf('T-003', { tokens: 900 }),
      cutsOf('T-004', { tokens: 200 }),
    );

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContain(
      '  continue: median 200 tokens, items with known tokens: 3',
    );
  });

  it('Given an item recorded twice, with another size since, When the cuts are viewed, Then only its last line counts, in the median of its new size alone', () => {
    // Arrange
    const sut = cutsView;
    record(
      TOY,
      cutsOf('T-001', { tokens: 100 }),
      cutsOf('T-002', { size: 'M' }),
      cutsOf('T-001', { size: 'L', tokens: 700 }),
    );

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toEqual([
      'size M',
      '  continue: median 100 tokens, items with known tokens: 1',
      '    T-002: 100 tokens, main thread 70, sub-agents 30',
      '      sessions: 1, work time: 6 min, waiting for the owner in it: less than 1 min',
      'size L',
      '  continue: median 700 tokens, items with known tokens: 1',
      '    T-001: 700 tokens, main thread 670, sub-agents 30',
      '      sessions: 1, work time: 6 min, waiting for the owner in it: less than 1 min',
    ]);
  });

  it.each([
    {
      given: 'a run launched with no mode',
      runs: [{ windows: [null] }],
      expected: 'no mode',
    },
    {
      given: 'two runs in two modes',
      runs: [
        { mode: 'split' as const, windows: [null] },
        { mode: 'compact' as const, windows: [null] },
      ],
      expected: 'compact and split',
    },
    {
      given: 'a window that was removed before a join',
      runs: [{ mode: 'split' as const, windows: [200_000, null, 200_000] }],
      expected: 'split, window 200000 and none',
    },
  ])(
    'Given an item with $given, When the cuts are viewed, Then its group is $expected, apart from the others',
    ({ runs, expected }) => {
      // Arrange
      const sut = cutsView;
      record(TOY, cutsOf('T-001', { runs }), cutsOf('T-002'));

      // Act
      const result = sut(home, TOY);

      // Assert
      expect(groupsIn(result)).toEqual([expected, 'continue']);
    },
  );

  it('Given two items whose runs had the same two modes in another order, When the cuts are viewed, Then they are in one group', () => {
    // Arrange
    const sut = cutsView;
    const split: RunCuts = { mode: 'split', windows: [null] };
    record(
      TOY,
      cutsOf('T-001', { runs: [split, CONTINUE] }),
      cutsOf('T-002', { runs: [CONTINUE, split] }),
    );

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(groupsIn(result)).toEqual(['continue and split']);
  });

  it.each([
    { given: 'continue with no record', run: CONTINUE, expected: [] },
    {
      given: 'compact with no record',
      run: { mode: 'compact' as const, windows: [null] },
      expected: ['      boundaries: not recorded'],
    },
    {
      given: 'no mode and no record',
      run: { windows: [null] },
      expected: ['      boundaries: not recorded'],
    },
    {
      given: 'compact with a record that holds no boundary',
      run: { mode: 'compact' as const, windows: [null], boundaries: [] },
      expected: ['      not compacted: no boundary compacted this run'],
    },
    {
      given: 'split with a record that holds a joined boundary',
      run: {
        mode: 'split' as const,
        windows: [null],
        boundaries: [{ phase: 'design', outcome: 'joined' }],
      },
      expected: ['      before design: joined'],
    },
    {
      given: 'an outcome that holds a control character',
      run: {
        mode: 'split' as const,
        windows: [null],
        boundaries: [{ phase: 'design', outcome: 'joined\u001b[2J' }],
      },
      expected: ['      before design: joined [2J'],
    },
  ])(
    'Given a run in $given, When the cuts are viewed, Then what is said of its boundaries is $expected',
    ({ run, expected }) => {
      // Arrange
      const sut = cutsView;
      record(TOY, cutsOf('T-001', { runs: [run] }));

      // Act
      const result = sut(home, TOY);

      // Assert
      expect(result.slice(4)).toEqual(expected);
    },
  );

  it.each(['tokens', 'subAgents'])(
    'Given a line that holds no %s, When the cuts are viewed, Then its tokens are said to be not known',
    (figure) => {
      // Arrange
      const sut = cutsView;
      record(TOY, cutsOf('T-001', { [figure]: undefined }));

      // Act
      const result = sut(home, TOY);

      // Assert
      expect(result).toContain(
        '    T-001: tokens not known, a session has no transcript',
      );
    },
  );
});
