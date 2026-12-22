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
import { type Start, start } from '../src/start.ts';
import { calls, stubClaude } from './claude.ts';
import { breakGh, stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endTurn, writeElection, writeStatus } from './session.ts';

const POLL_MS = 1000;
const ITEMS = [
  { id: 'T-001', deps: 'none' },
  { id: 'T-002', deps: 'none' },
  { id: 'T-003', deps: 'T-001' },
];
const OTHER_PULL_REQUEST = 'https://example.test/other/pull/1';
const FINISHED_KINDS = ['launch', 'session', 'status', 'done', 'run'];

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
  const answerAs = (session: number) =>
    stubClaude(root, 'ok', fullIdOf(session));
  const publishTicked = (...ticked: readonly string[]) =>
    publish(author, 'BACKLOG.md', backlogWith(...ticked));

  const endSession = async (
    session: number,
    content: string,
  ): Promise<void> => {
    endTurn(launchArgs(session), fullIdOf(session));
    answerAs(session + 1);
    writeStatus(launchArgs(session), content);
    await vi.advanceTimersByTimeAsync(POLL_MS);
  };
  const finish = (session: number, state: string): Promise<void> => {
    stubGh(root, { state, url: pullRequest(session) });
    return endSession(session, finished(pullRequest(session)));
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    author = createAuthor(root, 'main');
    publishTicked();
    const path = join(root, 'toy');
    git(root, 'clone', remoteIn(root), path);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    run = {
      claude: answerAs(1),
      gh: stubGh(root),
      home,
      project: {
        name: 'toy',
        path,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: {},
      },
      item: undefined,
    };
    for (const { id } of ITEMS)
      appendEvent(join(home, 'journal'), { kind: 'accept', path, item: id });
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given three accepted items and a first run that elects the third, When each pull request is merged, Then each item is built once in a session of its own, the elected one second', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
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
      '/craft:run T-001',
      '/craft:run T-003',
      '/craft:run T-002',
    ]);
    expect(new Set(stateDirs()).size).toBe(3);
    expect(kinds()).toEqual([
      ...ITEMS.map(() => 'accept'),
      ...FINISHED_KINDS,
      'election',
      ...FINISHED_KINDS,
      ...FINISHED_KINDS,
    ]);
    expect(journal()).toContainEqual(
      expect.objectContaining({ kind: 'election', item: 'T-003' }),
    );
    expect(calls(root).map(({ args }) => args[0])).toEqual(
      ITEMS.flatMap(() => ['--bg', 'agents', 'stop']),
    );
    expect(callsOf('stop').map(({ args, cwd }) => ({ args, cwd }))).toEqual(
      [1, 2, 3].map((session) => ({
        args: ['stop', shortIdOf(session)],
        cwd: run.project.path,
      })),
    );
  });

  it.each([
    { state: 'CLOSED', content: finished(pullRequest(1)) },
    { state: 'MERGED', content: finished(OTHER_PULL_REQUEST) },
    { state: 'CLOSED', content: notMerged(pullRequest(1)) },
    { state: 'MERGED', content: notMerged(OTHER_PULL_REQUEST) },
    { state: 'MERGED', content: notMerged('feat/x') },
  ])(
    'Given a pull request of the project that is $state, When the run ends with $content, Then start throws that the item is blocked and the next start builds another item',
    async ({ state, content }) => {
      // Arrange
      const sut = start;
      stubGh(root, { state, url: pullRequest(1) });

      // Act
      const refusal = expect(sut(run)).rejects.toThrow(
        `T-001 is blocked: ${content}`,
      );
      await endSession(1, content);
      await refusal;
      const next = expect(sut(run)).rejects.toThrow('T-002 is blocked');
      await finish(2, 'CLOSED');
      await next;

      // Assert
      expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
      expect(kinds()).not.toContain('done');
      expect(callsOf('stop')).toHaveLength(2);
    },
  );

  it.each([
    { content: finished(pullRequest(1)) },
    { content: notMerged(pullRequest(1)) },
  ])(
    'Given a pull request that is open, When the run ends with $content, Then the item awaits the merge of that pull request',
    async ({ content }) => {
      // Arrange
      const sut = start;
      stubGh(root, { state: 'OPEN', url: pullRequest(1) });

      // Act
      const refusal = expect(sut(run)).rejects.toThrow(
        `T-001 is awaiting-merge: ${content}`,
      );
      await endSession(1, content);
      await refusal;

      // Assert
      expect(journal()).toContainEqual(
        expect.objectContaining({
          kind: 'awaiting-merge',
          path: run.project.path,
          item: 'T-001',
          url: pullRequest(1),
        }),
      );
      expect(callsOf('stop')).toHaveLength(1);
    },
  );

  it('Given a pull request that was merged meanwhile, When the run ends as not merged, Then the item is done and the next one is launched', async () => {
    // Arrange
    const sut = start;
    stubGh(root, { state: 'MERGED', url: pullRequest(1) });

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('T-002 is blocked');
    await endSession(1, notMerged(pullRequest(1)));
    await finish(2, 'CLOSED');
    await refusal;

    // Assert
    expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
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
      expect(prompts()).toEqual([
        `/craft:run ${first}`,
        `/craft:run ${second}`,
      ]);
    },
  );

  it('Given gh cannot be asked, When the run finishes, Then start throws and journals nothing, and the next start journals the outcome before it builds another item', async () => {
    // Arrange
    const sut = start;
    breakGh(root);

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('Command failed');
    await endSession(1, `FINISHED ${pullRequest(1)}\n`);
    await refusal;
    const kindsBefore = kinds();
    stubGh(root, { state: 'OPEN', url: pullRequest(1) });
    const next = expect(sut(run)).rejects.toThrow('T-002 is awaiting-merge');
    const kindsAfter = kinds();
    await finish(2, 'OPEN');
    await next;

    // Assert
    expect(kindsBefore.at(-1)).toBe('session');
    expect(kindsAfter.slice(kindsBefore.length)).toEqual([
      'status',
      'awaiting-merge',
      'run',
      'launch',
      'session',
    ]);
    expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
  });

  it('Given a session that cannot be stopped, When its pull request is merged, Then start throws after the outcome is journaled', async () => {
    // Arrange
    const sut = start;
    stubGh(root, { state: 'MERGED', url: pullRequest(1) });

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('Command failed');
    endTurn(launchArgs(1), fullIdOf(1));
    stubClaude(root, 'unstoppable', fullIdOf(1));
    writeStatus(launchArgs(1), `FINISHED ${pullRequest(1)}\n`);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await refusal;

    // Assert
    expect(kinds().slice(ITEMS.length)).toEqual([
      'launch',
      'session',
      'status',
      'done',
    ]);
  });

  it('Given a run that did not finish, When start is asked for no item again, Then its item is still open and is launched', async () => {
    // Arrange
    const sut = start;

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('the run did not finish');
    await endSession(1, 'BLOCKED build: tests are red\n');
    await refusal;
    const next = expect(sut(run)).rejects.toThrow('T-001 is awaiting-merge');
    await finish(2, 'OPEN');
    await next;

    // Assert
    expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-001']);
  });

  it('Given every item is ticked, When start is asked for no item, Then it ends and launches nothing', async () => {
    // Arrange
    const sut = start;
    publishTicked('T-001', 'T-002', 'T-003');

    // Act
    await sut(run);

    // Assert
    expect(readdirSync(root)).not.toContain('calls');
  });
});
