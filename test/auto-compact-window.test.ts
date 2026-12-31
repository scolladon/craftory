import { describe, expect, it } from 'vitest';
import {
  type AutoCompactWindow,
  autoCompactWindowEntriesOf,
  autoCompactWindowFrom,
  autoCompactWindowOf,
  isAutoCompactWindowEntry,
} from '../src/auto-compact-window.ts';

// The record is read back from JSON as it is, so it can hold any value.
const recorded = (value: unknown): AutoCompactWindow =>
  JSON.parse(JSON.stringify({ autoCompactWindow: value }));

describe('isAutoCompactWindowEntry', () => {
  it.each([
    { entry: 'auto-compact-window=200000', expected: true },
    { entry: 'auto-compact-window=', expected: true },
    { entry: 'auto-compact-window', expected: false },
    { entry: 'no-auto-compact-window=200000', expected: false },
    { entry: 'stall-delay=5', expected: false },
  ])(
    'Given the entry $entry, When it is asked if it sets the window, Then the answer is $expected',
    ({ entry, expected }) => {
      // Arrange
      const sut = isAutoCompactWindowEntry;

      // Act
      const result = sut(entry);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('autoCompactWindowFrom', () => {
  it.each([
    { entries: [], expected: {} },
    {
      entries: ['auto-compact-window=100000'],
      expected: { autoCompactWindow: 100_000 },
    },
    {
      entries: ['auto-compact-window=999999999999999'],
      expected: { autoCompactWindow: 999_999_999_999_999 },
    },
    {
      entries: ['auto-compact-window=300000', 'auto-compact-window=200000'],
      expected: { autoCompactWindow: 200_000 },
    },
  ])(
    'Given the entries $entries, When they are read, Then the last one holds',
    ({ entries, expected }) => {
      // Arrange
      const sut = autoCompactWindowFrom;

      // Act
      const result = sut(entries);

      // Assert
      expect(result).toStrictEqual(expected);
    },
  );

  it.each([
    '99999',
    '0',
    '',
    '200k',
    '1e6',
    '200000.5',
    '-200000',
    '0200000',
    'none',
    '1000000000000000',
  ])(
    'Given the value "%s" before a sound one, When the entries are read, Then it throws and names it',
    (value) => {
      // Arrange
      const sut = autoCompactWindowFrom;
      const entry = `auto-compact-window=${value}`;

      // Act / Assert
      expect(() => sut([entry, 'auto-compact-window=200000'])).toThrow(
        new Error(`not a number of tokens of at least 100000: ${entry}`),
      );
    },
  );
});

describe('autoCompactWindowOf', () => {
  it('Given a whole project that holds a window, When its window is read, Then the answer holds that key alone', () => {
    // Arrange
    const sut = autoCompactWindowOf;
    const project = {
      name: 'toy',
      path: '/toy',
      backlog: 'BACKLOG.md',
      engine: 'craft',
      channel: 'slack',
      policy: {},
      autoCompactWindow: 200_000,
    };

    // Act
    const result = sut(project);

    // Assert
    expect(result).toStrictEqual({ autoCompactWindow: 200_000 });
  });

  it.each([undefined, null, 99_999, 200_000.5, '200000', [200_000], true])(
    'Given a record that holds %j, When its window is read, Then there is none',
    (value) => {
      // Arrange
      const sut = autoCompactWindowOf;

      // Act
      const result = sut(recorded(value));

      // Assert
      expect(result).toStrictEqual({});
    },
  );
});

describe('autoCompactWindowEntriesOf', () => {
  it.each([
    { setting: {}, expected: [] },
    {
      setting: { autoCompactWindow: 200_000 },
      expected: ['auto-compact-window=200000'],
    },
    { setting: recorded(50_000), expected: [] },
  ])(
    'Given the setting $setting, When its entries are asked, Then they are $expected',
    ({ setting, expected }) => {
      // Arrange
      const sut = autoCompactWindowEntriesOf;

      // Act
      const result = sut(setting);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});
