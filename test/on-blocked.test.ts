import { describe, expect, it } from 'vitest';
import {
  isOnBlockedEntry,
  onBlockedEntryOf,
  onBlockedFrom,
  onBlockedOf,
  widenedOnBlocked,
} from '../src/on-blocked.ts';
import type { Project } from '../src/registry.ts';
import { seeded } from './seeded.ts';

type Setting = Pick<Project, 'onBlocked'>;

const ASK = { onBlocked: 'ask' } as const;
const NEXT = { onBlocked: 'next' } as const;
const SEED = 20_261_228;
const RUNS = 2000;
const PIECES = ['next', 'ask', 'NEXT', 'Ask', 'wait', ' ', '\n', '\0', '=', ''];
const OTHER_VALUES = [null, false, true, 0, 1, [], ['next'], { next: 'next' }];

// The record is read back from JSON as it is, so it can hold any value.
const recorded = (value: unknown): Setting =>
  JSON.parse(JSON.stringify({ onBlocked: value }));
const UNKNOWN = [null, false, '', 'ASK', 'ask ', 'wait', 'NEXT', ['next']];

describe('isOnBlockedEntry', () => {
  it.each([
    { entry: 'on-blocked=next', expected: true },
    { entry: 'on-blocked=wait', expected: true },
    { entry: 'on-blocked', expected: false },
    { entry: 'not-on-blocked=next', expected: false },
    { entry: 'push=always', expected: false },
  ])(
    'Given the entry $entry, When it is asked if it sets what follows a block, Then the answer is $expected',
    ({ entry, expected }) => {
      // Arrange
      const sut = isOnBlockedEntry;

      // Act
      const result = sut(entry);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('onBlockedFrom', () => {
  it.each([
    { entries: [], expected: {} },
    { entries: ['on-blocked=ask'], expected: ASK },
    { entries: ['on-blocked=next'], expected: NEXT },
    { entries: ['on-blocked=next', 'on-blocked=ask'], expected: ASK },
  ])(
    'Given the entries $entries, When they are read, Then the last one holds',
    ({ entries, expected }) => {
      // Arrange
      const sut = onBlockedFrom;

      // Act
      const result = sut(entries);

      // Assert
      expect(result).toStrictEqual(expected);
    },
  );

  it.each([
    { entries: ['on-blocked=wait'], refused: 'on-blocked=wait' },
    { entries: ['on-blocked='], refused: 'on-blocked=' },
    {
      entries: ['on-blocked=wait', 'on-blocked=next'],
      refused: 'on-blocked=wait',
    },
  ])(
    'Given the entries $entries, When they are read, Then it throws and names $refused',
    ({ entries, refused }) => {
      // Arrange
      const sut = onBlockedFrom;

      // Act / Assert
      expect(() => sut(entries)).toThrow(
        new Error(`not ask or next: ${refused}`),
      );
    },
  );
});

describe('onBlockedEntryOf', () => {
  it.each([
    { setting: {}, expected: 'on-blocked=ask' },
    { setting: ASK, expected: 'on-blocked=ask' },
    { setting: NEXT, expected: 'on-blocked=next' },
    ...UNKNOWN.map((value) => ({
      setting: recorded(value),
      expected: 'on-blocked=ask',
    })),
  ])(
    'Given the setting $setting, When its entry is asked, Then it is $expected',
    ({ setting, expected }) => {
      // Arrange
      const sut = onBlockedEntryOf;

      // Act
      const result = sut(setting);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('widenedOnBlocked', () => {
  it.each([
    { before: ASK, after: NEXT, expected: ['on-blocked=next'] },
    { before: {}, after: NEXT, expected: ['on-blocked=next'] },
    { before: ASK, after: ASK, expected: [] },
    { before: NEXT, after: NEXT, expected: [] },
    { before: NEXT, after: ASK, expected: [] },
    { before: NEXT, after: {}, expected: [] },
    ...UNKNOWN.map((value) => ({
      before: recorded(value),
      after: NEXT,
      expected: ['on-blocked=next'],
    })),
  ])(
    'Given $before then $after, When what widens is asked, Then it is $expected',
    ({ before, after, expected }) => {
      // Arrange
      const sut = widenedOnBlocked;

      // Act
      const result = sut(before, after);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('onBlockedOf', () => {
  it('Given any value in the record, When what follows a block is read, Then it is next for exactly next, and ask for all the others', () => {
    // Arrange
    const sut = onBlockedOf;
    const below = seeded(SEED);
    const pick = <Value>(values: readonly Value[]): Value =>
      values[below(values.length)] as Value;
    const values = Array.from({ length: RUNS }, () =>
      below(4) === 0
        ? pick(OTHER_VALUES)
        : Array.from({ length: 1 + below(3) }, () => pick(PIECES)).join(''),
    );
    const expected = values.map((value) => (value === 'next' ? 'next' : 'ask'));

    // Act
    const result = values.map((value) => sut(recorded(value)));

    // Assert
    expect(new Set(expected).size).toBe(2);
    expect(result).toEqual(expected);
  });
});
