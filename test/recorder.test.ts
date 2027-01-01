import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  eventsOf,
  readEvents,
  recordEvent,
  transcriptOf,
} from '../src/recorder.ts';

const INSTANT = '2026-12-21T09:30:00.000Z';
const EARLIER_BYTES = 'earlier bytes\n';
const STOP_PAYLOAD = '{"session_id":"s-1","hook_event_name":"Stop"}';
const SPREAD_STOP_PAYLOAD =
  '{\n  "session_id": "s-1",\n  "hook_event_name": "Stop"\n}';
const STOP_LINE =
  '{"at":"2026-12-21T09:30:00.000Z","payload":{"session_id":"s-1","hook_event_name":"Stop"}}\n';
const NOT_JSON = 'not json';
const WRITE_ONLY = 0o200;
const OWNER_READ_WRITE = 0o600;
const MISSING_HOME = 'the craftory home argument is missing';
const FIXTURES_DIR = join(import.meta.dirname, '..', 'docs', 'probes');
const MOVED_SESSION = '544e751c-0357-4aa0-aa41-db1a822f8ee5';
const DENIED_CALL = 'toolu_015BAQtSTLEMqFSC58LTL6et';
const DENIED_SESSION = '2a82b9d4-6349-41f1-a3dd-dd52d8273d70';

const fixturePayloads = (file: string): readonly unknown[] =>
  readFileSync(join(FIXTURES_DIR, file), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line).payload);

describe('recorder', () => {
  let home: string;
  let events: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
    events = join(home, 'events');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(INSTANT);
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(home, { recursive: true, force: true });
  });

  describe('recordEvent', () => {
    it('Given events with earlier bytes, When a payload is recorded, Then only its stamped line is added', () => {
      // Arrange
      const sut = recordEvent;
      writeFileSync(events, EARLIER_BYTES);

      // Act
      sut(home, STOP_PAYLOAD);

      // Assert
      expect(readFileSync(events, 'utf8')).toBe(EARLIER_BYTES + STOP_LINE);
    });

    it('Given events its owner can only write to, When a payload is recorded, Then its line is appended without reading the file', () => {
      // Arrange
      const sut = recordEvent;
      writeFileSync(events, EARLIER_BYTES);
      chmodSync(events, WRITE_ONLY);

      // Act
      sut(home, STOP_PAYLOAD);

      // Assert
      chmodSync(events, OWNER_READ_WRITE);
      expect(readFileSync(events, 'utf8')).toBe(EARLIER_BYTES + STOP_LINE);
    });

    it('Given a payload spread over several lines, When it is recorded, Then it is one line', () => {
      // Arrange
      const sut = recordEvent;

      // Act
      sut(home, SPREAD_STOP_PAYLOAD);

      // Assert
      expect(readFileSync(events, 'utf8')).toBe(STOP_LINE);
    });

    it.each([
      { name: 'no home', absentHome: undefined },
      { name: 'an empty home', absentHome: '' },
    ])(
      'Given $name, When stdin that is not JSON is recorded, Then it throws an error naming the home argument',
      ({ absentHome }) => {
        // Arrange
        const sut = recordEvent;

        // Act / Assert
        expect(() => sut(absentHome, NOT_JSON)).toThrow(
          new Error(MISSING_HOME),
        );
      },
    );

    it('Given a missing home, When a payload is recorded, Then it throws ENOENT', () => {
      // Arrange
      const sut = recordEvent;

      // Act / Assert
      expect(() => sut(join(home, 'missing'), STOP_PAYLOAD)).toThrow(
        expect.objectContaining({ code: 'ENOENT' }),
      );
    });

    it('Given a payload that is not JSON, When it is recorded, Then it throws and nothing is written', () => {
      // Arrange
      const sut = recordEvent;

      // Act / Assert
      expect(() => sut(home, NOT_JSON)).toThrow(SyntaxError);
      expect(lstatSync(events, { throwIfNoEntry: false })).toBeUndefined();
    });
  });

  describe('readEvents', () => {
    it.each([
      {
        name: 'the manual session',
        file: 'PB2/events-manual.jsonl',
        count: 25,
      },
      { name: 'the auto session', file: 'PB2/events-auto.jsonl', count: 23 },
    ])(
      'Given every payload of $name recorded in order, When the events are read, Then they hold each payload in order, stamped',
      ({ file, count }) => {
        // Arrange
        const sut = readEvents;
        const payloads = fixturePayloads(file);
        for (const payload of payloads)
          recordEvent(home, JSON.stringify(payload));

        // Act
        const result = sut(home);

        // Assert
        expect(result).toHaveLength(count);
        expect(result).toEqual(
          payloads.map((payload) => ({ at: INSTANT, payload })),
        );
      },
    );

    it('Given no recorded event, When the events are read, Then there is none', () => {
      // Arrange
      const sut = readEvents;

      // Act
      const result = sut(home);

      // Assert
      expect(result).toEqual([]);
    });

    it('Given events that are a directory, When they are read, Then the error goes on', () => {
      // Arrange
      const sut = readEvents;
      mkdirSync(events);

      // Act / Assert
      expect(() => sut(home)).toThrow(
        expect.objectContaining({ code: 'EISDIR' }),
      );
    });

    describe('in two files', () => {
      const LATER = '2026-12-21T09:30:01.000Z';
      const LATEST = '2026-12-21T09:30:02.000Z';
      const eventAt = (at: string) => ({ at, payload: { session_id: 's-1' } });
      const write = (name: string, ...ats: readonly string[]): void =>
        writeFileSync(
          join(home, name),
          ats.map((at) => `${JSON.stringify(eventAt(at))}\n`).join(''),
        );

      it.each([
        {
          given: 'older events and newer ones',
          older: [INSTANT],
          live: [LATER],
          expected: [INSTANT, LATER],
        },
        {
          given: 'older events and no newer one',
          older: [INSTANT, LATER],
          live: [],
          expected: [INSTANT, LATER],
        },
        {
          given: 'a line that is in both files',
          older: [INSTANT, LATER],
          live: [LATER, LATEST],
          expected: [INSTANT, LATER, LATEST],
        },
        {
          given: 'an old line written after a newer one',
          older: [],
          live: [LATER, LATEST, INSTANT],
          expected: [INSTANT, LATER, LATEST],
        },
      ])(
        'Given $given, When the events are read, Then each one is there once, in the order of their time',
        ({ older, live, expected }) => {
          // Arrange
          const sut = readEvents;
          write('events.1798795800000.4343', ...older);
          write('events', ...live);

          // Act
          const result = sut(home);

          // Assert
          expect(result).toEqual(expected.map(eventAt));
        },
      );

      it.each([
        'events-copy',
        'events.bak',
        'events.1.bak',
        'events..5',
        'old-events.1.5',
        'events-1.5',
      ])(
        'Given a file named %s, that no cut made, When the events are read, Then it is not read',
        (name) => {
          // Arrange
          const sut = readEvents;
          write('events', INSTANT);
          write(name, LATER);

          // Act
          const result = sut(home);

          // Assert
          expect(result).toEqual([eventAt(INSTANT)]);
        },
      );

      it('Given a line that is not JSON in the older file, When the events are read, Then it throws and names the events file, not the line', () => {
        // Arrange
        const sut = readEvents;
        writeFileSync(`${events}.1798795800000.4343`, '{"said": SECRET}\n');

        // Act / Assert
        expect(() => sut(home)).toThrow(
          new Error(`a line of ${events} is not JSON`),
        );
      });
    });
  });

  describe('eventsOf', () => {
    it('Given the events of two sessions, When the events of one are read, Then only its events are given, in order', () => {
      // Arrange
      const sut = eventsOf;
      const first = { session_id: 's-1', hook_event_name: 'PreToolUse' };
      const other = { session_id: 's-2', hook_event_name: 'Stop' };
      const last = { session_id: 's-1', hook_event_name: 'Stop' };
      for (const payload of [first, other, last])
        recordEvent(home, JSON.stringify(payload));

      // Act
      const result = sut(home, 's-1');

      // Assert
      expect(result).toEqual([
        { at: INSTANT, payload: first },
        { at: INSTANT, payload: last },
      ]);
    });

    it('Given a session with a call that a guard denied, When its events are read, Then that call has its event before the tool and its batch, and the events after it are there', () => {
      // Arrange
      const sut = eventsOf;
      for (const payload of fixturePayloads('PB14/events-a.jsonl'))
        recordEvent(home, JSON.stringify(payload));

      // Act
      const result = sut(home, DENIED_SESSION);

      // Assert
      const names = result
        .filter(({ payload }) => JSON.stringify(payload).includes(DENIED_CALL))
        .map(({ payload }) => payload.hook_event_name);
      expect(names).toEqual(['PreToolUse', 'PostToolBatch']);
      expect(result).toHaveLength(32);
    });

    it('Given no recorded event, When the events of a session are read, Then there is none', () => {
      // Arrange
      const sut = eventsOf;

      // Act
      const result = sut(home, 's-1');

      // Assert
      expect(result).toEqual([]);
    });

    it('Given a line that is not JSON, When the events of a session are read, Then it throws and names the file, not the line', () => {
      // Arrange
      const sut = eventsOf;
      writeFileSync(events, '{"said": SECRET}\n');

      // Act / Assert
      expect(() => sut(home, 's-1')).toThrow(
        new Error(`a line of ${events} is not JSON`),
      );
    });
  });

  describe('transcriptOf', () => {
    beforeEach(() => {
      for (const session of ['s-1', 's-2'])
        recordEvent(
          home,
          JSON.stringify({
            session_id: session,
            transcript_path: `/transcripts/${session}.jsonl`,
          }),
        );
    });

    it('Given the events of two sessions, When the transcript of the second is asked, Then its own path is given', () => {
      // Arrange
      const sut = transcriptOf;

      // Act
      const result = sut(home, 's-2');

      // Assert
      expect(result).toBe('/transcripts/s-2.jsonl');
    });

    it('Given a session that entered a worktree, When its transcript is asked, Then the path it moved to is given', () => {
      // Arrange
      const sut = transcriptOf;
      for (const payload of fixturePayloads('PB2/events-auto.jsonl'))
        recordEvent(home, JSON.stringify(payload));

      // Act
      const result = sut(home, MOVED_SESSION);

      // Assert
      expect(result).toContain(
        `--claude-worktrees-colour-probe/${MOVED_SESSION}.jsonl`,
      );
    });

    it('Given the events of other sessions, When the transcript of a session with none is asked, Then there is none', () => {
      // Arrange
      const sut = transcriptOf;

      // Act
      const result = sut(home, 's-3');

      // Assert
      expect(result).toBeUndefined();
    });
  });
});
