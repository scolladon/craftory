import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  excessOf,
  itemBudget,
  refuseNoRaise,
  refuseSpent,
  spendLine,
} from '../src/budget.ts';
import { lastHandOff, type Run } from '../src/hand-off.ts';
import { appendEvent, type Transition } from '../src/journal.ts';
import type { Project } from '../src/registry.ts';
import { recordSpend, recordTranscript } from './spend.ts';

const TOY = '/work/toy';
const PROJECT: Project = {
  name: 'toy',
  path: TOY,
  backlog: 'BACKLOG.md',
  engine: 'craft',
  channel: 'remote-control',
  policy: {},
  caps: { item: 100, system: 5 },
};
const UNCAPPED: Project = {
  ...PROJECT,
  caps: { item: 'infinite', system: 'infinite' },
};

const session = (name: string): Transition => ({
  kind: 'session',
  path: TOY,
  name,
  shortId: name,
  fullId: name,
});
const launch = (item: string, name: string): readonly Transition[] => [
  {
    kind: 'launch',
    path: TOY,
    item,
    name,
    prompt: item,
    flags: [],
    approvals: {},
    stateDir: `/runs/${name}`,
  },
  session(name),
];
const cleanup = (item: string, name: string): readonly Transition[] => [
  {
    kind: 'cleanup',
    path: TOY,
    item,
    name,
    prompt: 'clean',
    stateDir: `/runs/${name}`,
    cleans: '/runs/first',
  },
  session(name),
];
const retry = (name: string, cap?: number): Transition => ({
  kind: 'retry',
  path: TOY,
  stateDir: `/runs/${name}`,
  origin: 'cli',
  ...(cap === undefined ? {} : { cap }),
});
const discard = (item: string, name: string, cap: number): Transition => ({
  kind: 'discard',
  path: TOY,
  item,
  stateDir: `/runs/${name}`,
  origin: 'cli',
  cap,
});
const capped = (item: string, tokens: number): Transition => ({
  kind: 'capped',
  path: TOY,
  item,
  tokens,
  reason: 'at its cap',
});

describe('the budget of an item', () => {
  let home: string;

  const openJournal = (lines: readonly Transition[]): void => {
    for (const line of lines) appendEvent(join(home, 'journal'), line);
  };

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('Given two launches of an item, its cleanup, another item and a session with no transcript, When its budget is read, Then the two launches alone are added', () => {
    // Arrange
    const sut = itemBudget;
    openJournal([
      ...launch('T-001', 'first'),
      ...cleanup('T-001', 'cleaner'),
      ...launch('T-002', 'other'),
      ...launch('T-001', 'second'),
      ...launch('T-001', 'unread'),
    ]);
    recordSpend(home, 'first', 1);
    recordSpend(home, 'cleaner', 10);
    recordSpend(home, 'other', 100);
    recordSpend(home, 'second', 1000);

    // Act
    const result = sut(home, PROJECT, 'T-001');

    // Assert
    expect(result).toEqual({ spent: 1001, cap: 100 });
  });

  it.each([
    { given: 'no raise', raises: [retry('first')], cap: 100 },
    { given: 'a raise by a retry', raises: [retry('first', 300)], cap: 300 },
    {
      given: 'a raise by a discard, then a retry with none',
      raises: [discard('T-001', 'first', 400), retry('first')],
      cap: 400,
    },
    {
      given: 'a raise under the cap of the project',
      raises: [retry('first', 50)],
      cap: 100,
    },
    {
      given: 'a raise of another item',
      raises: [retry('other', 500), discard('T-002', 'other', 500)],
      cap: 100,
    },
  ])(
    'Given $given, When the budget of the item is read, Then its cap is $cap',
    ({ raises, cap }) => {
      // Arrange
      const sut = itemBudget;
      openJournal([
        ...launch('T-001', 'first'),
        ...launch('T-002', 'other'),
        ...raises,
      ]);

      // Act
      const result = sut(home, PROJECT, 'T-001');

      // Assert
      expect(result).toEqual({ spent: 0, cap });
    },
  );

  it.each([
    { given: 'no raise', raises: [] },
    { given: 'a raise', raises: [retry('first', 300)] },
  ])(
    'Given a project with infinite caps and $given, When the budget of the item is read, Then its spend is there and its cap is infinite',
    ({ raises }) => {
      // Arrange
      const sut = itemBudget;
      openJournal([...launch('T-001', 'first'), ...raises]);
      recordSpend(home, 'first', 45_114_903);

      // Act
      const result = sut(home, UNCAPPED, 'T-001');

      // Assert
      expect(result).toEqual({
        spent: 45_114_903,
        cap: Number.POSITIVE_INFINITY,
      });
    },
  );

  it.each([{ tokens: 5 }, { tokens: 50_000_000 }])(
    'Given an item estimated at $tokens tokens, When its budget is read, Then its cap is the one of the project',
    ({ tokens }) => {
      // Arrange
      const sut = itemBudget;
      const item = 'T-001';
      openJournal([
        { kind: 'estimate', path: TOY, item, tokens, cap: 100 },
        ...launch(item, 'first'),
      ]);

      // Act
      const result = sut(home, PROJECT, item);

      // Assert
      expect(result.cap).toBe(100);
    },
  );

  it.each([
    { given: 'with no transcript', tokens: undefined, spent: 120 },
    { given: 'that spent more since', tokens: 150, spent: 150 },
  ])(
    'Given an item capped at 120 tokens $given, When its budget is read, Then its spend is $spent',
    ({ tokens, spent }) => {
      // Arrange
      const sut = itemBudget;
      openJournal([
        ...launch('T-001', 'first'),
        capped('T-001', 120),
        capped('T-002', 900),
      ]);
      if (tokens !== undefined) recordSpend(home, 'first', tokens);

      // Act
      const result = sut(home, PROJECT, 'T-001');

      // Assert
      expect(result).toEqual({ spent, cap: 100 });
    },
  );

  const lastRun = (): Run => {
    const last = lastHandOff(home, TOY);
    if (last?.session === undefined) throw new Error('no session');
    const { shortId, fullId } = last.session;
    return { ...last, shortId, fullId };
  };

  it('Given two cleanups under the cap of a system session, over it together, When the excess of the second one is read, Then there is none', () => {
    // Arrange
    const sut = excessOf;
    openJournal([
      ...launch('T-001', 'first'),
      ...cleanup('T-001', 'cleaner'),
      ...cleanup('T-001', 'second-cleaner'),
    ]);
    recordSpend(home, 'cleaner', 4);
    recordSpend(home, 'second-cleaner', 4);

    // Act
    const result = sut(home, PROJECT, lastRun());

    // Assert
    expect(result).toBeUndefined();
  });

  it.each([
    { given: 'an item', lines: launch('T-001', 'first') },
    {
      given: 'a cleanup',
      lines: [...launch('T-001', 'other'), ...cleanup('T-001', 'first')],
    },
  ])(
    'Given a project with infinite caps and $given that spent 45114903 tokens, When its excess is read, Then there is none',
    ({ lines }) => {
      // Arrange
      const sut = excessOf;
      openJournal(lines);
      recordSpend(home, 'first', 45_114_903);

      // Act
      const result = sut(home, UNCAPPED, lastRun());

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it('Given a project with infinite caps and a broken transcript, When the excess is read, Then its reason is given', () => {
    // Arrange
    const sut = excessOf;
    openJournal(launch('T-001', 'first'));
    const transcript = recordTranscript(home, 'first', 'broken\n');

    // Act
    const result = sut(home, UNCAPPED, lastRun());

    // Assert
    expect(result).toEqual({
      reason: `the spend of first cannot be read: a line of ${transcript} is not JSON`,
    });
  });

  it('Given a broken transcript whose path holds an escape character, When the excess is read, Then the reason holds none', () => {
    // Arrange
    const sut = excessOf;
    const name = 'first\u001b[2J';
    openJournal(launch('T-001', name));
    recordTranscript(home, name, 'broken\n');

    // Act
    const result = sut(home, PROJECT, lastRun());

    // Assert
    expect(result?.reason).toContain('is not JSON');
    expect(result?.reason).not.toContain('\u001b');
  });

  const NOT_WHOLE = ': a session has no transcript';

  it.each([
    {
      given: 'an item with two launches',
      lines: [...launch('T-001', 'first'), ...launch('T-001', 'second')],
      spent: ['first', 'second'],
      expected: '20 of 100 tokens',
    },
    {
      given: 'an item whose first launch has no transcript',
      lines: [...launch('T-001', 'first'), ...launch('T-001', 'second')],
      spent: ['second'],
      expected: `at least 10 of 100 tokens${NOT_WHOLE}`,
    },
    {
      given: 'a launch with no session line',
      lines: launch('T-001', 'first').slice(0, 1),
      spent: [],
      expected: `at least 0 of 100 tokens${NOT_WHOLE}`,
    },
    {
      given: 'a cleanup',
      lines: [...launch('T-001', 'first'), ...cleanup('T-001', 'cleaner')],
      spent: ['first', 'cleaner'],
      expected: '10 of 5 tokens',
    },
    {
      given: 'a cleanup with no transcript',
      lines: [...launch('T-001', 'first'), ...cleanup('T-001', 'cleaner')],
      spent: ['first'],
      expected: `at least 0 of 5 tokens${NOT_WHOLE}`,
    },
  ])(
    'Given $given, When its spend is told, Then the line is "$expected"',
    ({ lines, spent, expected }) => {
      // Arrange
      const sut = spendLine;
      openJournal(lines);
      for (const name of spent) recordSpend(home, name, 10);
      const run = lastHandOff(home, TOY);
      if (run === undefined) throw new Error('no run');

      // Act
      const result = sut(home, PROJECT, run);

      // Assert
      expect(result).toBe(expected);
    },
  );

  it.each([
    {
      given: 'an item',
      lines: launch('T-001', 'first'),
      expected: '10 tokens, no cap',
    },
    {
      given: 'a launch with no session line',
      lines: launch('T-001', 'other').slice(0, 1),
      expected: `at least 0 tokens, no cap${NOT_WHOLE}`,
    },
    {
      given: 'a cleanup',
      lines: [...launch('T-001', 'other'), ...cleanup('T-001', 'first')],
      expected: '10 tokens, no cap',
    },
  ])(
    'Given a project with infinite caps and $given, When its spend is told, Then the line is "$expected"',
    ({ lines, expected }) => {
      // Arrange
      const sut = spendLine;
      openJournal(lines);
      recordSpend(home, 'first', 10);
      const run = lastHandOff(home, TOY);
      if (run === undefined) throw new Error('no run');

      // Act
      const result = sut(home, UNCAPPED, run);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('refuseSpent', () => {
  it('Given a spend under the cap, When the item is asked for, Then it is not refused', () => {
    // Arrange
    const sut = refuseSpent;

    // Act / Assert
    expect(() => sut({ spent: 99, cap: 100 }, 'T-001')).not.toThrow();
  });

  it('Given a spend at the cap, When the item is asked for, Then it is refused and the order that raises the cap is named', () => {
    // Arrange
    const sut = refuseSpent;

    // Act / Assert
    expect(() => sut({ spent: 100, cap: 100 }, 'T-001')).toThrow(
      new Error(
        'T-001 spent 100 of 100 tokens: craftory retry --cap <tokens> T-001 raises its cap',
      ),
    );
  });
});

describe('refuseNoRaise', () => {
  it.each([
    { spent: 120, held: 100, cap: 120 },
    { spent: 20, held: 100, cap: 100 },
  ])(
    'Given $spent of $held tokens spent, When a cap of $cap is asked for, Then it is refused',
    ({ spent, held, cap }) => {
      // Arrange
      const sut = refuseNoRaise;

      // Act / Assert
      expect(() => sut({ spent, cap: held }, 'T-001', cap)).toThrow(
        new Error(
          `${cap} is not a raise: T-001 spent ${spent} of ${held} tokens`,
        ),
      );
    },
  );

  it('Given an item with an infinite cap, When a cap is asked for, Then it is refused and the order without the option is named', () => {
    // Arrange
    const sut = refuseNoRaise;
    const budget = { spent: 20, cap: Number.POSITIVE_INFINITY };

    // Act / Assert
    expect(() => sut(budget, 'T-001', 500)).toThrow(
      new Error('T-001 has no cap to raise: give the order without --cap'),
    );
  });

  it('Given 120 of 100 tokens spent, When a cap of 121 is asked for, Then it is not refused', () => {
    // Arrange
    const sut = refuseNoRaise;

    // Act / Assert
    expect(() => sut({ spent: 120, cap: 100 }, 'T-001', 121)).not.toThrow();
  });
});
