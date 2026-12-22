import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readItems } from '../src/backlog.ts';
import type { JournalEvent } from '../src/journal.ts';
import { openItems, standingOf } from '../src/scope.ts';

const OWN_BACKLOG = join(import.meta.dirname, '..', 'BACKLOG.md');
const TOY = '/work/toy';

const order = (
  kind: 'accept' | 'park',
  item: string,
  path = TOY,
): JournalEvent => ({ kind, path, item, at: '2026-01-01T00:00:00.000Z' });

const accept = order('accept', 'T-001');
const park = order('park', 'T-001');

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
      ].join('\n'),
    );
    const events = [
      order('accept', 'T-003'),
      order('accept', 'T-000'),
      order('park', 'T-002'),
      order('accept', 'T-999'),
      accept,
    ];

    // Act
    const open = sut(events, TOY, items);

    // Assert
    expect(open.map(({ id }) => id)).toEqual(['T-001', 'T-003']);
  });

  it('Given the backlog of this repository and no order, When the open ones are asked, Then none is open and M5 is proposed', () => {
    // Arrange
    const sut = openItems;
    const items = readItems(readFileSync(OWN_BACKLOG, 'utf8'));

    // Act
    const open = sut([], TOY, items);

    // Assert
    expect(open).toEqual([]);
    expect(standingOf([], TOY, 'M5')).toBe('proposed');
  });
});
