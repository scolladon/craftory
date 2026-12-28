import { describe, expect, it } from 'vitest';
import {
  isOnBlockedEntry,
  onBlockedEntryOf,
  onBlockedFrom,
  widenedOnBlocked,
} from '../src/on-blocked.ts';

const ASK = { onBlocked: 'ask' } as const;
const NEXT = { onBlocked: 'next' } as const;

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
      expect(result).toEqual(expected);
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
