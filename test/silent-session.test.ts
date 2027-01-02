import { utimesSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JournalEvent, Transition } from '../src/journal.ts';
import { recordEvent } from '../src/recorder.ts';
import type { Project } from '../src/registry.ts';
import { start } from '../src/start.ts';
import { statusView } from '../src/status-view.ts';
import { calls } from './claude.ts';
import {
  nextPolls,
  openScene,
  POLL_MS,
  PULL_REQUEST,
  promptOf,
  type Scene,
  toEnd,
} from './scene.ts';
import { stateDirIn, writeStatus, writeTranscript } from './session.ts';

const ITEM = 'T-001';
const BACKLOG = `- [ ] **${ITEM}** Item\n  - deps: none\n`;
// The stub does not know this mode: it lists its session as busy.
const BUSY = 'alive';
// The stub gives this id to the session of each launch.
const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const FLAGGED =
  'toy-T-001-1 gives no sign of work: it is stuck or in a long call, claude attach 92888960 opens it';
const TOOK_OVER = 'a newer craftory start took over toy';
const MINUTE_MS = 60_000;
const STALL_MS = 300_000;
const LOOK_MS = 5000;

describe('a session at work that gives no sign', () => {
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  const open = (mode = BUSY): void => {
    scene = openScene(mode, 'MERGED', BACKLOG);
  };
  // The test moves the clock: `toEnd` would move it too.
  const launched = async (
    sut: typeof start,
    settings: Partial<Project> = {},
  ) => {
    const project = { ...scene.run.project, ...settings };
    const started = sut({ ...scene.run, project });
    started.catch(() => undefined);
    await nextPolls(0);
    return { end: () => toEnd(started) };
  };
  const launch = (): readonly string[] =>
    calls(scene.root)
      .map(({ args }) => args)
      .find((args) => args.at(-1) === promptOf(ITEM)) ?? [];
  const now = (): string => new Date().toISOString();
  const wait = (elapsedMs: number): void => {
    vi.setSystemTime(Date.now() + elapsedMs);
  };
  // The next look comes this long after now.
  const lookAfter = async (delayMs: number): Promise<void> => {
    wait(delayMs - LOOK_MS);
    await nextPolls(LOOK_MS / POLL_MS);
  };
  // The time of a file is real: the clock of the test does not set it.
  const grow = (): string => {
    const transcript = writeTranscript(stateDirIn(launch()));
    utimesSync(transcript, new Date(), new Date());
    return transcript;
  };
  const record = (transcript: string, payload: object = {}): void =>
    recordEvent(
      scene.home,
      JSON.stringify({
        session_id: FULL_ID,
        transcript_path: transcript,
        hook_event_name: 'PreToolUse',
        tool_name: 'Bash',
        ...payload,
      }),
    );
  const transcriptFile = (): string =>
    join(stateDirIn(launch()), 'transcript.jsonl');
  const flags = (): readonly JournalEvent[] =>
    scene.journal().filter(({ kind }) => kind === 'silent');
  const flagOf = (since: string): object => ({
    kind: 'silent',
    path: scene.path,
    fullId: FULL_ID,
    since,
    at: expect.any(String),
  });
  const toldFlags = () => scene.printed().filter((line) => line === FLAGGED);
  const view = (): readonly string[] =>
    statusView({
      claude: scene.run.claude,
      home: scene.home,
      project: scene.run.project,
    });
  // What claude was asked, but for the listings.
  const asked = () =>
    calls(scene.root)
      .filter(({ args }) => args[0] !== 'agents')
      .map(({ args }) => args.at(-1));
  const finish = (): void =>
    writeStatus(launch(), `FINISHED ${PULL_REQUEST}\n`);

  it('Given a session at work whose last event is a tool call, When the stall delay is over, Then it is flagged once', async () => {
    // Arrange
    const sut = start;
    open();
    const { end } = await launched(sut);
    record(grow());
    const since = now();
    const { length } = scene.journal();
    const printed = [...scene.printed()];

    // Act
    await lookAfter(STALL_MS);
    const atDelay = scene.journal().slice(length);
    await lookAfter(LOOK_MS);
    await lookAfter(STALL_MS);

    // Assert
    expect(atDelay).toEqual([flagOf(since)]);
    expect(scene.journal().slice(length)).toEqual(atDelay);
    expect(scene.printed()).toEqual([...printed, FLAGGED]);
    expect(view()).toContain(`  silence: ${FLAGGED}`);
    expect(asked()).toEqual([promptOf(ITEM)]);
    finish();
    expect(await end()).toBe('ended');
  });

  it('Given a session at work whose last event is a tool call, When the stall delay is not over, Then nothing is journaled, printed or asked of claude', async () => {
    // Arrange
    const sut = start;
    open();
    const { end } = await launched(sut);
    record(grow());
    const [journaled, printed] = [scene.journal(), [...scene.printed()]];

    // Act
    await lookAfter(STALL_MS - 1);

    // Assert
    expect(scene.journal()).toEqual(journaled);
    expect(scene.printed()).toEqual(printed);
    expect(asked()).toEqual([promptOf(ITEM)]);
    finish();
    expect(await end()).toBe('ended');
  });

  it('Given a project whose stall delay is one minute, When a session at work gives no sign, Then it is flagged at one minute and not before', async () => {
    // Arrange
    const sut = start;
    open();
    const { end } = await launched(sut, { stallDelay: 1 });
    record(grow());

    // Act
    await lookAfter(MINUTE_MS - 1);
    const before = flags().length;
    await lookAfter(LOOK_MS);

    // Assert
    expect([before, flags().length]).toEqual([0, 1]);
    finish();
    expect(await end()).toBe('ended');
  });

  it.each([
    {
      given: 'an event comes, and its transcript does not grow',
      sign: () => record(transcriptFile()),
    },
    {
      given: 'an event of a sub-agent comes',
      sign: () => record(transcriptFile(), { agent_id: 'a1' }),
    },
    { given: 'the transcript grows, and no event comes', sign: () => grow() },
  ])(
    'Given a session at work, When $given within the stall delay, Then it is flagged from that sign and not before',
    async ({ sign }) => {
      // Arrange
      const sut = start;
      open();
      const { end } = await launched(sut);
      record(grow());
      wait(MINUTE_MS);
      sign();
      const since = now();

      // Act
      await lookAfter(STALL_MS - 1);
      const before = flags();
      await lookAfter(LOOK_MS);

      // Assert
      expect(before).toEqual([]);
      expect(flags()).toEqual([flagOf(since)]);
      finish();
      expect(await end()).toBe('ended');
    },
  );

  it('Given a session that was flagged, When it goes on and then gives no sign again, Then the second silence is flagged too', async () => {
    // Arrange
    const sut = start;
    open();
    const { end } = await launched(sut);
    record(grow());
    const first = now();
    await lookAfter(STALL_MS);
    record(grow());
    const second = now();

    // Act
    await lookAfter(LOOK_MS);
    const between = view();
    await lookAfter(STALL_MS);

    // Assert
    expect(between).not.toContain(`  silence: ${FLAGGED}`);
    expect(flags()).toEqual([flagOf(first), flagOf(second)]);
    expect(toldFlags()).toHaveLength(2);
    finish();
    expect(await end()).toBe('ended');
  });

  it('Given a session that was flagged, When craftory is started again during the same silence, Then it is printed by the new start and not journaled again', async () => {
    // Arrange
    const sut = start;
    open();
    const first = await launched(sut);
    record(grow());
    await lookAfter(STALL_MS);

    // Act
    const { end } = await launched(sut);
    await lookAfter(LOOK_MS);
    await lookAfter(LOOK_MS);

    // Assert
    expect(flags()).toHaveLength(1);
    expect(toldFlags()).toHaveLength(2);
    expect(await first.end()).toBe(TOOK_OVER);
    finish();
    expect(await end()).toBe('ended');
  });

  it('Given a silence that began before craftory was started again, When the stall delay is over, Then it is flagged from the same sign', async () => {
    // Arrange
    const sut = start;
    open();
    await launched(sut);
    record(grow());
    const since = now();
    wait(STALL_MS - LOOK_MS - 1);

    // Act
    const { end } = await launched(sut);
    await lookAfter(LOOK_MS);
    const before = flags().length;
    await lookAfter(LOOK_MS);

    // Assert
    expect(before).toBe(0);
    expect(flags()).toEqual([flagOf(since)]);
    finish();
    expect(await end()).toBe('ended');
  });

  it('Given a session at work whose transcript is not there, When the stall delay is over, Then it is flagged from its last event', async () => {
    // Arrange
    const sut = start;
    open();
    const { end } = await launched(sut);
    record(join(scene.root, 'none.jsonl'));
    const since = now();

    // Act
    await lookAfter(STALL_MS);

    // Assert
    expect(flags()).toEqual([flagOf(since)]);
    finish();
    expect(await end()).toBe('ended');
  });

  it.each(['idle', 'restarted', 'waiting: sandbox request'])(
    'Given a session whose listing reads "%s", When it gives no sign for the stall delay, Then it is not flagged',
    async (mode) => {
      // Arrange
      const sut = start;
      open(mode);
      const { end } = await launched(sut);
      record(grow());

      // Act
      await lookAfter(STALL_MS);

      // Assert
      expect(flags()).toEqual([]);
      expect(toldFlags()).toEqual([]);
      finish();
      expect(await end()).toBe('ended');
    },
  );

  it('Given a session at work with no recorded event, When the stall delay is over, Then it is not flagged', async () => {
    // Arrange
    const sut = start;
    open();
    const { end } = await launched(sut);

    // Act
    await lookAfter(STALL_MS);

    // Assert
    expect(flags()).toEqual([]);
    // The end of a run reads the transcript that an event names.
    record(grow());
    finish();
    expect(await end()).toBe('ended');
  });

  it.each([
    {
      given: 'the run is cut',
      line: (path: string): Transition => ({
        kind: 'blocked',
        path,
        item: ITEM,
        reason: 'cut',
      }),
      expected: 'T-001 is blocked: cut',
    },
    {
      given: 'a newer start comes',
      line: (path: string): Transition => ({
        kind: 'start',
        path,
        origin: 'cli',
      }),
      expected: TOOK_OVER,
    },
  ])(
    'Given a silence as long as the stall delay, When $given while claude lists the session, Then it is not flagged',
    async ({ line, expected }) => {
      // Arrange
      const sut = start;
      open();
      const { end } = await launched(sut);
      record(grow());
      scene.meanwhile('agents', line(scene.path));

      // Act
      await lookAfter(STALL_MS);
      const ended = await end();

      // Assert
      expect(flags()).toEqual([]);
      expect(toldFlags()).toEqual([]);
      expect(ended).toBe(expected);
    },
  );
});
