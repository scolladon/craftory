import { describe, expect, it } from 'vitest';
import {
  autoAcceptEntryOf,
  autoAcceptFrom,
  autoAcceptOf,
  isAutoAcceptEntry,
  widenedAutoAccept,
} from '../src/auto-accept.ts';
import type { Project } from '../src/registry.ts';
import { seeded } from './seeded.ts';

type Setting = Pick<Project, 'autoAccept'>;

const ASK = { autoAccept: 'ask' } as const;
const ALWAYS = { autoAccept: 'always' } as const;
const SEED = 20_261_230;
const RUNS = 2000;
const PIECES = ['always', 'ask', 'ALWAYS', 'Ask', 'never', ' ', '\n', '=', ''];
const OTHER_VALUES = [null, false, true, 0, 1, [], ['always'], { always: 1 }];

// The record is read back from JSON as it is, so it can hold any value.
const recorded = (value: unknown): Setting =>
  JSON.parse(JSON.stringify({ autoAccept: value }));
const UNKNOWN = [null, true, '', 'ASK', 'always ', 'ALWAYS', ['always']];

describe('isAutoAcceptEntry', () => {
  it.each([
    { entry: 'accept=always', expected: true },
    { entry: 'accept=never', expected: true },
    { entry: 'accept', expected: false },
    { entry: 'not-accept=always', expected: false },
    { entry: 'push=always', expected: false },
  ])(
    'Given the entry $entry, When it is asked if it sets who accepts the items, Then the answer is $expected',
    ({ entry, expected }) => {
      // Arrange
      const sut = isAutoAcceptEntry;

      // Act
      const result = sut(entry);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('autoAcceptFrom', () => {
  it.each([
    { entries: [], expected: {} },
    { entries: ['accept=ask'], expected: ASK },
    { entries: ['accept=always'], expected: ALWAYS },
    { entries: ['accept=always', 'accept=ask'], expected: ASK },
  ])(
    'Given the entries $entries, When they are read, Then the last one holds',
    ({ entries, expected }) => {
      // Arrange
      const sut = autoAcceptFrom;

      // Act
      const result = sut(entries);

      // Assert
      expect(result).toStrictEqual(expected);
    },
  );

  it.each([
    { entries: ['accept=never'], refused: 'accept=never' },
    { entries: ['accept='], refused: 'accept=' },
    { entries: ['accept=never', 'accept=always'], refused: 'accept=never' },
  ])(
    'Given the entries $entries, When they are read, Then it throws and names $refused',
    ({ entries, refused }) => {
      // Arrange
      const sut = autoAcceptFrom;

      // Act / Assert
      expect(() => sut(entries)).toThrow(
        new Error(`not ask or always: ${refused}`),
      );
    },
  );
});

describe('autoAcceptEntryOf', () => {
  it.each([
    { setting: {}, expected: 'accept=ask' },
    { setting: ASK, expected: 'accept=ask' },
    { setting: ALWAYS, expected: 'accept=always' },
  ])(
    'Given the setting $setting, When its entry is asked, Then it is $expected',
    ({ setting, expected }) => {
      // Arrange
      const sut = autoAcceptEntryOf;

      // Act
      const result = sut(setting);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('widenedAutoAccept', () => {
  it.each([
    { before: ASK, after: ALWAYS, expected: ['accept=always'] },
    { before: {}, after: ALWAYS, expected: ['accept=always'] },
    { before: ASK, after: ASK, expected: [] },
    { before: ALWAYS, after: ALWAYS, expected: [] },
    { before: ALWAYS, after: ASK, expected: [] },
    { before: ALWAYS, after: {}, expected: [] },
    ...UNKNOWN.map((value) => ({
      before: recorded(value),
      after: ALWAYS,
      expected: ['accept=always'],
    })),
  ])(
    'Given $before then $after, When what widens is asked, Then it is $expected',
    ({ before, after, expected }) => {
      // Arrange
      const sut = widenedAutoAccept;

      // Act
      const result = sut(before, after);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('autoAcceptOf', () => {
  it('Given any value in the record, When who accepts the items is read, Then it is always for exactly always, and ask for all the others', () => {
    // Arrange
    const sut = autoAcceptOf;
    const below = seeded(SEED);
    const pick = <Value>(values: readonly Value[]): Value =>
      values[below(values.length)] as Value;
    const values = Array.from({ length: RUNS }, () =>
      below(4) === 0
        ? pick(OTHER_VALUES)
        : Array.from({ length: 1 + below(3) }, () => pick(PIECES)).join(''),
    );
    const expected = values.map((value) =>
      value === 'always' ? 'always' : 'ask',
    );

    // Act
    const result = values.map((value) => sut(recorded(value)));

    // Assert
    expect(new Set(expected).size).toBe(2);
    expect(result).toEqual(expected);
  });
});
