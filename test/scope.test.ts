import { describe, expect, it } from 'vitest';
import { readItems } from '../src/backlog.ts';
import type { JournalEvent } from '../src/journal.ts';
import { openItems, standingOf } from '../src/scope.ts';

const TOY = '/work/toy';

const order = (
  kind: 'accept' | 'park' | 'done' | 'awaiting-merge' | 'blocked',
  item: string,
  path = TOY,
): JournalEvent => ({
  kind,
  path,
  item,
  url: 'https://example.test/toy/pull/1',
  at: '2026-01-01T00:00:00.000Z',
});

const accept = order('accept', 'T-001');
const park = order('park', 'T-001');
const done = order('done', 'T-001');
const awaitingMerge = order('awaiting-merge', 'T-001');
const blocked = order('blocked', 'T-001');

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

describe('openItems', () => {
  it('Given items of every standing, When the open ones are asked, Then the accepted and unticked ones are given in the order of the file', () => {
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
      accept,
    ];

    // Act
    const open = sut(events, TOY, items);

    // Assert
    expect(open.map(({ id }) => id)).toEqual(['T-001', 'T-003']);
  });
});
