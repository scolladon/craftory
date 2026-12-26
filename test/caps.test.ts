import { describe, expect, it } from 'vitest';
import {
  type Caps,
  capEntriesOf,
  capsFrom,
  capsOf,
  isCapEntry,
  tokensFrom,
  widenedCaps,
} from '../src/caps.ts';
import type { Project } from '../src/registry.ts';

const PROJECT: Project = {
  name: 'toy',
  path: '/work/toy',
  backlog: 'BACKLOG.md',
  engine: 'craft',
  channel: 'remote-control',
  policy: {},
};
const SET_THEM =
  'craftory policy item-cap=<tokens> system-cap=<tokens> sets them';

describe('isCapEntry', () => {
  it.each([
    { entry: 'item-cap=1', expected: true },
    { entry: 'system-cap=20M', expected: true },
    { entry: 'push=always', expected: false },
    { entry: 'item-cap', expected: false },
    { entry: 'an-item-cap=1', expected: false },
    { entry: 'a-system-cap=1', expected: false },
  ])(
    'Given the entry $entry, When it is asked if it sets a cap, Then the answer is $expected',
    ({ entry, expected }) => {
      // Arrange
      const sut = isCapEntry;

      // Act
      const result = sut(entry);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('tokensFrom', () => {
  it.each([
    { text: '1', expected: 1 },
    { text: '999999999999999', expected: 999_999_999_999_999 },
  ])(
    'Given the text $text, When it is read, Then it is that number of tokens',
    ({ text, expected }) => {
      // Arrange
      const sut = tokensFrom;

      // Act
      const result = sut(text);

      // Assert
      expect(result).toBe(expected);
    },
  );

  it.each(['', '0', '-1', '20M', '1.5', '1e6', ' 1', '01', '1000000000000000'])(
    'Given the text "%s", When it is read, Then it throws and names it',
    (text) => {
      // Arrange
      const sut = tokensFrom;

      // Act / Assert
      expect(() => sut(text)).toThrow(
        new Error(`not a number of tokens: ${text}`),
      );
    },
  );
});

describe('capsFrom', () => {
  it.each([
    { entries: [], expected: {} },
    { entries: ['system-cap=5'], expected: { system: 5 } },
    {
      entries: ['item-cap=1', 'system-cap=5', 'item-cap=2'],
      expected: { item: 2, system: 5 },
    },
  ])(
    'Given the entries $entries, When they are read, Then the last one of each cap holds',
    ({ entries, expected }) => {
      // Arrange
      const sut = capsFrom;

      // Act
      const result = sut(entries);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('capEntriesOf', () => {
  it.each<{ caps: Partial<Caps> | undefined; expected: readonly string[] }>([
    { caps: undefined, expected: [] },
    { caps: {}, expected: [] },
    { caps: { system: 5 }, expected: ['system-cap=5'] },
    { caps: { system: 5, item: 2 }, expected: ['item-cap=2', 'system-cap=5'] },
  ])(
    'Given the caps $caps, When their entries are asked, Then each one set is there, the item first',
    ({ caps, expected }) => {
      // Arrange
      const sut = capEntriesOf;

      // Act
      const result = sut(caps);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('widenedCaps', () => {
  const HELD = { item: 10, system: 5 };

  it.each<{
    given: string;
    before: Partial<Caps> | undefined;
    after: Partial<Caps> | undefined;
    expected: readonly string[];
  }>([
    { given: 'equal', before: HELD, after: HELD, expected: [] },
    {
      given: 'lower',
      before: HELD,
      after: { item: 9, system: 4 },
      expected: [],
    },
    { given: 'no longer set', before: HELD, after: {}, expected: [] },
    { given: 'gone', before: HELD, after: undefined, expected: [] },
    {
      given: 'set on a record of before',
      before: undefined,
      after: HELD,
      expected: ['item-cap=10', 'system-cap=5'],
    },
    {
      given: 'higher for the item',
      before: HELD,
      after: { item: 11, system: 5 },
      expected: ['item-cap=11'],
    },
    {
      given: 'higher for a system session',
      before: HELD,
      after: { item: 9, system: 6 },
      expected: ['system-cap=6'],
    },
    {
      given: 'set for the first time',
      before: {},
      after: HELD,
      expected: ['item-cap=10', 'system-cap=5'],
    },
  ])(
    'Given caps that are $given, When what widens is asked, Then it is $expected',
    ({ before, after, expected }) => {
      // Arrange
      const sut = widenedCaps;

      // Act
      const result = sut(before, after);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('capsOf', () => {
  it('Given a project with both caps, When they are asked, Then they are given', () => {
    // Arrange
    const sut = capsOf;
    const caps = { item: 10, system: 5 };

    // Act
    const result = sut({ ...PROJECT, caps });

    // Assert
    expect(result).toEqual(caps);
  });

  it.each<{ record: Pick<Project, 'caps'>; missing: string }>([
    { record: {}, missing: 'no item-cap and no system-cap' },
    { record: { caps: { item: 10 } }, missing: 'no system-cap' },
    { record: { caps: { system: 5 } }, missing: 'no item-cap' },
  ])(
    'Given a project with $missing, When its caps are asked, Then it throws and names the order that sets them',
    ({ record, missing }) => {
      // Arrange
      const sut = capsOf;

      // Act / Assert
      expect(() => sut({ ...PROJECT, ...record })).toThrow(
        new Error(`toy has ${missing}: ${SET_THEM}`),
      );
    },
  );
});
