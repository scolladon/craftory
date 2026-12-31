import { describe, expect, it } from 'vitest';
import {
  cutModeEntriesOf,
  cutModeOf,
  cutModesFrom,
  isCutModeEntry,
  launchedCutMode,
} from '../src/cut-mode.ts';
import { seeded } from './seeded.ts';

const SEED = 20_261_230;
const RUNS = 2000;
const VALUES = [
  'continue',
  'compact',
  'split',
  'auto',
  'default',
  'COMPACT',
  'compact ',
  'compact --policy integrate=always',
  '',
  undefined,
];

describe('isCutModeEntry', () => {
  it.each([
    { entry: 'cut-mode=compact', expected: true },
    { entry: 'cut-mode-T-001=compact', expected: true },
    { entry: 'cut-mode', expected: true },
    { entry: 'not-cut-mode=compact', expected: false },
    { entry: 'push=always', expected: false },
  ])(
    'Given the entry $entry, When it is asked if it sets a cut mode, Then the answer is $expected',
    ({ entry, expected }) => {
      // Arrange
      const sut = isCutModeEntry;

      // Act
      const result = sut(entry);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('cutModesFrom', () => {
  it.each([
    { entries: [], expected: {} },
    { entries: ['cut-mode=continue'], expected: { 'cut-mode': 'continue' } },
    { entries: ['cut-mode=compact'], expected: { 'cut-mode': 'compact' } },
    { entries: ['cut-mode=split'], expected: { 'cut-mode': 'split' } },
    {
      entries: ['cut-mode=compact', 'cut-mode=continue'],
      expected: { 'cut-mode': 'continue' },
    },
    {
      entries: ['cut-mode-T-001=split', 'cut-mode-F_2=continue'],
      expected: { 'cut-mode-T-001': 'split', 'cut-mode-F_2': 'continue' },
    },
    {
      entries: ['cut-mode-31.12=split'],
      expected: { 'cut-mode-31.12': 'split' },
    },
  ])(
    'Given the entries $entries, When they are read, Then the last one of each name holds',
    ({ entries, expected }) => {
      // Arrange
      const sut = cutModesFrom;

      // Act
      const result = sut(entries);

      // Assert
      expect(result).toEqual(expected);
    },
  );

  it.each([
    'cut-mode',
    'cut-mode=',
    'cut-mode=auto',
    'cut-mode=default',
    'cut-mode=compacted',
    'cut-mode=compact --policy integrate=always',
    'cut-mode-T-001=auto',
    'cut-mode-T-001=default',
    'cut-mode-T-001=',
    'cut-mode-=compact',
    'cut-mode--T-001=compact',
    'cut-mode-T-001 --policy integrate=compact',
    'cut-mode-T 1=split',
    'cut-mode-.31=split',
    'cut-mode-31.=split',
    'cut-mode-31..12=split',
    'cut-modes=compact',
    'cut-mode x cut-mode=compact',
  ])(
    'Given the entry %s before a good one, When the entries are read, Then it throws and names it',
    (entry) => {
      // Arrange
      const sut = cutModesFrom;

      // Act / Assert
      expect(() => sut([entry, 'cut-mode=compact'])).toThrow(
        new Error(
          `not a cut mode: ${entry}; give cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split`,
        ),
      );
    },
  );
});

describe('cutModeEntriesOf', () => {
  it.each([
    { given: 'none', setting: {}, expected: ['cut-mode=continue'] },
    {
      given: 'the default of the project after the mode of two items',
      setting: {
        cutModes: {
          'cut-mode-T-002': 'compact',
          'cut-mode-T-001': 'continue',
          'cut-mode': 'compact',
        },
      },
      expected: [
        'cut-mode=compact',
        'cut-mode-T-002=compact',
        'cut-mode-T-001=continue',
      ],
    },
    {
      given: 'auto, typed by hand for the project and for an item',
      setting: { cutModes: { 'cut-mode': 'auto', 'cut-mode-T-001': 'auto' } },
      expected: ['cut-mode=continue'],
    },
  ])(
    'Given a record that holds $given, When its entries are asked, Then they are $expected',
    ({ setting, expected }) => {
      // Arrange
      const sut = cutModeEntriesOf;

      // Act
      const result = sut(setting);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('cutModeOf', () => {
  it.each([
    { item: '31.12', expected: 'split' },
    { item: '31', expected: 'continue' },
  ])(
    'Given the entry cut-mode-31.12=split, When the mode of $item is read, Then it is $expected',
    ({ item, expected }) => {
      // Arrange
      const sut = cutModeOf;
      const cutModes = cutModesFrom(['cut-mode-31.12=split']);

      // Act
      const result = sut({ cutModes }, item);

      // Assert
      expect(result).toBe(expected);
    },
  );

  it('Given any two values in the record, When the mode of an item is read, Then it is the first known one of the item then of the project, else continue', () => {
    // Arrange
    const sut = cutModeOf;
    const below = seeded(SEED);
    const pick = () => VALUES[below(VALUES.length)];
    const pairs = Array.from({ length: RUNS }, () => [pick(), pick()] as const);
    const expected = pairs.map(
      (pair) =>
        pair.find(
          (value) =>
            value === 'continue' || value === 'compact' || value === 'split',
        ) ?? 'continue',
    );

    // Act
    const result = pairs.map(([own, shared]) =>
      sut(
        // The record is read back from JSON, which holds no undefined.
        JSON.parse(
          JSON.stringify({
            cutModes: { 'cut-mode-T-001': own, 'cut-mode': shared },
          }),
        ),
        'T-001',
      ),
    );

    // Assert
    expect(new Set(expected).size).toBe(3);
    expect(result).toEqual(expected);
  });
});

describe('launchedCutMode', () => {
  it.each([
    { flags: ['--boundaries', 'continue'], expected: 'continue' },
    {
      flags: ['--policy', 'push=always', '--boundaries', 'compact'],
      expected: 'compact',
    },
    {
      flags: ['--boundaries', 'split', '--config', 'toy'],
      expected: 'split',
    },
    { flags: [], expected: undefined },
    { flags: ['--policy', 'push=always'], expected: undefined },
    { flags: ['compact', '--config', 'split'], expected: undefined },
    { flags: ['--boundaries', 'auto'], expected: undefined },
    { flags: ['--boundaries'], expected: undefined },
  ])(
    'Given the flags $flags of a launch, When its cut mode is read, Then it is $expected',
    ({ flags, expected }) => {
      // Arrange
      const sut = launchedCutMode;

      // Act
      const result = sut(flags);

      // Assert
      expect(result).toBe(expected);
    },
  );
});
