import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readJournal } from '../src/journal.ts';
import { type Start, start } from '../src/start.ts';
import { stubClaude } from './claude.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const URL = 'https://example.test/toy/pull/1';
const POLL_MS = 1000;

describe('start', () => {
  let root: string;
  let home: string;
  let run: Start;

  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const runs = () => readdirSync(join(root, 'home-runs'));
  const stateDir = () => join(root, 'home-runs', runs()[0] ?? '');
  const writeStatus = (content: string) =>
    writeFileSync(join(stateDir(), 'status'), content);
  const nextPoll = () => vi.advanceTimersByTimeAsync(POLL_MS);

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

  it('Given polls with no status, When the status is written at last, Then the run ends there and each transition is journaled', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
    for (const _poll of [1, 2, 3]) {
      await nextPoll();
      expect(kinds()).toEqual(['launch', 'session']);
      expect(vi.getTimerCount()).toBe(1);
    }
    writeStatus(`FINISHED ${URL}\n`);
    await vi.advanceTimersByTimeAsync(POLL_MS - 1);
    expect(kinds()).toEqual(['launch', 'session']);
    await vi.advanceTimersByTimeAsync(1);
    await ended;

    // Assert
    expect(journal()).toEqual([
      expect.objectContaining({ kind: 'launch', stateDir: stateDir() }),
      expect.objectContaining({ kind: 'session', name: 'toy-T-001-1' }),
      expect.objectContaining({
        kind: 'status',
        status: { kind: 'finished', url: URL },
      }),
    ]);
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
      writeStatus(content);
      await nextPoll();
      await refusal;

      // Assert
      expect(journal()).toContainEqual(
        expect.objectContaining({ kind: 'status', status }),
      );
    },
  );
});
