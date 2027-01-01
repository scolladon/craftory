import { describe, expect, it } from 'vitest';
import {
  isKeepAwakeEntry,
  keepAwakeEntryOf,
  keepAwakeFrom,
  keepAwakeOf,
} from '../src/keep-awake.ts';
import type { Project } from '../src/registry.ts';
import { seeded } from './seeded.ts';

type Setting = Pick<Project, 'keepAwake'>;

const ALWAYS = { keepAwake: 'always' } as const;
const NEVER = { keepAwake: 'never' } as const;
const SEED = 20_270_101;
const RUNS = 2000;
const PIECES = ['never', 'always', 'NEVER', 'off', ' ', '\n', '\0', '=', ''];
const OTHER_VALUES = [null, false, true, 0, 1, [], ['never'], { never: 1 }];

// The record is read back from JSON as it is, so it can hold any value.
const recorded = (value: unknown): Setting =>
  JSON.parse(JSON.stringify({ keepAwake: value }));
const UNKNOWN = [null, false, '', 'NEVER', 'never ', 'off', ['never']];

describe('isKeepAwakeEntry', () => {
  it.each([
    { entry: 'keep-awake=never', expected: true },
    { entry: 'keep-awake=off', expected: true },
    { entry: 'keep-awake', expected: false },
    { entry: 'not-keep-awake=never', expected: false },
    { entry: 'push=always', expected: false },
  ])(
    'Given the entry $entry, When it is asked if it sets whether the machine is held awake, Then the answer is $expected',
    ({ entry, expected }) => {
      // Arrange
      const sut = isKeepAwakeEntry;

      // Act
      const result = sut(entry);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('keepAwakeFrom', () => {
  it.each([
    { entries: [], expected: {} },
    { entries: ['keep-awake=always'], expected: ALWAYS },
    { entries: ['keep-awake=never'], expected: NEVER },
    { entries: ['keep-awake=never', 'keep-awake=always'], expected: ALWAYS },
  ])(
    'Given the entries $entries, When they are read, Then the last one holds',
    ({ entries, expected }) => {
      // Arrange
      const sut = keepAwakeFrom;

      // Act
      const result = sut(entries);

      // Assert
      expect(result).toStrictEqual(expected);
    },
  );

  it.each([
    { entries: ['keep-awake=off'], refused: 'keep-awake=off' },
    { entries: ['keep-awake='], refused: 'keep-awake=' },
    {
      entries: ['keep-awake=off', 'keep-awake=never'],
      refused: 'keep-awake=off',
    },
  ])(
    'Given the entries $entries, When they are read, Then it throws and names $refused',
    ({ entries, refused }) => {
      // Arrange
      const sut = keepAwakeFrom;

      // Act / Assert
      expect(() => sut(entries)).toThrow(
        new Error(`not always or never: ${refused}`),
      );
    },
  );
});

describe('keepAwakeEntryOf', () => {
  it.each([
    { setting: {}, expected: 'keep-awake=always' },
    { setting: ALWAYS, expected: 'keep-awake=always' },
    { setting: NEVER, expected: 'keep-awake=never' },
    ...UNKNOWN.map((value) => ({
      setting: recorded(value),
      expected: 'keep-awake=always',
    })),
  ])(
    'Given the setting $setting, When its entry is asked, Then it is $expected',
    ({ setting, expected }) => {
      // Arrange
      const sut = keepAwakeEntryOf;

      // Act
      const result = sut(setting);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('keepAwakeOf', () => {
  it('Given any value in the record, When it is asked whether the machine is held awake, Then it is never for exactly never, and always for all the others', () => {
    // Arrange
    const sut = keepAwakeOf;
    const below = seeded(SEED);
    const pick = <Value>(values: readonly Value[]): Value =>
      values[below(values.length)] as Value;
    const values = Array.from({ length: RUNS }, () =>
      below(4) === 0
        ? pick(OTHER_VALUES)
        : Array.from({ length: 1 + below(3) }, () => pick(PIECES)).join(''),
    );
    const expected = values.map((value) =>
      value === 'never' ? 'never' : 'always',
    );

    // Act
    const result = values.map((value) => sut(recorded(value)));

    // Assert
    expect(new Set(expected).size).toBe(2);
    expect(result).toEqual(expected);
  });
});
