import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resumeCrashed, resumesOf } from '../src/crash.ts';
import { appendEvent, type ResumeCause, readJournal } from '../src/journal.ts';
import { calls, stubClaude } from './claude.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const OTHER_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
const PATH = '/work/toy';
const MESSAGE =
  'Your session ended before the run did. Check the state of the work, then continue the same run to its end. If you were waiting for an answer from the owner, ask again: do not answer in their place.';

describe('crash', () => {
  let home: string;

  const resumed = (path: string, fullId: string, cause?: ResumeCause): void =>
    appendEvent(join(home, 'journal'), {
      kind: 'resume',
      path,
      fullId,
      ...(cause && { cause }),
    });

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

  it('Given two crashes, a retry, then a crash, When the resumes are counted, Then only the one after the retry of that session counts', () => {
    // Arrange
    const sut = resumesOf;
    resumed(PATH, FULL_ID, 'crash');
    resumed(PATH, FULL_ID, 'crash');
    resumed(PATH, FULL_ID, 'retry');
    resumed(PATH, FULL_ID, 'crash');
    resumed(PATH, OTHER_ID, 'retry');

    // Act
    const result = sut(home, { path: PATH, fullId: FULL_ID });

    // Assert
    expect(result).toBe(1);
  });

  it('Given a crash between two stalls, When the resumes are counted, Then only the one after the crash counts', () => {
    // Arrange
    const sut = resumesOf;
    resumed(PATH, FULL_ID, 'stall');
    resumed(PATH, FULL_ID, 'crash');
    resumed(PATH, FULL_ID, 'stall');

    // Act
    const result = sut(home, { path: PATH, fullId: FULL_ID });

    // Assert
    expect(result).toBe(1);
  });

  it('Given resumes written without a cause, When they are counted, Then they count as crashes', () => {
    // Arrange
    const sut = resumesOf;
    resumed(PATH, FULL_ID);
    resumed(PATH, FULL_ID);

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
    const line = {
      kind: 'resume',
      path: home,
      fullId: FULL_ID,
      cause: 'crash',
      at: expect.any(String),
    };
    expect(readJournal(join(home, 'journal'))).toEqual([line, line]);
    const resume = ['--bg', '--resume', FULL_ID, MESSAGE];
    expect(calls(home).map(({ args }) => args)).toEqual([resume, resume]);
    expect(vi.mocked(console.log).mock.calls.flat()).toEqual([
      'toy-T-001-1 is resumed after a crash, 1 of 2',
      'toy-T-001-1 is resumed after a crash, 2 of 2',
    ]);
  });
});
