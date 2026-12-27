import { describe, expect, it } from 'vitest';
import {
  type EstimateSettings,
  estimateEntriesOf,
  estimatesFrom,
  isEstimateEntry,
  needsApproval,
  widenedEstimates,
} from '../src/estimate-settings.ts';

describe('isEstimateEntry', () => {
  it.each([
    { entry: 'estimate-S=1', expected: true },
    { entry: 'estimate-XL=5', expected: true },
    { entry: 'estimate-approval=always', expected: true },
    { entry: 'item-cap=1', expected: false },
    { entry: 'an-estimate-S=1', expected: false },
  ])(
    'Given the entry $entry, When it is asked if it sets an estimate, Then the answer is $expected',
    ({ entry, expected }) => {
      // Arrange
      const sut = isEstimateEntry;

      // Act
      const result = sut(entry);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('estimatesFrom', () => {
  it.each<{ entries: readonly string[]; expected: EstimateSettings }>([
    { entries: [], expected: {} },
    {
      entries: ['estimate-S=1', 'estimate-M=2', 'estimate-L=3'],
      expected: { S: 1, M: 2, L: 3 },
    },
    { entries: ['estimate-S=1', 'estimate-S=2'], expected: { S: 2 } },
    {
      entries: ['estimate-approval=always'],
      expected: { approval: 'always' },
    },
    { entries: ['estimate-approval=never'], expected: { approval: 'never' } },
    { entries: ['estimate-approval=10'], expected: { approval: 10 } },
  ])(
    'Given the entries $entries, When they are read, Then the last one of each setting holds',
    ({ entries, expected }) => {
      // Arrange
      const sut = estimatesFrom;

      // Act
      const result = sut(entries);

      // Assert
      expect(result).toEqual(expected);
    },
  );

  it.each([
    { entry: 'estimate-M=20M', message: 'not a number of tokens: 20M' },
    { entry: 'estimate-M=', message: 'not a number of tokens: ' },
    {
      entry: 'estimate-approval=maybe',
      message: 'not a number of tokens: maybe',
    },
    ...[
      'estimate-XL=5',
      'estimate-M',
      'estimate-=5',
      'estimate-estimate-M=5',
      'estimate-M=5\n',
    ].map((entry) => ({
      entry,
      message: `not an estimate: ${entry}; give estimate-S, estimate-M or estimate-L=<tokens>, or estimate-approval=always, never or <tokens>`,
    })),
  ])(
    'Given the entry $entry, When it is read, Then it throws and names it',
    ({ entry, message }) => {
      // Arrange
      const sut = estimatesFrom;

      // Act / Assert
      expect(() => sut([entry])).toThrow(new Error(message));
    },
  );
});

describe('estimateEntriesOf', () => {
  it.each<{ settings: EstimateSettings | undefined; expected: string[] }>([
    { settings: undefined, expected: [] },
    { settings: {}, expected: [] },
    { settings: { M: 2 }, expected: ['estimate-M=2'] },
    {
      settings: { approval: 10, L: 3, M: 2, S: 1 },
      expected: [
        'estimate-S=1',
        'estimate-M=2',
        'estimate-L=3',
        'estimate-approval=10',
      ],
    },
  ])(
    'Given the settings $settings, When their entries are asked, Then each one set is there, the sizes first',
    ({ settings, expected }) => {
      // Arrange
      const sut = estimateEntriesOf;

      // Act
      const result = sut(settings);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('needsApproval', () => {
  it.each<{
    settings: EstimateSettings | undefined;
    tokens: number | undefined;
    expected: boolean;
  }>([
    { settings: undefined, tokens: 10, expected: false },
    { settings: {}, tokens: undefined, expected: false },
    { settings: { approval: 'never' }, tokens: 10, expected: false },
    { settings: { approval: 'always' }, tokens: 1, expected: true },
    { settings: { approval: 'always' }, tokens: undefined, expected: true },
    { settings: { approval: 10 }, tokens: 9, expected: false },
    { settings: { approval: 10 }, tokens: 10, expected: true },
    { settings: { approval: 10 }, tokens: 11, expected: true },
    { settings: { approval: 10 }, tokens: undefined, expected: true },
  ])(
    'Given the settings $settings and an estimate of $tokens, When it is asked if the owner approves it first, Then the answer is $expected',
    ({ settings, tokens, expected }) => {
      // Arrange
      const sut = needsApproval;

      // Act
      const result = sut(settings, tokens);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

// A record of the project that the owner edited by hand.
const editedApproval = (approval: string): EstimateSettings =>
  JSON.parse(JSON.stringify({ approval }));

describe('an approval that is no known word nor a number', () => {
  it.each(['Always', '10000000', ''])(
    'Given the approval "%s", When it is asked if the owner approves an estimate first, Then the answer is yes',
    (approval) => {
      // Arrange
      const sut = needsApproval;

      // Act
      const result = sut(editedApproval(approval), 1);

      // Assert
      expect(result).toBe(true);
    },
  );

  it.each(['Always', '10000000', ''])(
    'Given the approval "%s", When it moves to never, Then that widens',
    (approval) => {
      // Arrange
      const sut = widenedEstimates;

      // Act
      const result = sut(editedApproval(approval), { approval: 'never' });

      // Assert
      expect(result).toEqual(['estimate-approval=never']);
    },
  );
});

describe('widenedEstimates', () => {
  it.each<{
    change: string;
    before: EstimateSettings | undefined;
    after: EstimateSettings | undefined;
    expected: readonly string[];
  }>([
    { change: 'nothing', before: undefined, after: undefined, expected: [] },
    {
      change: 'always to a number',
      before: { approval: 'always' },
      after: { approval: 1 },
      expected: ['estimate-approval=1'],
    },
    {
      change: 'a number to a higher one',
      before: { approval: 10 },
      after: { approval: 11 },
      expected: ['estimate-approval=11'],
    },
    {
      change: 'always to never',
      before: { approval: 'always' },
      after: { approval: 'never' },
      expected: ['estimate-approval=never'],
    },
    {
      change: 'a number to nothing, with a default over it',
      before: { approval: 10, M: 30 },
      after: { M: 30 },
      expected: ['estimate-approval=never'],
    },
    {
      change: 'the same number',
      before: { approval: 10 },
      after: { approval: 10 },
      expected: [],
    },
    {
      change: 'a number to a lower one',
      before: { approval: 10 },
      after: { approval: 9 },
      expected: [],
    },
    {
      change: 'a number to always',
      before: { approval: 10 },
      after: { approval: 'always' },
      expected: [],
    },
    {
      change: 'nothing to a number, with a first default under it',
      before: undefined,
      after: { approval: 10, M: 5 },
      expected: [],
    },
    {
      change: 'a default to one under the number',
      before: { approval: 10, M: 30 },
      after: { approval: 10, M: 5 },
      expected: ['estimate-M=5'],
    },
    {
      change: 'no default to one under the number',
      before: { approval: 10 },
      after: { approval: 10, S: 5 },
      expected: ['estimate-S=5'],
    },
    {
      change: 'a default to a lower one, at the number',
      before: { approval: 10, M: 30 },
      after: { approval: 10, M: 10 },
      expected: [],
    },
    {
      change: 'a default already under the number',
      before: { approval: 10, M: 9 },
      after: { approval: 10, M: 5 },
      expected: [],
    },
    {
      change: 'a default under always',
      before: { approval: 'always', M: 30 },
      after: { approval: 'always', M: 5 },
      expected: [],
    },
    {
      change: 'a higher number and a default under it',
      before: { approval: 10, M: 30 },
      after: { approval: 20, M: 15 },
      expected: ['estimate-M=15', 'estimate-approval=20'],
    },
    {
      change: 'always to a number and a default under it',
      before: { approval: 'always', M: 30 },
      after: { approval: 10, M: 5 },
      expected: ['estimate-M=5', 'estimate-approval=10'],
    },
  ])(
    'Given a change of $change, When what widens is asked, Then it is $expected',
    ({ before, after, expected }) => {
      // Arrange
      const sut = widenedEstimates;

      // Act
      const result = sut(before, after);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});
