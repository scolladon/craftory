import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Journal from '../src/journal.ts';
import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import { type Start, start } from '../src/start.ts';
import { NO_HOLD } from './caffeinate.ts';
import { answerBefore, calls, keepCheck, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endProcess, startProcess } from './process.ts';
import { APPROVALS, CAPS, promptOf } from './scene.ts';
import { stateDirIn } from './session.ts';

type Cut = { readonly line: number; readonly when: 'before' | 'after' };

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const BLOCKED_ID = `aaaaaaa1${FULL_ID.slice(8)}`;
const ITEMS = ['T-001', 'T-002', 'T-003'];
const KILLED = 'craftory is killed';
const NAME = 'toy-T-001-1';
const NEXT_VERSION = '2.1.359';
const POLL_MS = 1000;
// A resume after a crash comes after more than 90 s.
const MAX_POLLS = 150;
const PULL_REQUEST = 'https://example.test/toy/pull/1';
const ATTEMPT_LINES = 8;
const RESUME_LINE = 3;
const RETRY_TEXT =
  'The owner has removed what blocked this run. Continue the same run to its end.';
const CRASH_TEXT =
  'Your session ended before the run did. Check the state of the work, then continue the same run to its end. If you were waiting for an answer from the owner, ask again: do not answer in their place.';
const WORDS = 'the token of the registry is set';
const cutting = vi.hoisted(
  (): { cut: Cut | undefined; lines: number; last: string } => ({
    cut: undefined,
    lines: 0,
    last: '',
  }),
);

// Nothing in src catches: a throw at a line leaves what a kill there leaves.
vi.mock('../src/journal.ts', async (original) => {
  const real = await original<typeof Journal>();
  const killAt = (when: Cut['when'], kind: string): void => {
    if (cutting.cut?.when !== when || cutting.cut.line !== cutting.lines)
      return;
    cutting.last = kind;
    throw new Error(KILLED);
  };
  return {
    ...real,
    appendEvent: (journal: string, transition: Transition) => {
      cutting.lines += 1;
      killAt('before', transition.kind);
      real.appendEvent(journal, transition);
      killAt('after', transition.kind);
    },
  };
});

const CUTS = Array.from(
  { length: ATTEMPT_LINES },
  (_, index) => index + 1,
).flatMap((line): readonly Cut[] => [
  { line, when: 'before' },
  { line, when: 'after' },
]);

describe('a retry', () => {
  let root: string;
  let home: string;
  let run: Start;
  let stateDir: string;

  const append = (event: Transition) =>
    appendEvent(join(home, 'journal'), event);
  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const sinceRetry = () => journal().slice(kinds().lastIndexOf('retry'));
  const retry = (message?: string) => {
    append({
      kind: 'retry',
      path: run.project.path,
      stateDir,
      origin: 'cli',
      ...(message === undefined ? {} : { message }),
    });
    cutting.lines = 0;
  };
  const resumeCalls = () =>
    calls(root)
      .map(({ args }) => args)
      .filter(([, option]) => option === '--resume');
  const launchesOf = (item: string) =>
    calls(root).filter(
      ({ args }) =>
        args[0] === '--bg' &&
        args[1] !== '--resume' &&
        args.at(-1) === promptOf(item),
    );
  const toEnd = async (started: Promise<void>): Promise<string> => {
    let end: string | undefined;
    started.then(
      () => {
        end = 'ended';
      },
      (error: Error) => {
        end = error.message;
      },
    );
    for (let poll = 0; poll < MAX_POLLS && end === undefined; poll += 1)
      await vi.advanceTimersByTimeAsync(POLL_MS);
    return end ?? 'still waiting';
  };
  // The lines of another process come while `claude` answers a command that holds this word.
  const meanwhile = (word: string, ...events: readonly Transition[]) => {
    const lines = join(root, 'meanwhile');
    const at = new Date().toISOString();
    writeFileSync(
      lines,
      events.map((event) => `${JSON.stringify({ ...event, at })}\n`).join(''),
    );
    const write = `cat '${lines}' >> '${join(home, 'journal')}'; : > '${lines}'`;
    const stub = readFileSync(run.claude, 'utf8');
    writeFileSync(
      run.claude,
      stub.replace(
        'exec',
        () => `case " $* " in *' ${word} '*) ${write};; esac\nexec`,
      ),
    );
  };
  // A session that the owner attached: its process lives on after `claude stop`, which ends its listing.
  const attach = () => {
    const attached = startProcess();
    const stopped = join(root, 'stopped');
    const listing = JSON.stringify([
      { id: 'aaaaaaa1', sessionId: BLOCKED_ID, pid: attached.pid },
    ]);
    const stub = readFileSync(run.claude, 'utf8');
    writeFileSync(
      run.claude,
      stub.replace(
        'exec',
        () =>
          `[ "$1" = stop ] && : > '${stopped}'\n[ "$1" = agents ] && [ ! -e '${stopped}' ] && echo '${listing}' && exit 0\nexec`,
      ),
    );
    const exit = async () => {
      writeFileSync(run.claude, stub);
      await endProcess(attached);
    };
    return exit;
  };

  beforeEach(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    keepCheck(home);
    publish(
      createAuthor(root, 'main'),
      'BACKLOG.md',
      ITEMS.map((id) => `- [ ] **${id}** Item\n  - deps: none\n`).join(''),
    );
    const path = join(root, 'toy');
    git(root, 'clone', remoteIn(root), path);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.spyOn(console, 'log').mockReturnValue();
    run = {
      ...NO_HOLD,
      claude: stubClaude(root, 'blocked', FULL_ID),
      gh: stubGh(root, {
        state: 'MERGED',
        url: PULL_REQUEST,
      }),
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
    cutting.cut = undefined;
    for (const item of ITEMS)
      append({ kind: 'accept', path, item, origin: 'cli' });
    await toEnd(start(run));
    stateDir = stateDirIn(launchesOf('T-001')[0]?.args ?? []);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given a blocked item, When it is retried, Then it ends finished in the same session and the same state directory, launched once', async () => {
    // Arrange
    const sut = start;
    retry();

    // Act
    const result = await toEnd(sut(run));

    // Assert
    expect(result).toBe('ended');
    expect(resumeCalls()).toEqual([
      ['--bg', '--resume', BLOCKED_ID, RETRY_TEXT],
    ]);
    expect(launchesOf('T-001')).toHaveLength(1);
    expect(
      sinceRetry()
        .map(({ kind }) => kind)
        .slice(0, 11),
    ).toEqual([
      'retry',
      'start',
      'stop',
      'resume',
      'status',
      'done',
      'stop',
      'settled',
      'run',
      'cuts',
      'launch',
    ]);
    expect(readFileSync(join(stateDir, 'status'), 'utf8')).toBe(
      `FINISHED ${PULL_REQUEST}\n`,
    );
    expect(sinceRetry()).toContainEqual(
      expect.objectContaining({ kind: 'resume', cause: 'retry' }),
    );
    expect(console.log).toHaveBeenCalledWith(`${NAME} is resumed by a retry`);
  });

  it('Given a blocked item and cut modes changed since its launch, When it is retried, Then its session is resumed with no cut mode, and each item launched after it takes its own', async () => {
    // Arrange
    const sut = start;
    const cutModes = {
      'cut-mode': 'compact',
      'cut-mode-T-001': 'compact',
      'cut-mode-T-003': 'continue',
    };
    retry();

    // Act
    const result = await toEnd(
      sut({ ...run, project: { ...run.project, cutModes } }),
    );

    // Assert
    const launched = journal().flatMap((line) =>
      line.kind === 'launch' ? [[line.item, line.flags.at(-1)]] : [],
    );
    expect(result).toBe('ended');
    expect(resumeCalls()).toEqual([
      ['--bg', '--resume', BLOCKED_ID, RETRY_TEXT],
    ]);
    expect(launched).toEqual([
      ['T-001', 'continue'],
      ['T-002', 'compact'],
      ['T-003', 'continue'],
    ]);
  });

  it('Given an item that halted its project, When it is retried, Then the halt ends and the next item is launched', async () => {
    // Arrange
    const sut = start;
    const { path } = run.project;
    append({ kind: 'halted', path, item: 'T-001', reason: 'DONE' });
    retry();

    // Act
    const result = await toEnd(sut(run));

    // Assert
    expect(result).toBe('ended');
    expect(resumeCalls()).toHaveLength(1);
    expect(launchesOf('T-002')).toHaveLength(1);
  });

  it('Given a CLI that runs no hook any more, When a blocked item is retried, Then its session is not stopped and its status stays, until the CLI is sound', async () => {
    // Arrange
    const sut = start;
    retry();
    stubClaude(root, 'hookless', FULL_ID, undefined, NEXT_VERSION);

    // Act
    const refused = await toEnd(sut(run));
    const kindsOnFailure = sinceRetry().map(({ kind }) => kind);
    const statusOnFailure = existsSync(join(stateDir, 'status'));
    stubClaude(root, 'faithful', FULL_ID, undefined, NEXT_VERSION);
    const end = await toEnd(sut(run));

    // Assert
    expect(refused).toBe(
      'toy is halted: claude 2.1.359: no hook ran in a background session',
    );
    expect(kindsOnFailure).toEqual(['retry', 'start', 'state']);
    expect(statusOnFailure).toBe(true);
    expect(end).toBe('ended');
    expect(
      resumeCalls().filter(([, , fullId]) => fullId === BLOCKED_ID),
    ).toHaveLength(1);
  });

  it.each([
    {
      event: 'a newer start',
      kind: 'start' as const,
      end: 'a newer craftory start took over toy',
    },
    {
      event: 'a cut of the run',
      kind: 'blocked' as const,
      end: 'ended',
    },
  ])(
    'Given $event that comes while the CLI is checked, When the check has passed, Then the session of the retry is neither stopped nor resumed, and its status stays',
    async ({ kind, end }) => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      retry();
      stubClaude(root, 'faithful', FULL_ID, undefined, NEXT_VERSION);
      meanwhile(
        'stop',
        kind === 'start'
          ? { kind, path, origin: 'cli' }
          : { kind, path, item: 'T-001', reason: 'cut' },
      );

      // Act
      const result = await toEnd(sut(run));

      // Assert
      expect(result).toBe(end);
      expect(
        sinceRetry().filter(
          (event) => event.kind === 'stop' && event.cause === 'retry',
        ),
      ).toEqual([]);
      expect(resumeCalls().map(([, , fullId]) => fullId)).not.toContain(
        BLOCKED_ID,
      );
      expect(existsSync(join(stateDir, 'status'))).toBe(true);
    },
  );

  it('Given a pause --now that comes while the CLI is checked, When the check has passed, Then nothing is resumed, and the next start carries the retry out', async () => {
    // Arrange
    const sut = start;
    const { project } = run;
    const resumesOfRetry = () =>
      resumeCalls().filter(([, , fullId]) => fullId === BLOCKED_ID).length;
    retry();
    const claude = stubClaude(
      root,
      'faithful',
      FULL_ID,
      undefined,
      NEXT_VERSION,
    );
    answerBefore(claude, root, { agents: { text: '[]' } });
    const started = sut(run);
    started.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(POLL_MS);

    // Act
    append({ kind: 'pause', path: project.path, origin: 'cli' });
    await cutRun(claude, home, project);
    stubClaude(root, 'faithful', FULL_ID, undefined, NEXT_VERSION);
    const paused = await toEnd(started);
    const whilePaused = resumesOfRetry();
    const end = await toEnd(sut(run));

    // Assert
    expect(paused).toBe(
      'craftory pause came before the resume of T-001: craftory start goes on',
    );
    expect(whilePaused).toBe(0);
    expect(end).toBe('ended');
    expect(resumesOfRetry()).toBe(1);
  });

  it.each(['park', 'skip'] as const)(
    'Given a %s of the item that comes while the CLI is checked, When the check has passed, Then the retry is carried out',
    async (kind) => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      retry();
      stubClaude(root, 'faithful', FULL_ID, undefined, NEXT_VERSION);
      meanwhile('stop', { kind, path, item: 'T-001', origin: 'cli' });

      // Act
      const result = await toEnd(sut(run));

      // Assert
      expect(result).toBe('ended');
      expect(kinds()).toContain(kind);
      expect(
        resumeCalls().filter(([, , fullId]) => fullId === BLOCKED_ID),
      ).toHaveLength(1);
    },
  );

  it('Given an old session that Claude Code no longer lists, When its item is retried, Then start says that the stop failed and resumes nothing', async () => {
    // Arrange
    const sut = start;
    retry();
    stubClaude(root, 'forgotten', FULL_ID);

    // Act
    const result = await toEnd(sut(run));

    // Assert
    expect(result).toContain('No session matching');
    expect(resumeCalls()).toEqual([]);
  });

  it('Given a retry with the words of the owner, When the session is resumed, Then they follow the fixed text in one argument', async () => {
    // Arrange
    const sut = start;
    const words = 'it\'s "done": $HOME holds the key, see `pwd`';
    retry(words);

    // Act
    await toEnd(sut(run));

    // Assert
    expect(resumeCalls()).toEqual([
      ['--bg', '--resume', BLOCKED_ID, `${RETRY_TEXT}\n\n${words}`],
    ]);
  });

  it('Given a blocked item whose session is alive, When it is retried, Then nothing is resumed until its process has exited', async () => {
    // Arrange
    const sut = start;
    const exit = attach();
    retry();

    // Act
    const started = sut(run);
    started.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    const whileAlive = sinceRetry().flatMap((event) =>
      event.kind === 'stop' ? [event.cause] : [event.kind],
    );
    await exit();
    const result = await toEnd(started);

    // Assert
    expect(whileAlive).toEqual(['retry', 'start', 'retry']);
    expect(result).toBe('ended');
    expect(resumeCalls()).toHaveLength(1);
  });

  it('Given a retried item that ended blocked again, When it is retried once more, Then its session is resumed with the new words', async () => {
    // Arrange
    const sut = start;
    const { path } = run.project;
    retry('the first words');
    append({ kind: 'resume', path, fullId: BLOCKED_ID, cause: 'retry' });
    append({ kind: 'blocked', path, item: 'T-001', reason: 'red again' });
    append({ kind: 'settled', path, stateDir });
    retry(WORDS);

    // Act
    const result = await toEnd(sut(run));

    // Assert
    expect(result).toBe('ended');
    expect(resumeCalls()).toEqual([
      ['--bg', '--resume', BLOCKED_ID, `${RETRY_TEXT}\n\n${WORDS}`],
    ]);
  });

  it('Given a newer start that comes while the process is looked for, When this one goes on, Then it stops nothing and resumes nothing', async () => {
    // Arrange
    const sut = start;
    const { path } = run.project;
    retry();
    meanwhile('agents', { kind: 'start', path, origin: 'cli' });

    // Act
    const result = await toEnd(sut(run));

    // Assert
    expect(result).toBe('a newer craftory start took over toy');
    expect(sinceRetry().map(({ kind }) => kind)).toEqual([
      'retry',
      'start',
      'start',
    ]);
    expect(calls(root).at(-1)?.args[0]).toBe('agents');
  });

  it('Given a run that is cut while its session is resumed, When the resume has answered, Then the session is stopped at once', async () => {
    // Arrange
    const sut = start;
    const { path } = run.project;
    retry();
    meanwhile('--resume', {
      kind: 'blocked',
      path,
      item: 'T-001',
      reason: 'cut',
    });

    // Act
    await toEnd(sut(run));

    // Assert
    const args = calls(root).map((call) => call.args);
    const resumedAt = args.findIndex(([, option]) => option === '--resume');
    expect(args[resumedAt + 1]).toEqual(['stop', 'aaaaaaa1']);
  });

  it.each(CUTS)(
    'Given craftory killed $when line $line of a retry, When it is started again, Then the session is resumed once and T-001 is launched once',
    async (cut) => {
      // Arrange
      const sut = start;
      retry(WORDS);
      cutting.cut = cut;
      const killed = await toEnd(sut(run));
      cutting.cut = undefined;
      // Killed between the resume line and `claude`, the dead session is resumed as a crash.
      const isWordsLost = cut.line === RESUME_LINE && cut.when === 'after';

      // Act
      const ended = await toEnd(sut(run));

      // Assert
      const seen = {
        killed,
        ended,
        resumes: resumeCalls().map((args) => args.at(-1)),
        launches: launchesOf('T-001').length,
        done: kinds().filter((kind) => kind === 'done').length,
      };
      expect(seen, cutting.last).toEqual({
        killed: KILLED,
        ended: 'ended',
        resumes: [isWordsLost ? CRASH_TEXT : `${RETRY_TEXT}\n\n${WORDS}`],
        launches: 1,
        done: 3,
      });
    },
  );

  describe('that waits for the exit of the session', () => {
    const FINDING = 'BLOCKED review: a finding is left';

    it.each([
      {
        event: 'the project is paused now',
        happen: () => cutRun(run.claude, home, run.project),
        end: 'ended',
        reasons: ['cut by craftory pause --now'],
      },
      {
        event: 'the session writes a new status',
        happen: async () => writeFileSync(join(stateDir, 'status'), FINDING),
        end: 'ended',
        reasons: [FINDING],
      },
      {
        event: 'a newer start comes',
        happen: async () =>
          append({ kind: 'start', path: run.project.path, origin: 'cli' }),
        end: 'a newer craftory start took over toy',
        reasons: [],
      },
    ])(
      'Given $event, When the process has exited, Then nothing is resumed',
      async ({ happen, end, reasons }) => {
        // Arrange
        const sut = start;
        const exit = attach();
        retry();
        const started = sut(run);
        started.catch(() => undefined);
        await vi.advanceTimersByTimeAsync(POLL_MS);
        const happening = happen();

        // Act
        await exit();
        await toEnd(happening);
        const result = await toEnd(started);

        // Assert
        expect(result).toBe(end);
        expect(resumeCalls()).toEqual([]);
        expect(
          sinceRetry().flatMap((event) =>
            event.kind === 'blocked' ? [event.reason] : [],
          ),
        ).toEqual(reasons);
      },
    );
  });
});
