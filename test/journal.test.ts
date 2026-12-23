import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appendEvent,
  readJournal,
  readJournalSoFar,
  type Transition,
} from '../src/journal.ts';

const FIRST_INSTANT = '2026-12-21T09:30:00.000Z';
const CRAFT_LAUNCH: Transition = {
  kind: 'launch',
  path: '/work/toy',
  item: 'F-013',
  name: 'toy-F-013-1',
  prompt: '/craft:run --policy push=always --policy integrate=never F-013',
  flags: ['--policy', 'push=always', '--policy', 'integrate=never'],
  approvals: { push: 'always', integrate: 'never' },
  stateDir: '/runs/run-a1B2c3',
};
const SECOND_INSTANT = '2026-12-21T09:31:05.250Z';
const PLAIN_LAUNCH: Transition = {
  kind: 'launch',
  path: '/work/other',
  item: 'T-001',
  name: 'toy-T-001-1',
  prompt: 'Brief: é 😀\n\nProtocol:\n\treport when done\u2028',
  flags: [],
  approvals: {},
  stateDir: '/runs/run-d4E5f6',
};
const EARLIER_BYTES = 'earlier bytes\n';
const CRAFT_LAUNCH_LINE =
  '{"kind":"launch","path":"/work/toy","item":"F-013","name":"toy-F-013-1","prompt":"/craft:run --policy push=always --policy integrate=never F-013","flags":["--policy","push=always","--policy","integrate=never"],"approvals":{"push":"always","integrate":"never"},"stateDir":"/runs/run-a1B2c3","at":"2026-12-21T09:30:00.000Z"}\n';

describe('journal', () => {
  let dir: string;
  let journal: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'craftory-test-'));
    journal = join(dir, 'journal');
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  describe('appendEvent', () => {
    it('Given a journal with earlier bytes, When a launch is appended, Then only its stamped line is added', () => {
      // Arrange
      const sut = appendEvent;
      writeFileSync(journal, EARLIER_BYTES);
      vi.setSystemTime(FIRST_INSTANT);

      // Act
      sut(journal, CRAFT_LAUNCH);

      // Assert
      expect(readFileSync(journal, 'utf8')).toBe(
        EARLIER_BYTES + CRAFT_LAUNCH_LINE,
      );
    });

    it('Given a missing journal directory, When a launch is appended, Then it throws ENOENT', () => {
      // Arrange
      const sut = appendEvent;

      // Act / Assert
      expect(() => sut(join(dir, 'missing', 'journal'), CRAFT_LAUNCH)).toThrow(
        expect.objectContaining({ code: 'ENOENT' }),
      );
    });
  });

  describe('readJournal', () => {
    it.each([
      {
        name: 'a craft launch',
        appends: [{ at: FIRST_INSTANT, transition: CRAFT_LAUNCH }],
      },
      {
        name: 'a plain launch with a multi-line non-ASCII prompt',
        appends: [{ at: FIRST_INSTANT, transition: PLAIN_LAUNCH }],
      },
      {
        name: 'two launches',
        appends: [
          { at: FIRST_INSTANT, transition: CRAFT_LAUNCH },
          { at: SECOND_INSTANT, transition: PLAIN_LAUNCH },
        ],
      },
    ])(
      'Given $name appended, When the journal is read, Then it returns the events in append order',
      ({ appends }) => {
        // Arrange
        const sut = readJournal;
        for (const { at, transition } of appends) {
          vi.setSystemTime(at);
          appendEvent(journal, transition);
        }
        const expected = appends.map(({ at, transition }) => ({
          ...transition,
          at,
        }));

        // Act
        const result = sut(journal);

        // Assert
        expect(result).toEqual(expected);
      },
    );

    it('Given a missing journal, When it is read, Then it throws ENOENT', () => {
      // Arrange
      const sut = readJournal;

      // Act / Assert
      expect(() => sut(journal)).toThrow(
        expect.objectContaining({ code: 'ENOENT' }),
      );
    });
  });

  describe('readJournalSoFar', () => {
    it('Given a missing journal, When it is read so far, Then it holds no event', () => {
      // Arrange
      const sut = readJournalSoFar;

      // Act
      const result = sut(journal);

      // Assert
      expect(result).toEqual([]);
    });

    it('Given a journal with a launch, When it is read so far, Then it holds that launch', () => {
      // Arrange
      const sut = readJournalSoFar;
      vi.setSystemTime(FIRST_INSTANT);
      appendEvent(journal, CRAFT_LAUNCH);

      // Act
      const result = sut(journal);

      // Assert
      expect(result).toEqual([{ ...CRAFT_LAUNCH, at: FIRST_INSTANT }]);
    });
  });
});
