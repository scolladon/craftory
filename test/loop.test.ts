import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendEvent, readJournal } from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import type { Project } from '../src/registry.ts';
import { type Start, start } from '../src/start.ts';
import { NO_HOLD } from './caffeinate.ts';
import { calls, keepCheck, stubClaude } from './claude.ts';
import { breakGh, ghCalls, stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endProcess, startProcess } from './process.ts';
import { APPROVALS, CAPS, promptOf } from './scene.ts';
import { endTurn, writeElection, writeStatus } from './session.ts';

const POLL_MS = 1000;
const MERGE_POLL_MS = 60_000;
const ITEMS = [
  { id: 'T-001', deps: 'none' },
  { id: 'T-002', deps: 'none' },
  { id: 'T-003', deps: 'T-001' },
];
const OTHER_PULL_REQUEST = 'https://example.test/other/pull/1';
const CLOSED_REASON = 'the pull request is closed or not one of the project: ';
const FINISHED_KINDS = [
  'launch',
  'session',
  'status',
  'done',
  'stop',
  'settled',
  'run',
];
const ITEM_ORDER = 'craftory retry, accept, skip or park <item>';
const NEW_ITEM = '- [ ] **T-010** Found on the way\n  - deps: none\n';
const EVERY_ID = ITEMS.map(({ id }) => id);
const RED_TESTS = 'BLOCKED build: tests are red';
// The record is read back from JSON as it is.
const UNKNOWN_SETTING: Pick<Project, 'onBlocked'> = JSON.parse(
  '{"onBlocked":"wait"}',
);
const passedOver = (item: string, reason: string): string =>
  `toy goes on without ${item}, blocked: ${reason}\n  ends with: craftory skip or park ${item}, or craftory retry ${item} once craftory start has ended`;
const told = (state: string, reason: string, endedBy: string): string =>
  `toy is ${state}: ${reason}\n  ends with: ${endedBy}`;

const shortIdOf = (session: number): string => `aaaaaaa${session}`;
const fullIdOf = (session: number): string =>
  `${shortIdOf(session)}-5d0c-4b7e-9f43-0c7a3f1f5b11`;
const pullRequest = (session: number): string =>
  `https://example.test/toy/pull/${session}`;
const finished = (delivery: string): string => `FINISHED ${delivery}\n`;
const notMerged = (delivery: string): string =>
  `BLOCKED integrate: not merged ${delivery}\n`;
const backlogWith = (...ticked: readonly string[]): string =>
  ITEMS.map(
    ({ id, deps }) =>
      `- [${ticked.includes(id) ? 'x' : ' '}] **${id}** Item\n  - deps: ${deps}\n`,
  ).join('');

describe('the loop', () => {
  let root: string;
  let home: string;
  let author: string;
  let run: Start;

  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const callsOf = (command: string) =>
    calls(root).filter(({ args }) => args[0] === command);
  const launchArgs = (session: number) =>
    callsOf('--bg')[session - 1]?.args ?? [];
  const prompts = () => callsOf('--bg').map(({ args }) => args.at(-1));
  const stateDirs = () =>
    journal().flatMap((event) =>
      event.kind === 'launch' ? [event.stateDir] : [],
    );
  const states = () =>
    journal().flatMap((event) => (event.kind === 'state' ? [event] : []));
  const pause = () =>
    appendEvent(join(home, 'journal'), {
      kind: 'pause',
      origin: 'cli',
      path: run.project.path,
    });
  const answerAs = (session: number) =>
    stubClaude(root, 'ok', fullIdOf(session));
  const publishTicked = (...ticked: readonly string[]) =>
    publish(author, 'BACKLOG.md', backlogWith(...ticked));
  const publishNew = (...ticked: readonly string[]) =>
    publish(author, 'BACKLOG.md', `${backlogWith(...ticked)}${NEW_ITEM}`);
  const backlogLines = () =>
    journal().flatMap((event) =>
      event.kind === 'backlog' ? [[event.appeared, event.ticked]] : [],
    );

  const launched = () => vi.advanceTimersByTimeAsync(0);
  const endSession = async (
    session: number,
    content: string,
  ): Promise<void> => {
    await launched();
    endTurn(launchArgs(session), fullIdOf(session));
    answerAs(session + 1);
    writeStatus(launchArgs(session), content);
    await vi.advanceTimersByTimeAsync(POLL_MS);
  };
  const finish = (session: number, state: string): Promise<void> => {
    stubGh(root, { state, url: pullRequest(session) });
    return endSession(session, finished(pullRequest(session)));
  };
  const decide = async (state: string): Promise<void> => {
    stubGh(root, { state, url: pullRequest(1) });
    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
  };

  const goingOn = (): Start => ({
    ...run,
    project: { ...run.project, onBlocked: 'next' },
  });
  const skip = (item: string) =>
    appendEvent(join(home, 'journal'), {
      kind: 'skip',
      origin: 'cli',
      path: run.project.path,
      item,
    });
  const passedOverLines = () =>
    vi
      .mocked(console.log)
      .mock.calls.flat()
      .filter((line) => String(line).includes('goes on without'));

  const cutByGh = async (): Promise<void> => {
    const cut = expect(start(run)).rejects.toThrow('Command failed');
    await finish(1, 'OPEN');
    breakGh(root);
    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
    await cut;
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    keepCheck(home);
    author = createAuthor(root, 'main');
    publishTicked();
    const path = join(root, 'toy');
    git(root, 'clone', remoteIn(root), path);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.spyOn(console, 'log').mockReturnValue();
    run = {
      ...NO_HOLD,
      claude: answerAs(1),
      gh: stubGh(root),
      home,
      project: {
        name: 'toy',
        path,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: APPROVALS,
        caps: CAPS,
      },
      item: undefined,
    };
    for (const { id } of ITEMS)
      appendEvent(join(home, 'journal'), {
        kind: 'accept',
        path,
        item: id,
        origin: 'cli',
      });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given three accepted items and a first run that elects the third, When each pull request is merged, Then each item is built once in a session of its own, the elected one second', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
    await launched();
    writeElection(launchArgs(1), 'It is unblocked.\n', '/craft:run T-003\n');
    publishTicked('T-001');
    await finish(1, 'MERGED');
    publishTicked('T-001', 'T-003');
    await finish(2, 'MERGED');
    publishTicked('T-001', 'T-002', 'T-003');
    await finish(3, 'MERGED');
    await ended;

    // Assert
    expect(prompts()).toEqual([
      promptOf('T-001'),
      promptOf('T-003'),
      promptOf('T-002'),
    ]);
    expect(new Set(stateDirs()).size).toBe(3);
    expect(kinds()).toEqual([
      ...ITEMS.map(() => 'accept'),
      'start',
      'backlog',
      ...FINISHED_KINDS,
      'backlog',
      'cuts',
      'election',
      ...FINISHED_KINDS,
      'backlog',
      'cuts',
      ...FINISHED_KINDS,
      'backlog',
      'cuts',
      'state',
    ]);
    expect(journal()).toContainEqual(
      expect.objectContaining({ kind: 'election', item: 'T-003' }),
    );
    expect(calls(root).map(({ args }) => args[0])).toEqual(
      ITEMS.flatMap(() => ['--bg', 'agents', 'agents', 'stop']),
    );
    expect(callsOf('stop').map(({ args, cwd }) => ({ args, cwd }))).toEqual(
      [1, 2, 3].map((session) => ({
        args: ['stop', shortIdOf(session)],
        cwd: run.project.path,
      })),
    );
  });

  it.each([
    {
      state: 'CLOSED',
      end: 'finished with its url',
      content: finished(pullRequest(1)),
      delivery: pullRequest(1),
    },
    {
      state: 'MERGED',
      end: 'finished with the url of another project',
      content: finished(OTHER_PULL_REQUEST),
      delivery: OTHER_PULL_REQUEST,
    },
    {
      state: 'CLOSED',
      end: 'not merged with its url',
      content: notMerged(pullRequest(1)),
      delivery: pullRequest(1),
    },
    {
      state: 'MERGED',
      end: 'not merged with the url of another project',
      content: notMerged(OTHER_PULL_REQUEST),
      delivery: OTHER_PULL_REQUEST,
    },
    {
      state: 'MERGED',
      end: 'not merged with a branch',
      content: notMerged('feat/x'),
      delivery: 'feat/x',
    },
    {
      state: 'MERGED',
      end: 'not merged with a branch that holds a control character',
      content: notMerged('feat/x\u001b[2J'),
      delivery: 'feat/x [2J',
    },
  ])(
    'Given a pull request of the project that is $state, When the run ends as $end, Then start throws that the item is blocked and the next start waits for the owner',
    async ({ state, content, delivery }) => {
      // Arrange
      const sut = start;
      stubGh(root, { state, url: pullRequest(1) });

      // Act
      const refusal = expect(sut(run)).rejects.toThrow(
        `T-001 is blocked: ${CLOSED_REASON}${delivery}`,
      );
      await endSession(1, content);
      await refusal;
      await sut(run);

      // Assert
      expect(prompts()).toEqual([promptOf('T-001')]);
      expect(kinds()).not.toContain('done');
      expect(callsOf('stop')).toHaveLength(1);
      expect(states()).toEqual([
        expect.objectContaining({
          state: 'waiting',
          reason: `T-001 is blocked: ${CLOSED_REASON}${delivery}`,
        }),
      ]);
    },
  );

  it('Given a run that ended as finished and its pull request open, When the pull request is merged, Then the item is done and the item that depends on it is launched', async () => {
    // Arrange
    const sut = start;
    stubGh(root, { state: 'OPEN', url: pullRequest(1) });

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('T-003 is blocked');
    await endSession(1, finished(pullRequest(1)));
    publishTicked('T-001', 'T-002');
    await decide('MERGED');
    const kindsAfter = kinds().slice(ITEMS.length);
    await finish(2, 'CLOSED');
    await refusal;

    // Assert
    expect(kindsAfter).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'status',
      'awaiting-merge',
      'stop',
      'settled',
      'run',
      'state',
      'done',
      'backlog',
      'cuts',
      'launch',
      'session',
    ]);
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-003')]);
    expect(journal()).toContainEqual(
      expect.objectContaining({
        kind: 'awaiting-merge',
        path: run.project.path,
        item: 'T-001',
        url: pullRequest(1),
      }),
    );
    expect(console.log).toHaveBeenNthCalledWith(
      2,
      told(
        'waiting',
        `T-001 waits for the merge of ${pullRequest(1)}`,
        'the pull request merged or closed',
      ),
    );
    expect(callsOf('stop').map(({ args }) => args[1])).toEqual([
      shortIdOf(1),
      shortIdOf(2),
    ]);
  });

  it.each([
    { end: 'finished', content: finished(pullRequest(1)) },
    { end: 'not merged', content: notMerged(pullRequest(1)) },
  ])(
    'Given a run that ended as $end and its pull request open, When the pull request is closed, Then start throws that the item is blocked',
    async ({ content }) => {
      // Arrange
      const sut = start;
      stubGh(root, { state: 'OPEN', url: pullRequest(1) });

      // Act
      const refusal = expect(sut(run)).rejects.toThrow(
        `T-001 is blocked: ${CLOSED_REASON}${pullRequest(1)}`,
      );
      await endSession(1, content);
      await decide('CLOSED');
      await refusal;

      // Assert
      expect(kinds().slice(-7)).toEqual([
        'awaiting-merge',
        'stop',
        'settled',
        'run',
        'state',
        'blocked',
        'state',
      ]);
      expect(prompts()).toEqual([promptOf('T-001')]);
      expect(callsOf('stop')).toHaveLength(1);
    },
  );

  it('Given start waits for a merge, When time goes by, Then gh is asked again every 60 seconds', async () => {
    // Arrange
    const sut = start;
    const refusal = expect(sut(run)).rejects.toThrow('T-001 is blocked');
    await finish(1, 'OPEN');
    const asked = ghCalls(root).length;

    // Act / Assert
    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS - 1);
    expect(ghCalls(root)).toHaveLength(asked);
    await vi.advanceTimersByTimeAsync(1);
    expect(ghCalls(root)).toHaveLength(asked + 1);

    await decide('CLOSED');
    await refusal;
  });

  it('Given a wait that a failing gh cut, When start is asked again and the pull request is merged, Then the item is done at once and the next one is launched', async () => {
    // Arrange
    const sut = start;
    await cutByGh();
    const kindsBefore = kinds();
    stubGh(root, { state: 'MERGED', url: pullRequest(1) });

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('T-002 is blocked');
    await launched();
    const kindsAfter = kinds();
    await finish(2, 'CLOSED');
    await refusal;

    // Assert
    expect(kindsBefore.slice(-2)).toEqual(['run', 'state']);
    expect(kindsAfter.slice(kindsBefore.length)).toEqual([
      'start',
      'done',
      'cuts',
      'launch',
      'session',
    ]);
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
  });

  it('Given a wait that a failing gh cut, When start is asked again and the pull request is closed, Then the item is blocked and start waits for the owner', async () => {
    // Arrange
    const sut = start;
    await cutByGh();
    const kindsBefore = kinds();
    stubGh(root, { state: 'CLOSED', url: pullRequest(1) });

    // Act
    await sut(run);

    // Assert
    expect(kinds().slice(kindsBefore.length)).toEqual([
      'start',
      'blocked',
      'state',
    ]);
    expect(prompts()).toEqual([promptOf('T-001')]);
  });

  it.each([
    { standing: 'parked', order: { kind: 'park', origin: 'cli' } as const },
    { standing: 'skipped', order: { kind: 'skip', origin: 'cli' } as const },
  ])(
    'Given start waits for a merge, When the item is $standing, Then start goes on with the next ready item and gh is not asked again',
    async ({ order }) => {
      // Arrange
      const sut = start;
      const refusal = expect(sut(run)).rejects.toThrow('T-002 is blocked');
      await finish(1, 'OPEN');
      const asked = ghCalls(root).length;

      // Act
      appendEvent(join(home, 'journal'), {
        ...order,
        path: run.project.path,
        item: 'T-001',
      });
      await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
      const askedAfter = ghCalls(root).length;
      await finish(2, 'CLOSED');
      await refusal;

      // Assert
      expect(askedAfter).toBe(asked);
      expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
    },
  );

  it('Given two starts that wait for the same merge, When the pull request is merged, Then one launches the next item and the other throws that it is building', async () => {
    // Arrange
    const sut = start;
    const first = expect(sut(run)).rejects.toThrow(
      `an item is building: toy-T-002-2, no status in ${home}-runs/run-`,
    );
    await finish(1, 'OPEN');
    const second = expect(sut(run)).rejects.toThrow('T-002 is blocked');

    // Act
    await decide('MERGED');
    await first;
    await finish(2, 'CLOSED');
    await second;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
  });

  it('Given a start that waits for the exit of an ended session, When another start launches the next item, Then the first one throws that a newer one took over', async () => {
    // Arrange
    const sut = start;
    const session = startProcess();
    stubClaude(root, 'ok', fullIdOf(1), session.pid);
    stubGh(root, { state: 'MERGED', url: pullRequest(1) });
    const first = expect(sut(run)).rejects.toThrow(
      'a newer craftory start took over toy',
    );
    await launched();
    endTurn(launchArgs(1), fullIdOf(1));
    writeStatus(launchArgs(1), finished(pullRequest(1)));
    await vi.advanceTimersByTimeAsync(POLL_MS);
    answerAs(2);

    // Act
    const second = expect(sut(run)).rejects.toThrow('T-002 is blocked');
    await launched();
    await endProcess(session);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await first;
    await finish(2, 'CLOSED');
    await second;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
  });

  it('Given a pull request that was merged meanwhile, When the run ends as not merged, Then the item is done and the next one is launched', async () => {
    // Arrange
    const sut = start;
    stubGh(root, { state: 'MERGED', url: pullRequest(1) });

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('T-002 is blocked');
    await endSession(1, notMerged(pullRequest(1)));
    await endSession(2, 'FINISHED\n');
    await finish(3, 'CLOSED');
    await refusal;

    // Assert
    expect(prompts()).toEqual([
      promptOf('T-001'),
      expect.stringContaining('the craft run reverse-text'),
      promptOf('T-002'),
    ]);
    expect(journal()).toContainEqual(
      expect.objectContaining({ kind: 'done', item: 'T-001' }),
    );
  });

  it.each([
    { asked: 'no item', item: undefined, first: 'T-001', second: 'T-002' },
    { asked: 'T-002', item: 'T-002', first: 'T-002', second: 'T-001' },
  ])(
    'Given start is asked for $asked and no line is ticked, When each pull request is merged, Then $first then $second are built once and the dependent item waits',
    async ({ item, first, second }) => {
      // Arrange
      const sut = start;

      // Act
      const ended = sut({ ...run, item });
      await finish(1, 'MERGED');
      await finish(2, 'MERGED');
      await ended;

      // Assert
      expect(prompts()).toEqual([promptOf(first), promptOf(second)]);
    },
  );

  it('Given gh cannot be asked, When the run finishes, Then start throws and journals nothing, and the next start journals the outcome and waits for the owner', async () => {
    // Arrange
    const sut = start;
    breakGh(root);

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('Command failed');
    await endSession(1, finished(pullRequest(1)));
    await refusal;
    const kindsBefore = kinds();
    stubGh(root, { state: 'CLOSED', url: pullRequest(1) });
    await sut(run);
    const kindsAfter = kinds();

    // Assert
    expect(kindsBefore.at(-1)).toBe('session');
    expect(kindsAfter.slice(kindsBefore.length)).toEqual([
      'start',
      'status',
      'blocked',
      'stop',
      'settled',
      'run',
      'state',
    ]);
    expect(prompts()).toEqual([promptOf('T-001')]);
    expect(callsOf('stop')).toHaveLength(1);
  });

  it('Given a session that cannot be stopped, When its pull request is merged, Then start throws after the outcome is journaled', async () => {
    // Arrange
    const sut = start;
    stubGh(root, { state: 'MERGED', url: pullRequest(1) });

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('Command failed');
    await launched();
    endTurn(launchArgs(1), fullIdOf(1));
    stubClaude(root, 'unstoppable', fullIdOf(1));
    writeStatus(launchArgs(1), finished(pullRequest(1)));
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await refusal;

    // Assert
    expect(kinds().slice(ITEMS.length)).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'status',
      'done',
    ]);
  });

  it.each([
    { asked: 'no item', item: undefined },
    { asked: 'another item', item: 'T-002' },
  ])(
    'Given a run that ended with an unknown verb, When start is asked for $asked, Then the project is halted, told once more, and nothing is launched',
    async ({ item }) => {
      // Arrange
      const sut = start;
      const refusal = expect(sut(run)).rejects.toThrow('T-001 is halted');
      await endSession(1, 'DONE\n');
      await refusal;
      vi.mocked(console.log).mockClear();

      // Act
      await sut({ ...run, item });

      // Assert
      const reason = 'T-001: ended with an unknown status: DONE';
      expect(prompts()).toEqual([promptOf('T-001')]);
      expect(callsOf('stop')).toHaveLength(1);
      expect(console.log).toHaveBeenCalledExactlyOnceWith(
        told('halted', reason, ITEM_ORDER),
      );
      expect(states()).toEqual([
        expect.objectContaining({
          path: run.project.path,
          state: 'halted',
          reason,
          endedBy: ITEM_ORDER,
        }),
      ]);
    },
  );

  const stillOpen = new Error(
    'the run of T-001 is still open: craftory retry T-001 continues it',
  );

  it.each([
    {
      state: 'blocked',
      status: 'BLOCKED build: tests are red\n',
      ended: 'T-001 is blocked',
      item: 'T-001',
      accepted: [],
    },
    {
      state: 'halted then accepted',
      status: 'DONE\n',
      ended: 'T-001 is halted',
      item: undefined,
      accepted: ['T-001'],
    },
  ])(
    'Given T-001 $state with its run open, When start would build it, Then it throws, names the retry and launches nothing',
    async ({ status, ended, item, accepted }) => {
      // Arrange
      const sut = start;
      const refusal = expect(sut(run)).rejects.toThrow(ended);
      await endSession(1, status);
      await refusal;
      for (const id of accepted)
        appendEvent(join(home, 'journal'), {
          kind: 'accept',
          origin: 'cli',
          path: run.project.path,
          item: id,
        });

      // Act
      const again = expect(sut({ ...run, item })).rejects.toThrow(stillOpen);
      await launched();

      // Assert
      expect(prompts()).toEqual([promptOf('T-001')]);
      await again;
    },
  );

  it('Given T-001 cut by a pause, with no status, When start is asked for it, Then it throws, names the retry and launches nothing', async () => {
    // Arrange
    const sut = start;
    const refusal = expect(sut(run)).rejects.toThrow('T-001 is blocked');
    await launched();
    const cut = cutRun(run.claude, home, run.project);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await cut;
    await refusal;

    // Act
    const again = expect(sut({ ...run, item: 'T-001' })).rejects.toThrow(
      stillOpen,
    );
    await launched();

    // Assert
    expect(prompts()).toEqual([promptOf('T-001')]);
    await again;
  });

  it('Given every item is ticked, When start is asked for no item, Then it ends and launches nothing', async () => {
    // Arrange
    const sut = start;
    publishTicked('T-001', 'T-002', 'T-003');

    // Act
    await sut(run);

    // Assert
    expect(readdirSync(root)).not.toContain('calls');
    expect(states()).toEqual([expect.objectContaining({ state: 'done' })]);
    expect(journal()).toContainEqual({
      kind: 'start',
      path: run.project.path,
      origin: 'cli',
      at: expect.any(String),
    });
  });

  it('Given the blocked item T-001, When start is asked for T-002, Then T-002 is built', async () => {
    // Arrange
    const sut = start;
    const refusal = expect(sut(run)).rejects.toThrow('T-001 is blocked');
    await endSession(1, 'BLOCKED build: tests are red\n');
    await refusal;

    // Act
    const again = expect(sut({ ...run, item: 'T-002' })).rejects.toThrow(
      'T-002 is blocked',
    );
    await finish(2, 'CLOSED');
    await again;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
    expect(states()).toHaveLength(2);
  });

  it('Given T-001 whose pull request was closed, When start is asked for it, Then it is built again', async () => {
    // Arrange
    const sut = start;
    const refusal = expect(sut(run)).rejects.toThrow('T-001 is blocked');
    await finish(1, 'CLOSED');
    await refusal;

    // Act
    const again = expect(sut({ ...run, item: 'T-001' })).rejects.toThrow(
      'T-001 is blocked',
    );
    await finish(2, 'CLOSED');
    await again;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-001')]);
  });

  it('Given a merged item that is not ticked, When only its dependent is open, Then the project is told as stalled', async () => {
    // Arrange
    const sut = start;
    publishTicked('T-002');
    appendEvent(join(home, 'journal'), {
      kind: 'done',
      path: run.project.path,
      item: 'T-001',
    });

    // Act
    await sut(run);

    // Assert
    expect(console.log).toHaveBeenCalledExactlyOnceWith(
      told(
        'stalled',
        'T-003 depends on T-001 (done)',
        `the dependency ticked, or ${ITEM_ORDER}`,
      ),
    );
  });

  it('Given an item that builds, When the project is paused, Then its run goes on to its end and nothing more is built until the next start', async () => {
    // Arrange
    const sut = start;
    const ended = sut(run);
    await launched();

    // Act
    pause();
    await vi.advanceTimersByTimeAsync(5 * POLL_MS);
    const stopsWhileBuilding = callsOf('stop');
    await finish(1, 'MERGED');
    await ended;
    const promptsWhilePaused = prompts();
    const next = sut(run);
    await finish(2, 'MERGED');
    await next;

    // Assert
    expect(stopsWhileBuilding).toEqual([]);
    expect(promptsWhilePaused).toEqual([promptOf('T-001')]);
    expect(console.log).toHaveBeenNthCalledWith(
      2,
      told('paused', 'craftory pause', 'craftory start'),
    );
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
  });

  it('Given start waits for a merge, When the project is paused, Then start ends without asking gh and the next start watches again', async () => {
    // Arrange
    const sut = start;
    const ended = sut(run);
    await finish(1, 'OPEN');
    const asked = ghCalls(root).length;

    // Act
    pause();
    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
    await ended;
    const askedAfter = ghCalls(root).length;
    const next = expect(sut(run)).rejects.toThrow('T-002 is blocked');
    await decide('MERGED');
    await finish(2, 'CLOSED');
    await next;

    // Assert
    expect(askedAfter).toBe(asked);
    expect(states().map(({ state }) => state)).toEqual([
      'waiting',
      'paused',
      'waiting',
      'stalled',
    ]);
  });

  it('Given start for another item waits for a merge, When the project is paused, Then start ends and the named item is not launched', async () => {
    // Arrange
    const sut = start;
    await cutByGh();
    stubGh(root, { state: 'OPEN', url: pullRequest(1) });
    const ended = sut({ ...run, item: 'T-002' });
    await launched();

    // Act
    pause();
    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
    await ended;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001')]);
    expect(states().at(-1)?.state).toBe('paused');
  });

  it('Given an item that builds, When a blocked line closes its run, Then start stops waiting for a status and throws the reason', async () => {
    // Arrange
    const sut = start;
    const refusal = expect(sut(run)).rejects.toThrow('T-001 is blocked: cut');
    await launched();

    // Act
    appendEvent(join(home, 'journal'), {
      kind: 'blocked',
      path: run.project.path,
      item: 'T-001',
      reason: 'cut',
    });
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await refusal;

    // Assert
    expect(callsOf('stop')).toEqual([]);
    expect(kinds().slice(ITEMS.length)).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'blocked',
      'state',
    ]);
  });

  it('Given an item that builds, When its run is cut and it is accepted again before start looks, Then start ends and launches nothing more', async () => {
    // Arrange
    const sut = start;
    const refusal = expect(sut(run)).rejects.toThrow(
      'the run of T-001 was cut',
    );
    await launched();
    const order = { path: run.project.path, item: 'T-001' };

    // Act
    appendEvent(join(home, 'journal'), {
      kind: 'blocked',
      ...order,
      reason: 'cut',
    });
    appendEvent(join(home, 'journal'), {
      kind: 'accept',
      ...order,
      origin: 'cli',
    });
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await refusal;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001')]);
  });

  it('Given an item that builds, When it is skipped, Then the end of its run is its outcome', async () => {
    // Arrange
    const sut = start;
    const refusal = expect(sut(run)).rejects.toThrow('T-001 is blocked');
    await launched();

    // Act
    appendEvent(join(home, 'journal'), {
      kind: 'skip',
      origin: 'cli',
      path: run.project.path,
      item: 'T-001',
    });
    await endSession(1, 'BLOCKED build: tests are red\n');
    await refusal;

    // Assert
    expect(states().at(-1)?.state).toBe('waiting');
  });

  it.each([
    { setting: {} },
    { setting: { onBlocked: 'ask' } as const },
    { setting: UNKNOWN_SETTING },
  ])(
    'Given the setting $setting and the blocked item T-001, When start is asked for no item, Then T-002 is built only once T-001 is skipped',
    async ({ setting }) => {
      // Arrange
      const sut = start;
      const asking = { ...run, project: { ...run.project, ...setting } };
      const refusal = expect(sut(asking)).rejects.toThrow(
        `T-001 is blocked: ${RED_TESTS}`,
      );
      await endSession(1, `${RED_TESTS}\n`);
      await refusal;

      // Act
      await sut(asking);
      const promptsBefore = prompts();
      skip('T-001');
      const ended = sut(asking);
      await finish(2, 'MERGED');
      await ended;

      // Assert
      expect(promptsBefore).toEqual([promptOf('T-001')]);
      expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
      expect(passedOverLines()).toEqual([]);
    },
  );

  it('Given a project that goes on after a block, When T-001 is blocked, then skipped while T-002 builds, Then T-002 is built, the item that depends on T-001 is not, and start ends', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(goingOn());
    await endSession(1, `${RED_TESTS}\n`);
    const statesBefore = states();
    skip('T-001');
    await finish(2, 'MERGED');
    await ended;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
    expect(statesBefore).toEqual([]);
    expect(passedOverLines()).toEqual([passedOver('T-001', RED_TESTS)]);
    expect(states()).toEqual([
      expect.objectContaining({
        state: 'stalled',
        reason: 'T-003 depends on T-001 (skipped)',
      }),
    ]);
  });

  it('Given a project that goes on after a block, When the pull request of T-001 is closed and T-002 ends with an unknown verb, Then T-002 was built and start throws that it is halted', async () => {
    // Arrange
    const sut = start;

    // Act
    const refusal = expect(sut(goingOn())).rejects.toThrow('T-002 is halted');
    await finish(1, 'CLOSED');
    await endSession(2, 'DONE\n');
    await refusal;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
    expect(passedOverLines()).toEqual([
      passedOver('T-001', `${CLOSED_REASON}${pullRequest(1)}`),
    ]);
    expect(states().map(({ state }) => state)).toEqual(['halted']);
  });

  it('Given T-001 blocked by a start that asks, When a start that goes on is asked for no item, Then T-001 is named before T-002 is launched', async () => {
    // Arrange
    const sut = start;
    const refusal = expect(sut(run)).rejects.toThrow('T-001 is blocked');
    await endSession(1, `${RED_TESTS}\n`);
    await refusal;

    // Act
    const halt = expect(sut(goingOn())).rejects.toThrow('T-002 is halted');
    await launched();
    const linesAtLaunch = passedOverLines();
    await endSession(2, 'DONE\n');
    await halt;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
    expect(linesAtLaunch).toEqual([passedOver('T-001', RED_TESTS)]);
  });

  it('Given a project that goes on after a block, When T-001 is blocked and T-002 is merged, Then the project is stalled and start throws that T-001 is blocked', async () => {
    // Arrange
    const sut = start;

    // Act
    const refusal = expect(sut(goingOn())).rejects.toThrow(
      new Error(`T-001 is blocked: ${RED_TESTS}`),
    );
    await endSession(1, `${RED_TESTS}\n`);
    await finish(2, 'MERGED');
    await refusal;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
    expect(passedOverLines()).toEqual([passedOver('T-001', RED_TESTS)]);
    expect(states()).toEqual([
      expect.objectContaining({
        state: 'stalled',
        reason: `T-001 is blocked: ${RED_TESTS}; T-003 depends on T-001 (blocked)`,
      }),
    ]);
  });

  it('Given a project that goes on after a block, When T-001 is blocked, then ticked while T-002 builds, Then the project is done and start ends', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(goingOn());
    await endSession(1, `${RED_TESTS}\n`);
    publishTicked('T-001', 'T-003');
    await finish(2, 'MERGED');
    await ended;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
    expect(states().map(({ state }) => state)).toEqual(['done']);
  });

  it('Given a project that goes on after a block, When T-001 is blocked, then its line is lost while T-002 builds, Then start throws that T-001 is blocked', async () => {
    // Arrange
    const sut = start;

    // Act
    const refusal = expect(sut(goingOn())).rejects.toThrow('T-001 is blocked');
    await endSession(1, `${RED_TESTS}\n`);
    publish(
      author,
      'BACKLOG.md',
      backlogWith('T-003').replace('**T-001**', 'T-001'),
    );
    await finish(2, 'MERGED');
    await refusal;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
  });

  it('Given a project that goes on after a block and three independent items, When it is paused while T-002 builds, Then T-003 is not launched and start throws that T-001 is blocked', async () => {
    // Arrange
    const sut = start;
    publish(
      author,
      'BACKLOG.md',
      ITEMS.map(({ id }) => `- [ ] **${id}** Item\n`).join(''),
    );

    // Act
    const refusal = expect(sut(goingOn())).rejects.toThrow('T-001 is blocked');
    await endSession(1, `${RED_TESTS}\n`);
    pause();
    await finish(2, 'MERGED');
    await refusal;

    // Assert
    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
    expect(states().map(({ state }) => state)).toEqual(['paused']);
  });

  describe('items with no order', () => {
    const UNKNOWN_ACCEPT: Pick<Project, 'autoAccept'> = JSON.parse(
      '{"autoAccept":"ALWAYS"}',
    );
    const pairWith = (...ticked: readonly string[]): string =>
      ['T-001', 'T-002']
        .map((id) => `- [${ticked.includes(id) ? 'x' : ' '}] **${id}** Item\n`)
        .join('');
    const publishPair = (...ticked: readonly string[]) =>
      publish(author, 'BACKLOG.md', pairWith(...ticked));
    const publishThree = (...ticked: readonly string[]) =>
      publish(author, 'BACKLOG.md', `${pairWith(...ticked)}${NEW_ITEM}`);
    const accepting = (): Start => ({
      ...run,
      project: { ...run.project, autoAccept: 'always' },
    });
    const order = (kind: 'park' | 'skip', item: string) =>
      appendEvent(join(home, 'journal'), {
        kind,
        origin: 'cli',
        path: run.project.path,
        item,
      });

    beforeEach(() => {
      // The journal of the other tests accepts each item.
      rmSync(join(home, 'journal'));
      publishPair();
    });

    it.each([
      { setting: {} },
      { setting: { autoAccept: 'ask' } as const },
      { setting: UNKNOWN_ACCEPT },
    ])(
      'Given the setting $setting and two items, When start is asked, Then none is built and the project waits for the owner',
      async ({ setting }) => {
        // Arrange
        const sut = start;

        // Act
        await sut({ ...run, project: { ...run.project, ...setting } });

        // Assert
        expect(kinds()).toEqual(['start', 'backlog', 'state']);
        expect(states()).toEqual([
          expect.objectContaining({
            state: 'waiting',
            reason: 'not accepted yet: T-001, T-002',
          }),
        ]);
      },
    );

    it('Given a project that accepts every item and two items, When start is asked, Then both are built with no accept and the project is done', async () => {
      // Arrange
      const sut = start;

      // Act
      const ended = sut(accepting());
      await launched();
      publishPair('T-001');
      await finish(1, 'MERGED');
      publishPair('T-001', 'T-002');
      await finish(2, 'MERGED');
      await ended;

      // Assert
      expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
      expect(kinds()).not.toContain('accept');
      expect(states().map(({ state }) => state)).toEqual(['done']);
    });

    it.each([{ kind: 'park' }, { kind: 'skip' }] as const)(
      'Given a project that accepts every item and a $kind of T-001, When start is asked, Then T-002 alone is built',
      async ({ kind }) => {
        // Arrange
        const sut = start;
        order(kind, 'T-001');

        // Act
        const ended = sut(accepting());
        await finish(1, 'MERGED');
        await ended;

        // Assert
        expect(prompts()).toEqual([promptOf('T-002')]);
        expect(states().map(({ state }) => state)).toEqual(['done']);
      },
    );

    it('Given a project that accepts every item, When T-002 is parked while T-001 builds, Then T-002 is not built', async () => {
      // Arrange
      const sut = start;

      // Act
      const ended = sut(accepting());
      await launched();
      order('park', 'T-002');
      await finish(1, 'MERGED');
      await ended;

      // Assert
      expect(prompts()).toEqual([promptOf('T-001')]);
    });

    it('Given a project that accepts every item, When T-001 is blocked, Then nothing more is built by this start nor by the next one', async () => {
      // Arrange
      const sut = start;

      // Act
      const refusal = expect(sut(accepting())).rejects.toThrow(
        `T-001 is blocked: ${RED_TESTS}`,
      );
      await endSession(1, `${RED_TESTS}\n`);
      await refusal;
      await sut(accepting());

      // Assert
      expect(prompts()).toEqual([promptOf('T-001')]);
      expect(states().map(({ state }) => state)).toEqual(['waiting']);
    });

    it.each([
      {
        given: 'no election',
        prompt: undefined,
        built: ['T-001', 'T-002', 'T-010'],
      },
      {
        given: 'an election that names it',
        prompt: '/craft:run T-010\n',
        built: ['T-001', 'T-010', 'T-002'],
      },
    ])(
      'Given a project that accepts every item and $given, When an item is published while T-001 builds, Then the order of the builds is $built',
      async ({ prompt, built }) => {
        // Arrange
        const sut = start;

        // Act
        const ended = sut(accepting());
        await launched();
        if (prompt !== undefined)
          writeElection(launchArgs(1), 'It is new.\n', prompt);
        publishThree('T-001');
        await finish(1, 'MERGED');
        await finish(2, 'MERGED');
        await finish(3, 'MERGED');
        await ended;

        // Assert
        expect(prompts()).toEqual(built.map(promptOf));
        expect(kinds()).not.toContain('accept');
      },
    );
  });

  describe('an item published while T-001 builds', () => {
    const buildRest = async (): Promise<void> => {
      await finish(2, 'MERGED');
      publishNew(...EVERY_ID);
      await finish(3, 'MERGED');
    };

    it.each([
      { given: 'no election', prompt: undefined, ignored: [] },
      {
        given: 'an election that names it',
        prompt: '/craft:run T-010\n',
        ignored: ['T-010 is not open'],
      },
    ])(
      'Given $given, When T-001 ends, Then the item is journaled with the tick of T-001, and is not built',
      async ({ prompt, ignored }) => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();
        if (prompt !== undefined)
          writeElection(launchArgs(1), 'It is new.\n', prompt);
        publishNew('T-001');

        // Act
        await finish(1, 'MERGED');
        await buildRest();
        await ended;

        // Assert
        expect(backlogLines()).toEqual([
          [EVERY_ID, []],
          [['T-010'], ['T-001']],
          [[], ['T-002', 'T-003']],
        ]);
        expect(prompts()).toEqual(EVERY_ID.map(promptOf));
        expect(
          journal().flatMap((event) =>
            event.kind === 'election' ? [event.ignored] : [],
          ),
        ).toEqual(ignored);
      },
    );

    it('Given a second start that adopts T-001, When T-001 ends, Then the lines are the same and the item is not built', async () => {
      // Arrange
      const sut = start;
      const replaced = expect(sut(run)).rejects.toThrow('a newer craftory');
      await launched();
      const ended = sut(run);
      await vi.advanceTimersByTimeAsync(POLL_MS);
      await replaced;
      publishNew('T-001');

      // Act
      await finish(1, 'MERGED');
      await buildRest();
      await ended;

      // Assert
      expect(backlogLines()).toEqual([
        [EVERY_ID, []],
        [['T-010'], ['T-001']],
        [[], ['T-002', 'T-003']],
      ]);
      expect(prompts()).toEqual(EVERY_ID.map(promptOf));
    });

    it('Given the item accepted by the owner, When start is asked again, Then it is built', async () => {
      // Arrange
      const sut = start;
      const first = sut(run);
      await launched();
      publishNew('T-001');
      await finish(1, 'MERGED');
      await buildRest();
      await first;
      appendEvent(join(home, 'journal'), {
        kind: 'accept',
        path: run.project.path,
        item: 'T-010',
        origin: 'cli',
      });

      // Act
      const ended = sut(run);
      await finish(4, 'MERGED');
      await ended;

      // Assert
      expect(prompts()).toEqual([...EVERY_ID, 'T-010'].map(promptOf));
    });
  });
});
