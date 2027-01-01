import { describe, expect, it } from 'vitest';
import {
  type Cap,
  type Caps,
  capEntriesOf,
  capsFrom,
  capsOf,
  isCapEntry,
  limitOf,
  shownCap,
  tokensFrom,
  widenedCaps,
  withNoCap,
} from '../src/caps.ts';
import type { Project } from '../src/registry.ts';
import { seeded } from './seeded.ts';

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
const SEED = 52;
const RUNS = 200;
const MOST_TOKENS = 1_000_000_000;
const NO_CAPS = [
  'null',
  'true',
  '[]',
  '["infinite"]',
  '[5]',
  '{}',
  '""',
  '"5"',
  '"INFINITE"',
  '"Infinity"',
  '"infinite "',
];
// The first power of ten that a JSON number cannot hold.
const TOO_LARGE = 309;

const storedCaps = (below: ReturnType<typeof seeded>) => {
  const sign = below(2) === 0 ? '' : '-';
  const finite = `${sign}${below(MOST_TOKENS) + 1}e${below(590) - 300}`;
  const tooLarge = [
    `${sign}1e${TOO_LARGE + below(1000)}`,
    `${sign}${'9'.repeat(TOO_LARGE + 1 + below(100))}`,
  ];
  return [
    { stored: '"infinite"', expected: Number.POSITIVE_INFINITY },
    { stored: finite, expected: Number(finite) },
    ...[...tooLarge, ...NO_CAPS].map((stored) => ({ stored, expected: 0 })),
  ];
};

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

  it.each([
    '',
    '0',
    '-1',
    '20M',
    '1.5',
    '1e6',
    ' 1',
    '01',
    '1000000000000000',
    'infinite',
  ])(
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
    { entries: ['item-cap=infinite'], expected: { item: 'infinite' } },
    {
      entries: ['system-cap=5', 'system-cap=infinite'],
      expected: { system: 'infinite' },
    },
    {
      entries: ['item-cap=infinite', 'item-cap=2'],
      expected: { item: 2 },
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

  it.each(['Infinity', 'INFINITE', 'infinite ', ''])(
    'Given a cap of "%s", When it is read, Then it throws and names it',
    (text) => {
      // Arrange
      const sut = capsFrom;

      // Act / Assert
      expect(() => sut([`item-cap=${text}`])).toThrow(
        new Error(`not a number of tokens: ${text}`),
      );
    },
  );

  it('Given any caps, When their entries are read, also once they went through JSON, Then the same caps are given', () => {
    // Arrange
    const sut = capsFrom;
    const below = seeded(SEED);
    const cap = (): Cap =>
      below(2) === 0 ? 'infinite' : below(MOST_TOKENS) + 1;
    const given = Array.from({ length: RUNS }, (): Partial<Caps> => {
      const both = { item: cap(), system: cap() };
      const { item, system } = both;
      return [{}, { item }, { system }, both][below(4)] ?? {};
    });

    // Act
    const result = given.map((caps) => sut(capEntriesOf(caps)));
    const stored = given.map((caps) =>
      sut(capEntriesOf(JSON.parse(JSON.stringify(caps)))),
    );

    // Assert
    expect(new Set(given.map(({ item }) => typeof item)).size).toBe(3);
    expect(result).toEqual(given);
    expect(stored).toEqual(given);
  });
});

describe('limitOf', () => {
  it.each([
    { stored: '10', expected: 10 },
    { stored: '"infinite"', expected: Number.POSITIVE_INFINITY },
    { stored: 'null', expected: 0 },
    { stored: '"none"', expected: 0 },
    { stored: '1e999', expected: 0 },
    { stored: '-1e999', expected: 0 },
  ])(
    'Given the cap $stored of a record, When its limit is asked, Then it is $expected',
    ({ stored, expected }) => {
      // Arrange
      const sut = limitOf;

      // Act
      const result = sut(JSON.parse(stored));

      // Assert
      expect(result).toBe(expected);
    },
  );

  it('Given any JSON value as the cap of a record, When its limit is asked, Then only the word is infinite, a finite number is itself and the rest is 0', () => {
    // Arrange
    const sut = limitOf;
    const below = seeded(SEED);
    const given = Array.from({ length: RUNS }, () => storedCaps(below)).flat();

    // Act
    const result = given.map(({ stored }) =>
      sut(JSON.parse(`{"item":${stored}}`).item),
    );

    // Assert
    expect(result).toEqual(given.map(({ expected }) => expected));
  });

  it('Given a cap that is not set, When its limit is asked, Then it is 0', () => {
    // Arrange
    const sut = limitOf;

    // Act
    const result = sut(undefined);

    // Assert
    expect(result).toBe(0);
  });
});

describe('shownCap', () => {
  it.each<{ cap: Cap; expected: string }>([
    { cap: 10, expected: 'cap 10 tokens' },
    { cap: 'infinite', expected: 'no cap' },
  ])(
    'Given the cap $cap, When it is shown, Then the words are "$expected"',
    ({ cap, expected }) => {
      // Arrange
      const sut = shownCap;

      // Act
      const result = sut(cap);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('capEntriesOf', () => {
  it.each<{ caps: Partial<Caps> | undefined; expected: readonly string[] }>([
    { caps: undefined, expected: [] },
    { caps: {}, expected: [] },
    { caps: { system: 5 }, expected: ['system-cap=5'] },
    { caps: { system: 5, item: 2 }, expected: ['item-cap=2', 'system-cap=5'] },
    {
      caps: { system: 'infinite', item: 'infinite' },
      expected: ['item-cap=infinite', 'system-cap=infinite'],
    },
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
  const NO_CAP: Caps = { item: 'infinite', system: 'infinite' };
  const NO_CAP_ENTRIES = ['item-cap=infinite', 'system-cap=infinite'];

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
    {
      given: 'now infinite',
      before: HELD,
      after: NO_CAP,
      expected: NO_CAP_ENTRIES,
    },
    {
      given: 'infinite on a record of before',
      before: undefined,
      after: NO_CAP,
      expected: NO_CAP_ENTRIES,
    },
    {
      given: 'infinite in place of an unknown word',
      before: JSON.parse('{"item":"none","system":null}'),
      after: NO_CAP,
      expected: NO_CAP_ENTRIES,
    },
    {
      given: 'infinite in place of a number too large',
      before: JSON.parse('{"item":1e999,"system":1e999}'),
      after: NO_CAP,
      expected: NO_CAP_ENTRIES,
    },
    { given: 'still infinite', before: NO_CAP, after: NO_CAP, expected: [] },
    {
      given: 'no longer infinite',
      before: NO_CAP,
      after: HELD,
      expected: [],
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

describe('withNoCap', () => {
  it('Given the entry of an approval, When no cap is asked, Then the entry is kept and both caps are infinite', () => {
    // Arrange
    const sut = withNoCap;

    // Act
    const result = sut(['push=never']);

    // Assert
    expect(result).toEqual([
      'push=never',
      'item-cap=infinite',
      'system-cap=infinite',
    ]);
  });

  it.each(['item-cap=5', 'system-cap=5', 'item-cap=infinite'])(
    'Given the entry %s after another one, When no cap is asked, Then it throws and names it',
    (entry) => {
      // Arrange
      const sut = withNoCap;

      // Act / Assert
      expect(() => sut(['push=never', entry])).toThrow(
        new Error(
          `--no-cap sets every cap to infinite: give the order without ${entry}`,
        ),
      );
    },
  );
});

describe('capsOf', () => {
  it.each<Caps>([
    { item: 10, system: 5 },
    { item: 'infinite', system: 5 },
    { item: 10, system: 'infinite' },
  ])(
    'Given a project with the caps $item and $system, When they are asked, Then they are given',
    (caps) => {
      // Arrange
      const sut = capsOf;

      // Act
      const result = sut({ ...PROJECT, caps });

      // Assert
      expect(result).toEqual(caps);
    },
  );

  it.each<{ record: Pick<Project, 'caps'>; missing: string }>([
    { record: {}, missing: 'no item-cap and no system-cap' },
    { record: { caps: { item: 10 } }, missing: 'no system-cap' },
    { record: { caps: { system: 5 } }, missing: 'no item-cap' },
    {
      record: JSON.parse('{"caps":{"item":null,"system":"infinite"}}'),
      missing: 'no item-cap',
    },
    {
      record: JSON.parse('{"caps":{"item":"INFINITE","system":"none"}}'),
      missing: 'no item-cap and no system-cap',
    },
    {
      record: JSON.parse('{"caps":{"item":1e999,"system":5}}'),
      missing: 'no item-cap',
    },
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
