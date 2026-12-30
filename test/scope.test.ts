import { describe, expect, it } from 'vitest';
import { readItems } from '../src/backlog.ts';
import type { JournalEvent } from '../src/journal.ts';
import {
  awaitedMerge,
  haltedItem,
  isDoneAndHalted,
  openItems,
  standingIn,
  standingOf,
} from '../src/scope.ts';

const TOY = '/work/toy';

const order = (
  kind:
    | 'accept'
    | 'park'
    | 'skip'
    | 'done'
    | 'awaiting-merge'
    | 'blocked'
    | 'halted',
  item: string,
  path = TOY,
  url = 'https://example.test/toy/pull/1',
): JournalEvent => ({
  kind,
  path,
  item,
  url,
  reason: 'tests are red',
  origin: 'cli',
  at: '2026-01-01T00:00:00.000Z',
});

const accept = order('accept', 'T-001');
const park = order('park', 'T-001');
const done = order('done', 'T-001');
const awaitingMerge = order('awaiting-merge', 'T-001');
const blocked = order('blocked', 'T-001');
const skip = order('skip', 'T-001');
const halted = order('halted', 'T-001');
const capped: JournalEvent = {
  kind: 'capped',
  path: TOY,
  item: 'T-001',
  tokens: 20,
  reason: '20 of 10 tokens spent',
  at: '2026-01-01T00:00:00.000Z',
};
const launch: JournalEvent = {
  kind: 'launch',
  path: TOY,
  item: 'T-001',
  name: 'toy-T-001-1',
  prompt: '/craft:run T-001',
  flags: [],
  approvals: {},
  stateDir: '/work/runs/1',
  at: '2026-01-01T00:00:00.000Z',
};
const awaitingAnotherMerge = order(
  'awaiting-merge',
  'T-001',
  TOY,
  'https://example.test/toy/pull/2',
);

describe('standingOf', () => {
  it.each([
    { given: 'no order', events: [], standing: 'proposed' },
    { given: 'an accept', events: [accept], standing: 'accepted' },
    { given: 'a park', events: [park], standing: 'parked' },
    {
      given: 'an accept then a park',
      events: [accept, park],
      standing: 'parked',
    },
    {
      given: 'a park then an accept',
      events: [park, accept],
      standing: 'accepted',
    },
    { given: 'two accepts', events: [accept, accept], standing: 'accepted' },
    {
      given: 'an accept then a done',
      events: [accept, done],
      standing: 'done',
    },
    {
      given: 'an accept then an awaiting-merge',
      events: [accept, awaitingMerge],
      standing: 'awaiting-merge',
    },
    {
      given: 'an accept then a blocked',
      events: [accept, blocked],
      standing: 'blocked',
    },
    {
      given: 'an accept then a capped',
      events: [accept, capped],
      standing: 'capped',
    },
    {
      given: 'an accept then a skip',
      events: [accept, skip],
      standing: 'skipped',
    },
    {
      given: 'an accept then a halted',
      events: [accept, halted],
      standing: 'halted',
    },
    {
      given: 'an accept then a launch',
      events: [accept, launch],
      standing: 'accepted',
    },
    {
      given: 'a blocked then an accept',
      events: [accept, blocked, accept],
      standing: 'accepted',
    },
    {
      given: 'an accept, then a park of another item',
      events: [accept, order('park', 'T-002')],
      standing: 'accepted',
    },
    {
      given: 'an accept, then a park in another project',
      events: [accept, order('park', 'T-001', '/work/other')],
      standing: 'accepted',
    },
  ])(
    'Given $given, When its standing is asked, Then the item is $standing',
    ({ events, standing }) => {
      // Arrange
      const sut = standingOf;

      // Act
      const result = sut(events, TOY, 'T-001');

      // Assert
      expect(result).toBe(standing);
    },
  );
});

describe('standingIn', () => {
  const STANDINGS = [
    { events: [accept], standing: 'accepted' },
    { events: [park], standing: 'parked' },
    { events: [skip], standing: 'skipped' },
    { events: [done], standing: 'done' },
    { events: [awaitingMerge], standing: 'awaiting-merge' },
    { events: [blocked], standing: 'blocked' },
    { events: [capped], standing: 'capped' },
    { events: [halted], standing: 'halted' },
  ];

  it.each([
    ...STANDINGS.flatMap(({ events, standing }) => [
      { autoAccept: 'ask' as const, events, standing },
      { autoAccept: 'always' as const, events, standing },
    ]),
    { autoAccept: 'ask' as const, events: [], standing: 'proposed' },
    { autoAccept: 'always' as const, events: [], standing: 'accepted' },
  ])(
    'Given accept=$autoAccept and the events $events, When the standing of the item is read in the scope, Then it is $standing',
    ({ autoAccept, events, standing }) => {
      // Arrange
      const sut = standingIn;
      const scope = { events, path: TOY, items: [], autoAccept };

      // Act
      const result = sut(scope, 'T-001');

      // Assert
      expect(result).toBe(standing);
    },
  );
});

describe('openItems', () => {
  it.each([
    { autoAccept: 'ask' as const, expected: ['T-001', 'T-003'] },
    { autoAccept: 'always' as const, expected: ['T-001', 'T-003', 'T-004'] },
  ])(
    'Given accept=$autoAccept and items of every standing, When the open ones are asked, Then they are $expected, in the order of the file',
    ({ autoAccept, expected }) => {
      // Arrange
      const sut = openItems;
      const items = readItems(
        [
          '- [x] **T-000** Accepted and ticked',
          '- [ ] **T-001** Accepted last',
          '- [ ] **T-002** Parked',
          '- [ ] **T-003** Accepted first',
          '- [ ] **T-004** In no order',
          '- [ ] **T-005** Done and not ticked',
          '- [ ] **T-006** Awaiting its merge',
          '- [ ] **T-007** Blocked',
          '- [ ] **T-008** Halted',
          '- [x] **T-009** In no order and ticked',
        ].join('\n'),
      );
      const events = [
        order('accept', 'T-003'),
        order('accept', 'T-000'),
        order('park', 'T-002'),
        order('accept', 'T-999'),
        order('accept', 'T-005'),
        order('accept', 'T-006'),
        order('accept', 'T-007'),
        order('done', 'T-005'),
        order('awaiting-merge', 'T-006'),
        order('blocked', 'T-007'),
        order('accept', 'T-008'),
        order('halted', 'T-008'),
        accept,
      ];

      // Act
      const open = sut({ events, path: TOY, items, autoAccept });

      // Assert
      expect(open.map(({ id }) => id)).toEqual(expected);
    },
  );
});

describe('awaitedMerge', () => {
  it.each([
    { given: 'no event', events: [], awaited: undefined },
    { given: 'an accept', events: [accept], awaited: undefined },
    {
      given: 'an awaiting-merge',
      events: [accept, awaitingMerge],
      awaited: awaitingMerge,
    },
    {
      given: 'two awaiting-merge',
      events: [awaitingMerge, accept, awaitingAnotherMerge],
      awaited: awaitingAnotherMerge,
    },
    {
      given: 'an awaiting-merge, then a park of another item',
      events: [awaitingMerge, order('park', 'T-002')],
      awaited: awaitingMerge,
    },
    {
      given: 'an awaiting-merge, then one in another project',
      events: [awaitingMerge, order('awaiting-merge', 'T-001', '/work/other')],
      awaited: awaitingMerge,
    },
    {
      given: 'an awaiting-merge in another project',
      events: [order('awaiting-merge', 'T-001', '/work/other')],
      awaited: undefined,
    },
    {
      given: 'an awaiting-merge then a done',
      events: [awaitingMerge, done],
      awaited: undefined,
    },
    {
      given: 'an awaiting-merge then a blocked',
      events: [awaitingMerge, blocked],
      awaited: undefined,
    },
    {
      given: 'an awaiting-merge then a park',
      events: [awaitingMerge, park],
      awaited: undefined,
    },
    {
      given: 'an awaiting-merge then an accept',
      events: [awaitingMerge, accept],
      awaited: undefined,
    },
  ])(
    'Given $given, When the awaited merge is asked, Then it is the last one that still stands, if any',
    ({ events, awaited }) => {
      // Arrange
      const sut = awaitedMerge;

      // Act
      const result = sut(events, TOY);

      // Assert
      expect(result).toBe(awaited);
    },
  );
});

describe('isDoneAndHalted', () => {
  it.each([
    { given: 'no event', events: [], expected: false },
    { given: 'a done', events: [done], expected: false },
    { given: 'a halted', events: [accept, halted], expected: false },
    { given: 'a done then a halted', events: [done, halted], expected: true },
    {
      given: 'a done, an accept, then a halted',
      events: [done, accept, halted],
      expected: true,
    },
    {
      given: 'a done, a halted, a skip, then a halted',
      events: [done, halted, skip, halted],
      expected: true,
    },
    {
      given: 'a done, a launch, then a halted',
      events: [done, launch, halted],
      expected: false,
    },
    {
      given: 'a launch, a done, a launch of another item, then a halted',
      events: [launch, done, { ...launch, item: 'T-002' }, halted],
      expected: true,
    },
    {
      given: 'a done, a halted, then a skip',
      events: [done, halted, skip],
      expected: false,
    },
    {
      given: 'a done of another item, then a halted',
      events: [order('done', 'T-002'), halted],
      expected: false,
    },
    {
      given: 'a done in another project, then a halted',
      events: [order('done', 'T-001', '/work/other'), halted],
      expected: false,
    },
  ])(
    'Given $given, When it is asked if the item was merged since its launch, then halted, Then the answer is $expected',
    ({ events, expected }) => {
      // Arrange
      const sut = isDoneAndHalted;

      // Act
      const result = sut(events, TOY, 'T-001');

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('haltedItem', () => {
  it.each([
    { given: 'no event', events: [] },
    { given: 'a blocked', events: [blocked] },
    {
      given: 'a halted in another project',
      events: [order('halted', 'T-001', '/work/other')],
    },
    { given: 'a halted then an accept', events: [halted, accept] },
    { given: 'a halted then a park', events: [halted, park] },
    { given: 'a halted then a skip', events: [halted, skip] },
  ])(
    'Given $given, When the halted item is asked, Then there is none',
    ({ events }) => {
      // Arrange
      const sut = haltedItem;

      // Act
      const result = sut(events, TOY);

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it.each([
    { given: 'a halted', events: [halted] },
    {
      given: 'a halted then an accept of another item',
      events: [halted, order('accept', 'T-002')],
    },
    {
      given: 'a halted then an accept in another project',
      events: [halted, order('accept', 'T-001', '/work/other')],
    },
    {
      given: 'a halted then a halted item that an accept ended',
      events: [halted, order('halted', 'T-002'), order('accept', 'T-002')],
    },
  ])(
    'Given $given, When the halted item is asked, Then it is the event that halted it',
    ({ events }) => {
      // Arrange
      const sut = haltedItem;

      // Act
      const result = sut(events, TOY);

      // Assert
      expect(result).toBe(halted);
    },
  );
});
