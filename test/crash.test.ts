import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resumeCrashed, resumesOf } from '../src/crash.ts';
import { appendEvent, readJournal } from '../src/journal.ts';
import { stubClaude } from './claude.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const OTHER_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
const PATH = '/work/toy';

describe('crash', () => {
  let home: string;

  const resumed = (path: string, fullId: string): void =>
    appendEvent(join(home, 'journal'), { kind: 'resume', path, fullId });

  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    vi.spyOn(console, 'log').mockReturnValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(home, { recursive: true, force: true });
  });

  it('Given the resumes of three sessions in two projects, When those of one are counted, Then only its own in its project count', () => {
    // Arrange
    const sut = resumesOf;
    resumed(PATH, FULL_ID);
    resumed(PATH, OTHER_ID);
    resumed('/work/other', FULL_ID);
    resumed(PATH, FULL_ID);
    appendEvent(join(home, 'journal'), {
      kind: 'session',
      path: PATH,
      name: 'toy-T-001-1',
      shortId: '92888960',
      fullId: FULL_ID,
    });

    // Act
    const result = sut(home, { path: PATH, fullId: FULL_ID });

    // Assert
    expect(result).toBe(2);
  });

  it('Given a session that crashes three times, When each crash is handled, Then the first two are resumed, each is said, and the third does nothing', () => {
    // Arrange
    const sut = resumeCrashed;
    const claude = stubClaude(home, 'exited', FULL_ID);
    const run = {
      name: 'toy-T-001-1',
      path: home,
      shortId: '92888960',
      fullId: FULL_ID,
    };

    // Act
    for (const _crash of [1, 2, 3]) sut(claude, home, run);

    // Assert
    expect(readJournal(join(home, 'journal')).map(({ kind }) => kind)).toEqual([
      'resume',
      'resume',
    ]);
    expect(vi.mocked(console.log).mock.calls.flat()).toEqual([
      'toy-T-001-1 is resumed after a crash, 1 of 2',
      'toy-T-001-1 is resumed after a crash, 2 of 2',
    ]);
  });
});
