import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ageOf } from '../src/age.ts';

const NOW = '2026-12-28T12:00:00.000Z';
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

describe('ageOf', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    { given: '59 s', elapsed: 59 * SECOND_MS, expected: 'less than 1 min' },
    { given: '1 min', elapsed: MINUTE_MS, expected: '1 min' },
    { given: '119 s', elapsed: 119 * SECOND_MS, expected: '1 min' },
    { given: '59 min', elapsed: 59 * MINUTE_MS, expected: '59 min' },
    { given: '60 min', elapsed: 60 * MINUTE_MS, expected: '1 h 0 min' },
    { given: '184 min', elapsed: 184 * MINUTE_MS, expected: '3 h 4 min' },
    {
      given: 'a time still to come',
      elapsed: -MINUTE_MS,
      expected: 'less than 1 min',
    },
  ])(
    'Given $given, When the age is read, Then it is $expected',
    ({ elapsed, expected }) => {
      // Arrange
      const sut = ageOf;
      const since = new Date(Date.parse(NOW) - elapsed).toISOString();

      // Act
      const result = sut(since);

      // Assert
      expect(result).toBe(expected);
    },
  );
});
