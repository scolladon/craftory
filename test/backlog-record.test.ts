import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readItems } from '../src/backlog.ts';
import { recordBacklog } from '../src/backlog-record.ts';
import { journalPath } from '../src/home.ts';
import { readJournalSoFar } from '../src/journal.ts';

const TOY = '/work/toy';
const OTHER = '/work/other';
// Each word is an id, with a `+` in front of it when the item is ticked.
const itemsOf = (words: string) =>
  readItems(
    words
      .split(' ')
      .map((word) => {
        const box = word.startsWith('+') ? 'x' : ' ';
        return `- [${box}] **${word.replace('+', '')}** Item`;
      })
      .join('\n'),
  );

describe('recordBacklog', () => {
  let home: string;

  const events = () => readJournalSoFar(journalPath(home));
  const record = (words: string, path = TOY): void =>
    recordBacklog(home, {
      events: events(),
      path,
      items: itemsOf(words),
      autoAccept: 'ask',
    });

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('Given a project with no line, When its backlog is recorded, Then the line holds every id and each ticked one', () => {
    // Arrange
    const sut = record;

    // Act
    sut('A +B');

    // Assert
    expect(events()).toEqual([
      {
        kind: 'backlog',
        path: TOY,
        appeared: ['A', 'B'],
        ticked: ['B'],
        at: expect.any(String),
      },
    ]);
  });

  it.each([
    {
      given: 'a new id',
      before: ['A B'],
      now: 'A B C',
      appeared: ['C'],
      ticked: [],
    },
    {
      given: 'a tick',
      before: ['A B'],
      now: '+A B',
      appeared: [],
      ticked: ['A'],
    },
    {
      given: 'a new id and a tick',
      before: ['A B'],
      now: '+A B C',
      appeared: ['C'],
      ticked: ['A'],
    },
    {
      given: 'a new id that is ticked',
      before: ['A'],
      now: 'A +C',
      appeared: ['C'],
      ticked: ['C'],
    },
    {
      given: 'a new id written twice',
      before: ['A'],
      now: 'A +C +C',
      appeared: ['C'],
      ticked: ['C'],
    },
    {
      given: 'a new id after two lines',
      before: ['A', 'A B'],
      now: 'A B C',
      appeared: ['C'],
      ticked: [],
    },
  ])(
    'Given $given since the last line, When the backlog is recorded, Then only what is new is in the line',
    ({ before, now, appeared, ticked }) => {
      // Arrange
      const sut = record;
      for (const words of before) sut(words);

      // Act
      sut(now);

      // Assert
      expect(events()).toHaveLength(before.length + 1);
      expect(events().at(-1)).toMatchObject({ appeared, ticked });
    },
  );

  it.each([
    { given: 'nothing new', before: ['A +B'], now: 'A +B' },
    { given: 'an id that is lost', before: ['A B'], now: 'A' },
    {
      given: 'an id that is lost, then back',
      before: ['A B', 'A'],
      now: 'A B',
    },
    { given: 'a tick taken back', before: ['A +B'], now: 'A B' },
    {
      given: 'a tick taken back, then given again',
      before: ['A +B', 'A B'],
      now: 'A +B',
    },
  ])(
    'Given $given, When the backlog is recorded, Then there is no line',
    ({ before, now }) => {
      // Arrange
      const sut = record;
      for (const words of before) sut(words);

      // Act
      sut(now);

      // Assert
      expect(events()).toHaveLength(1);
    },
  );

  it('Given the same ids in another project, When the backlog is recorded, Then the line holds every id', () => {
    // Arrange
    const sut = record;
    sut('A B', OTHER);

    // Act
    sut('A B');

    // Assert
    expect(events().at(-1)).toMatchObject({ path: TOY, appeared: ['A', 'B'] });
  });
});
