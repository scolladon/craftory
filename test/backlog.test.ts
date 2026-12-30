import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findFaults, readItems } from '../src/backlog.ts';
import { seeded } from './seeded.ts';

const OWN_BACKLOG = join(import.meta.dirname, '..', 'BACKLOG.md');
const SEED = 20_261_230;
const RUNS = 2000;
const ID_CHARACTERS = ['a', '1', '_', '-', '.'];
const LONGEST_ID = 6;

const textOf = (...lines: readonly string[]): string => lines.join('\n');

describe('readItems', () => {
  it('Given an open item among prose, When the backlog is read, Then its id and title are given and it is not done', () => {
    // Arrange
    const sut = readItems;
    const text = textOf('# Backlog', '', '- [ ] **F-7** Quote - [x]');

    // Act
    const items = sut(text);

    // Assert
    expect(items).toMatchObject([
      { id: 'F-7', done: false, title: 'Quote - [x]' },
    ]);
  });

  it.each(['Reverse — [design](docs/x.md)', 'Reverse ([design](docs/x.md))'])(
    'Given a ticked item titled %s, When the backlog is read, Then it is done and its title is whole',
    (title) => {
      // Arrange
      const sut = readItems;

      // Act
      const items = sut(textOf(`- [x] **T-001** ${title}`));

      // Assert
      expect(items).toMatchObject([{ id: 'T-001', done: true, title }]);
    },
  );

  it.each(['31.12', '1.2.3'])(
    'Given an item whose id is %s, When the backlog is read, Then its id and title are whole',
    (id) => {
      // Arrange
      const sut = readItems;

      // Act
      const items = sut(textOf(`- [ ] **${id}** Dotted`));

      // Assert
      expect(items).toMatchObject([{ id, title: 'Dotted' }]);
    },
  );

  it('Given any text of the characters of an id and dots, When the backlog is read, Then it is an id if no dash is first and each dot is between two other characters', () => {
    // Arrange
    const sut = readItems;
    const below = seeded(SEED);
    const texts = Array.from({ length: RUNS }, () =>
      Array.from(
        { length: below(LONGEST_ID + 1) },
        () => ID_CHARACTERS[below(ID_CHARACTERS.length)],
      ).join(''),
    );
    const expected = texts.map(
      (text) =>
        !text.startsWith('-') && text.split('.').every((part) => part !== ''),
    );

    // Act
    const result = texts.map((text) =>
      sut(`- [ ] **${text}** Title`).some(({ id }) => id === text),
    );

    // Assert
    expect(new Set(expected).size).toBe(2);
    expect(result).toEqual(expected);
  });

  it('Given an item with every field and one with none, When the backlog is read, Then each has its own', () => {
    // Arrange
    const sut = readItems;
    const text = textOf(
      '- [ ] **F-1** All',
      '  - covers: BKL-1',
      '  - size: M',
      '  - deps: F-2',
      '  - engine: craft',
      '  - Evidence: tests: each one passes',
      '- [ ] **F-2** None',
      '',
      '- [ ] **F-3** Another',
      '  - size: S',
    );

    // Act
    const [all, none] = sut(text);

    // Assert
    expect(all).toEqual({
      id: 'F-1',
      done: false,
      title: 'All',
      deps: ['F-2'],
      size: 'M',
      engine: 'craft',
      doneCheck: 'tests: each one passes',
    });
    expect(none).toEqual({ id: 'F-2', done: false, title: 'None', deps: [] });
  });

  it.each([
    ['none', []],
    ['F-2, F-3', ['F-2', 'F-3']],
    ['31.11, 31.12', ['31.11', '31.12']],
  ])(
    'Given the dependencies %s, When the backlog is read, Then they are %j',
    (value, deps) => {
      // Arrange
      const sut = readItems;

      // Act
      const [item] = sut(textOf('- [ ] **F-1** First', `  - deps: ${value}`));

      // Assert
      expect(item?.deps).toEqual(deps);
    },
  );

  it('Given fields written twice, When the backlog is read, Then the last ones count', () => {
    // Arrange
    const sut = readItems;
    const text = textOf(
      '- [ ] **F-1** First',
      '  - size: S',
      '  - deps: F-2',
      '  - engine: craft',
      '  - Evidence: first',
      '  - size: L',
      '  - deps: F-3',
      '  - engine: plain',
      '  - Evidence: last',
    );

    // Act
    const items = sut(text);

    // Assert
    expect(items).toMatchObject([
      { size: 'L', deps: ['F-3'], engine: 'plain', doneCheck: 'last' },
    ]);
  });

  it('Given a faulty item line with fields, When the backlog is read, Then they do not reach the item before it', () => {
    // Arrange
    const sut = readItems;
    const text = textOf(
      '- [ ] **F-1** First',
      '  - size: S',
      '- [ ] F-2 No bold id',
      '  - size: L',
    );

    // Act
    const items = sut(text);

    // Assert
    expect(items).toMatchObject([{ id: 'F-1', size: 'S' }]);
  });
});

describe('findFaults', () => {
  it('Given faulty lines among sound ones, When the faults are sought, Then each faulty line is named and no other', () => {
    // Arrange
    const sut = findFaults;
    const text = textOf(
      '# Backlog',
      '- An item is one line: `- [ ] **<id>** <title>`',
      '- [link](docs/x.md)',
      '- [ ] **F-1** Sound',
      '  - covers: anything',
      '  - size: S',
      '  - deps: none',
      '  - engine: craft',
      '  - Not here: - size: XL - deps: F-98 - engine: Craft',
      '- [x] **F-2** Sound too ([design](docs/x.md))',
      '  - size: M',
      '  - deps: F-1, F-20',
      '  - engine: plain',
      '- [ ] F-3 No bold id',
      '- [ ] **F-4**',
      '- [X] **F-5** Capital',
      '- [~] **F-6** Tilde',
      '- [] **F-7** Empty',
      '  - [ ] **F-8** Indented',
      '- [ ] **F 9** Space in the id',
      '- [ ] **-10** Dash first',
      '- [ ] **F-11** Windows line end\r',
      '- [ ] **F-1** Again',
      '  - size: XL',
      '  - deps: F-98, F-1, F-99',
      '  - engine: Craft',
      '- [ ] **F-20** Lower in the file',
      '  - size: L',
      '  - deps: F-1 F-2',
      '- [ ] **F-21** Empty dependencies',
      '  - deps:',
      '- [ ] **F-12** ',
      '- [ ] **F-13**Glued title',
      '- [ ]**F-14** Glued id',
      '- size: XL',
      '  - deps: none, F-99',
      '- [ ] **31.12** Dot in the id',
      '  - deps: 31',
      '- [ ] **F-22** Depends on a dotted id',
      '  - deps: 31.12',
      '- [ ] **.31** Dot first',
      '- [ ] **31.** Dot last',
      '- [ ] **31..12** Two dots in a row',
    );

    // Act
    const faults = sut(text);

    // Assert
    expect(faults).toEqual([
      { line: 14, reason: 'not an item line: - [ ] F-3 No bold id' },
      { line: 15, reason: 'not an item line: - [ ] **F-4**' },
      { line: 16, reason: 'not an item line: - [X] **F-5** Capital' },
      { line: 17, reason: 'not an item line: - [~] **F-6** Tilde' },
      { line: 18, reason: 'not an item line: - [] **F-7** Empty' },
      { line: 19, reason: 'not an item line:   - [ ] **F-8** Indented' },
      { line: 20, reason: 'not an item line: - [ ] **F 9** Space in the id' },
      { line: 21, reason: 'not an item line: - [ ] **-10** Dash first' },
      {
        line: 22,
        reason: 'not an item line: - [ ] **F-11** Windows line end\r',
      },
      { line: 23, reason: 'duplicate id: F-1' },
      { line: 24, reason: 'unknown size: XL' },
      { line: 25, reason: 'unknown dependency: F-98' },
      { line: 25, reason: 'unknown dependency: F-99' },
      { line: 26, reason: 'unknown engine: Craft' },
      { line: 29, reason: 'unknown dependency: F-1 F-2' },
      { line: 31, reason: 'unknown dependency: ' },
      { line: 32, reason: 'not an item line: - [ ] **F-12** ' },
      { line: 33, reason: 'not an item line: - [ ] **F-13**Glued title' },
      { line: 34, reason: 'not an item line: - [ ]**F-14** Glued id' },
      { line: 36, reason: 'unknown dependency: none' },
      { line: 36, reason: 'unknown dependency: F-99' },
      { line: 38, reason: 'unknown dependency: 31' },
      { line: 41, reason: 'not an item line: - [ ] **.31** Dot first' },
      { line: 42, reason: 'not an item line: - [ ] **31.** Dot last' },
      {
        line: 43,
        reason: 'not an item line: - [ ] **31..12** Two dots in a row',
      },
    ]);
  });

  it('Given the backlog of this repository, When the faults are sought, Then it has items and no fault', () => {
    // Arrange
    const sut = findFaults;
    const text = readFileSync(OWN_BACKLOG, 'utf8');

    // Act
    const faults = sut(text);

    // Assert
    expect(faults).toEqual([]);
    expect(readItems(text)).not.toEqual([]);
  });
});
