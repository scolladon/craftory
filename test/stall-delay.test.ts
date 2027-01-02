import { describe, expect, it } from 'vitest';
import type { Project } from '../src/registry.ts';
import {
  isStallDelayEntry,
  stallDelayEntryOf,
  stallDelayFrom,
  stallDelayMsOf,
  stallDelayOf,
} from '../src/stall-delay.ts';

// The record is read back from JSON as it is, so it can hold any value.
const recorded = (value: unknown): Pick<Project, 'stallDelay'> =>
  JSON.parse(JSON.stringify({ stallDelay: value }));

describe('isStallDelayEntry', () => {
  it.each([
    { entry: 'stall-delay=5', expected: true },
    { entry: 'stall-delay=', expected: true },
    { entry: 'stall-delay', expected: false },
    { entry: 'no-stall-delay=5', expected: false },
    { entry: 'accept=ask', expected: false },
  ])(
    'Given the entry $entry, When it is asked if it sets the stall delay, Then the answer is $expected',
    ({ entry, expected }) => {
      // Arrange
      const sut = isStallDelayEntry;

      // Act
      const result = sut(entry);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('stallDelayFrom', () => {
  it.each([
    { entries: [], expected: {} },
    { entries: ['stall-delay=1'], expected: { stallDelay: 1 } },
    { entries: ['stall-delay=9999'], expected: { stallDelay: 9999 } },
    {
      entries: ['stall-delay=10', 'stall-delay=7'],
      expected: { stallDelay: 7 },
    },
  ])(
    'Given the entries $entries, When they are read, Then the last one holds',
    ({ entries, expected }) => {
      // Arrange
      const sut = stallDelayFrom;

      // Act
      const result = sut(entries);

      // Assert
      expect(result).toStrictEqual(expected);
    },
  );

  it.each(['0', '', '05', '-5', '5m', ' 5', '1.5', '1e3', '10000'])(
    'Given the value "%s" before a sound one, When the entries are read, Then it throws and names it',
    (value) => {
      // Arrange
      const sut = stallDelayFrom;
      const entry = `stall-delay=${value}`;

      // Act / Assert
      expect(() => sut([entry, 'stall-delay=5'])).toThrow(
        new Error(`not a number of minutes from 1 to 9999: ${entry}`),
      );
    },
  );
});

describe('stallDelayOf', () => {
  it.each([1, 10, 9999])(
    'Given a record that holds %d, When the stall delay is read, Then it is that number of minutes',
    (minutes) => {
      // Arrange
      const sut = stallDelayOf;

      // Act
      const result = sut(recorded(minutes));

      // Assert
      expect(result).toBe(minutes);
    },
  );

  it.each([undefined, null, 0, -1, 1.5, 10_000, '10', true, [10], {}])(
    'Given a record that holds %j, When the stall delay is read, Then it is 5 minutes',
    (value) => {
      // Arrange
      const sut = stallDelayOf;

      // Act
      const result = sut(recorded(value));

      // Assert
      expect(result).toBe(5);
    },
  );
});

describe('stallDelayMsOf', () => {
  it.each([
    { setting: {}, expected: 300_000 },
    { setting: { stallDelay: 1 }, expected: 60_000 },
    { setting: recorded(null), expected: 300_000 },
  ])(
    'Given the setting $setting, When its delay is asked in milliseconds, Then it is $expected',
    ({ setting, expected }) => {
      // Arrange
      const sut = stallDelayMsOf;

      // Act
      const result = sut(setting);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('stallDelayEntryOf', () => {
  it.each([
    { setting: {}, expected: 'stall-delay=5' },
    { setting: { stallDelay: 10 }, expected: 'stall-delay=10' },
    { setting: recorded(null), expected: 'stall-delay=5' },
  ])(
    'Given the setting $setting, When its entry is asked, Then it is $expected',
    ({ setting, expected }) => {
      // Arrange
      const sut = stallDelayEntryOf;

      // Act
      const result = sut(setting);

      // Assert
      expect(result).toBe(expected);
    },
  );
});
