import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Ask } from '../src/asks.ts';
import type { RecordedEvent } from '../src/recorder.ts';
import type { ListedSession } from '../src/session-host.ts';
import { sessionStateOf } from '../src/session-state.ts';

const MANUAL = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB2',
  'events-manual.jsonl',
);
// This probe wrote the time of an event as `ms`.
const RECORDED: readonly RecordedEvent[] = readFileSync(MANUAL, 'utf8')
  .trimEnd()
  .split('\n')
  .map((line) => JSON.parse(line))
  .map(({ ms, payload }) => ({ at: new Date(ms).toISOString(), payload }));
const upTo = (name: string): readonly RecordedEvent[] => {
  const index = RECORDED.findIndex(
    ({ payload }) => payload.hook_event_name === name,
  );
  if (index === -1) throw new Error(`no recorded event is ${name}`);
  return RECORDED.slice(0, index + 1);
};
const built = (
  at: string,
  name: string,
  fields: Readonly<Record<string, unknown>> = {},
): RecordedEvent => ({ at, payload: { hook_event_name: name, ...fields } });

const FIRST_AT = '2026-12-20T23:23:51.965Z';
const STOP_AT = '2026-12-20T23:24:46.101Z';
const SUBAGENT_STOP_AT = '2026-12-20T23:24:47.047Z';
const END_AT = '2026-12-20T23:26:45.180Z';
const LATER = '2026-12-20T23:27:00.000Z';
const LATEST = '2026-12-20T23:28:00.000Z';
const ASKS: readonly Ask[] = [
  { ask: 'question', since: '2026-12-20T23:23:55.117Z' },
  { ask: 'permission', since: '2026-12-20T23:24:29.833Z' },
];
const alive = (fields: Partial<ListedSession>): ListedSession => ({
  pid: 4343,
  ...fields,
});

describe('sessionStateOf', () => {
  it.each([
    {
      given: 'a session that waits, with two pending asks',
      listed: alive({ status: 'waiting', waitingFor: 'input needed' }),
      asks: ASKS,
      expected: {
        state: 'waiting (input needed)',
        since: '2026-12-20T23:23:55.117Z',
      },
    },
    {
      given: 'a session that waits, with no ask in the journal',
      listed: alive({ status: 'waiting', waitingFor: 'input needed' }),
      expected: { state: 'waiting (input needed)', since: undefined },
    },
    {
      given: 'a session that waits for nothing named',
      listed: alive({ status: 'waiting' }),
      expected: { state: 'waiting', since: undefined },
    },
    {
      given: 'a prompt with control characters',
      listed: alive({ status: 'waiting', waitingFor: 'a\u001b[2Jb' }),
      expected: { state: 'waiting (a [2Jb)', since: undefined },
    },
    {
      given: 'a busy session in its first turn',
      listed: alive({ status: 'busy' }),
      events: upTo('PostToolBatch'),
      expected: { state: 'busy', since: FIRST_AT },
    },
    {
      given: 'a busy session that began a turn after another one',
      listed: alive({ status: 'busy' }),
      events: [
        ...upTo('SubagentStop'),
        built(LATER, 'UserPromptSubmit'),
        built(LATEST, 'PreToolUse'),
      ],
      expected: { state: 'busy', since: LATER },
    },
    {
      given: 'a busy session that was closed, then opened again',
      listed: alive({ status: 'busy' }),
      events: [...RECORDED, built(LATER, 'UserPromptSubmit')],
      expected: { state: 'busy', since: LATER },
    },
    {
      given: 'a busy session whose last event ended a turn',
      listed: alive({ status: 'busy' }),
      events: upTo('Stop'),
      expected: { state: 'busy', since: undefined },
    },
    {
      given: 'an idle session after the end of a sub-agent',
      listed: alive({ status: 'idle' }),
      events: upTo('SubagentStop'),
      expected: { state: 'idle', since: STOP_AT },
    },
    {
      given: 'an idle session that was closed',
      listed: alive({ status: 'idle' }),
      events: RECORDED,
      expected: { state: 'idle', since: END_AT },
    },
    {
      given: 'an idle session whose last event ended no turn',
      listed: alive({ status: 'idle' }),
      events: upTo('UserPromptSubmit'),
      expected: { state: 'idle', since: undefined },
    },
    {
      given: 'an idle session with no event',
      listed: alive({ status: 'idle' }),
      events: [],
      expected: { state: 'idle', since: undefined },
    },
    {
      given: 'a session with a process and no status',
      listed: alive({}),
      expected: { state: 'alive', since: undefined },
    },
    {
      given: 'a word nobody knows',
      listed: alive({ status: 'napping\u001b[2J' }),
      expected: { state: 'napping [2J', since: undefined },
    },
    {
      given: 'a session that failed',
      listed: { status: 'idle', state: 'failed' },
      events: upTo('SubagentStop'),
      expected: { state: 'dead', since: SUBAGENT_STOP_AT },
    },
    {
      given: 'a session that failed, with no event',
      listed: { state: 'failed' },
      events: [],
      expected: { state: 'dead', since: undefined },
    },
    {
      given: 'a session that has no process and has not ended',
      listed: { status: 'idle', state: 'blocked' },
      events: upTo('SubagentStop'),
      expected: { state: 'unknown', since: undefined },
    },
    {
      given: 'a session that the listing does not show',
      listed: undefined,
      expected: { state: 'unknown', since: undefined },
    },
  ])(
    'Given $given, When its state is read, Then it is $expected.state since $expected.since',
    ({ listed, events = RECORDED, asks = [], expected }) => {
      // Arrange
      const sut = sessionStateOf;

      // Act
      const result = sut(listed, { events, asks });

      // Assert
      expect(result).toEqual(expected);
    },
  );
});
