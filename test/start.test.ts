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
import { launchCraft } from '../src/craft.ts';
import { appendEvent, readJournal } from '../src/journal.ts';
import { readEvents } from '../src/recorder.ts';
import { type Start, start } from '../src/start.ts';
import { createStateDir } from '../src/state-dir.ts';
import { calls, stubClaude } from './claude.ts';
import { endTurn, writeStatus } from './session.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const URL = 'https://example.test/toy/pull/1';
const POLL_MS = 1000;

describe('start', () => {
  let root: string;
  let home: string;
  let run: Start;

  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const launchArgs = () => calls(root)[0]?.args ?? [];
  const runs = () => readdirSync(join(root, 'home-runs'));
  const sessions = () => kinds().filter((kind) => kind === 'session');
  const nextPoll = () => vi.advanceTimersByTimeAsync(POLL_MS);
  const acceptAnother = () =>
    appendEvent(join(home, 'journal'), {
      kind: 'accept',
      path: run.project.path,
      item: 'T-002',
    });
  const elect = () =>
    appendEvent(join(home, 'journal'), {
      kind: 'election',
      rationale: 'The first open item.\n',
      prompt: '/craft:run T-002\n',
      item: 'T-002',
    });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    const checkout = join(root, 'checkout');
    mkdirSync(home);
    mkdirSync(checkout);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    run = {
      claude: stubClaude(root, 'ok', FULL_ID),
      home,
      project: {
        name: 'toy',
        path: checkout,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: { push: 'always' },
      },
      item: 'T-001',
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given turn ends with no status, When the status is written at last, Then the run ends there and each transition is journaled', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
    for (const turn of [1, 2, 3]) {
      endTurn(launchArgs(), FULL_ID);
      await nextPoll();
      expect(readEvents(home)).toHaveLength(turn);
      expect(kinds()).toEqual(['launch', 'session']);
      expect(vi.getTimerCount()).toBe(1);
    }
    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
    await vi.advanceTimersByTimeAsync(POLL_MS - 1);
    expect(kinds()).toEqual(['launch', 'session']);
    await vi.advanceTimersByTimeAsync(1);
    await ended;

    // Assert
    expect(journal()).toEqual([
      expect.objectContaining({
        kind: 'launch',
        stateDir: join(root, 'home-runs', runs()[0] ?? ''),
      }),
      expect.objectContaining({ kind: 'session', name: 'toy-T-001-1' }),
      expect.objectContaining({
        kind: 'status',
        status: { kind: 'finished', url: URL },
      }),
      expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
    ]);
  });

  it.each(['toy', 'other'])(
    'Given an item of toy that is building, When a second start is asked for the project %s, Then it throws and nothing starts',
    async (name) => {
      // Arrange
      const sut = start;
      const ended = sut(run);
      const second = {
        ...run,
        project: { ...run.project, name },
        item: 'T-002',
      };

      // Act / Assert
      await expect(sut(second)).rejects.toThrow(
        `an item is building: toy-T-001-1, no status in ${join(root, 'home-runs', runs()[0] ?? '')}`,
      );
      expect(calls(root)).toHaveLength(2);
      expect(kinds()).toEqual(['launch', 'session']);
      expect(runs()).toHaveLength(1);

      endTurn(launchArgs(), FULL_ID);
      writeStatus(launchArgs(), `FINISHED ${URL}\n`);
      await nextPoll();
      await ended;
    },
  );

  it('Given an item accepted while another builds, When the status is written, Then the end of the run is journaled', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
    acceptAnother();
    endTurn(launchArgs(), FULL_ID);
    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
    await nextPoll();
    await ended;

    // Assert
    expect(kinds()).toEqual(['launch', 'session', 'accept', 'status', 'run']);
  });

  it('Given an item accepted while another builds, When it is started, Then it throws and nothing starts', async () => {
    // Arrange
    const sut = start;
    const ended = sut(run);
    acceptAnother();

    // Act / Assert
    await expect(sut({ ...run, item: 'T-002' })).rejects.toThrow(
      'an item is building: toy-T-001-1',
    );
    expect(kinds()).toEqual(['launch', 'session', 'accept']);
    expect(runs()).toHaveLength(1);

    endTurn(launchArgs(), FULL_ID);
    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
    await nextPoll();
    await ended;
  });

  it('Given a run that ended, When another item is started, Then it is launched', async () => {
    // Arrange
    const sut = start;
    const claude = stubClaude(root, 'finished', FULL_ID);
    await sut({ ...run, claude });

    // Act
    await sut({ ...run, claude, item: 'T-002' });

    // Assert
    expect(sessions()).toHaveLength(2);
  });

  it('Given a run that ended and its election, When another item is started, Then it is launched', async () => {
    // Arrange
    const sut = start;
    const claude = stubClaude(root, 'finished', FULL_ID);
    await sut({ ...run, claude });
    elect();

    // Act
    await sut({ ...run, claude, item: 'T-002' });

    // Assert
    expect(sessions()).toHaveLength(2);
  });

  it('Given an election journaled while an item builds, When another item is started, Then it throws and nothing starts', async () => {
    // Arrange
    const sut = start;
    const ended = sut(run);
    elect();

    // Act / Assert
    await expect(sut({ ...run, item: 'T-002' })).rejects.toThrow(
      'an item is building: toy-T-001-1',
    );
    expect(kinds()).toEqual(['launch', 'session', 'election']);
    expect(runs()).toHaveLength(1);

    endTurn(launchArgs(), FULL_ID);
    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
    await nextPoll();
    await ended;
  });

  describe('a run nobody waits for', () => {
    let next: Start;
    let missedArgs: readonly string[];

    beforeEach(async () => {
      stubClaude(root, 'finished', FULL_ID);
      await start({ ...run, item: 'T-000' });
      stubClaude(root, 'ok', FULL_ID);
      const stateDir = createStateDir(join(root, 'home-runs'));
      launchCraft({ ...run, stateDir });
      missedArgs = calls(root).at(-2)?.args ?? [];
      stubClaude(root, 'finished', FULL_ID);
      next = { ...run, item: 'T-002' };
    });

    it.each([
      {
        content: `FINISHED ${URL}0\n`,
        status: { kind: 'finished', url: `${URL}0` },
      },
      {
        content: 'BLOCKED build: tests are red\n',
        status: { kind: 'blocked', phase: 'build', reason: 'tests are red' },
      },
    ])(
      'Given its status is $content, When another item is started, Then that end is journaled and the item is launched',
      async ({ content, status }) => {
        // Arrange
        const sut = start;
        writeStatus(missedArgs, content);

        // Act
        await sut(next);

        // Assert
        expect(journal().slice(-8)).toEqual([
          expect.objectContaining({ kind: 'launch' }),
          expect.objectContaining({ kind: 'session', name: 'toy-T-001-2' }),
          expect.objectContaining({ kind: 'status', status }),
          expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
          expect.objectContaining({ kind: 'launch' }),
          expect.objectContaining({ kind: 'session', name: 'toy-T-002-3' }),
          expect.objectContaining({ kind: 'status' }),
          expect.objectContaining({ kind: 'run' }),
        ]);
      },
    );

    it('Given it has no status, When another item is started, Then it throws and nothing starts', async () => {
      // Arrange
      const sut = start;

      // Act / Assert
      await expect(sut(next)).rejects.toThrow(
        'an item is building: toy-T-001-2',
      );
      expect(sessions()).toHaveLength(2);
      expect(runs()).toHaveLength(2);
    });

    it('Given its events are gone, When another item is started twice, Then the first throws after the status is journaled and the second launches', async () => {
      // Arrange
      const sut = start;
      writeStatus(missedArgs, `FINISHED ${URL}\n`);
      rmSync(join(home, 'events'));

      // Act / Assert
      await expect(sut(next)).rejects.toThrow('ENOENT');
      expect(kinds().at(-1)).toBe('status');
      expect(sessions()).toHaveLength(2);
      await sut(next);
      expect(sessions()).toHaveLength(3);
    });
  });

  it('Given a launch that was refused, When the item is started again, Then it is launched', async () => {
    // Arrange
    const sut = start;
    const refused = stubClaude(root, 'untrusted', FULL_ID);
    await expect(sut({ ...run, claude: refused })).rejects.toThrow(
      'Workspace not trusted.',
    );

    // Act
    await sut({ ...run, claude: stubClaude(root, 'finished', FULL_ID) });

    // Assert
    expect(kinds()).toEqual(['launch', 'launch', 'session', 'status', 'run']);
  });

  it.each([
    {
      content: 'BLOCKED build: tests are red\n',
      status: { kind: 'blocked', phase: 'build', reason: 'tests are red' },
    },
    {
      content: 'YIELDED reverse-text build\n',
      status: { kind: 'yielded', runId: 'reverse-text', phase: 'build' },
    },
    { content: 'DONE\n', status: { kind: 'unknown', line: 'DONE' } },
    {
      content: 'FINISHED\n',
      status: { kind: 'malformed', content: 'FINISHED\n' },
    },
  ])(
    'Given a run that ends with $content, When its status is read, Then it is journaled and start throws it',
    async ({ content, status }) => {
      // Arrange
      const sut = start;

      // Act
      const ended = sut(run);
      const refusal = expect(ended).rejects.toThrow(
        `the run did not finish: ${content}`,
      );
      endTurn(launchArgs(), FULL_ID);
      writeStatus(launchArgs(), content);
      await nextPoll();
      await refusal;

      // Assert
      expect(journal()).toContainEqual(
        expect.objectContaining({ kind: 'status', status }),
      );
      expect(kinds().at(-1)).toBe('run');
    },
  );
});
