import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { itemBudget } from '../src/budget.ts';
import { appendEvent, type Transition } from '../src/journal.ts';
import type { Project } from '../src/registry.ts';
import { recordSpend } from './spend.ts';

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
});
