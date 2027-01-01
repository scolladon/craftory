import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import type * as Journal from '../src/journal.ts';
import type { JournalEvent, Transition } from '../src/journal.ts';
import type { Start } from '../src/start.ts';
import { NO_HOLD } from './caffeinate.ts';
import { type Call, calls, keepCheck, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endProcess, startProcess } from './process.ts';

export type Cut = {
  readonly when: 'before' | 'after';
  readonly line: number;
  readonly kind: string;
};

export const ITEMS = ['T-001', 'T-002', 'T-003'];
// The run key that the recorded transcript holds.
export const RUN_ID = 'reverse-text';
export const POLL_MS = 1000;
export const PULL_REQUEST = 'https://example.test/toy/pull/1';
const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
// A resume after a crash comes after more than 90 s.
const MAX_POLLS = 150;
const CRAFT_COMMAND = '/craft:run';
const BACKLOG = ITEMS.map(
  (id) => `- [ ] **${id}** Item\n  - deps: none\n`,
).join('');
// Written by hand: a test must not repeat what src computes.
const POLICY_FLAGS =
  '--policy push=always --policy propose=always --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always --boundaries continue';

export const APPROVALS = {
  push: 'always',
  propose: 'always',
  integrate: 'never',
  teardown: 'never',
  'external-send': 'never',
  'backlog-write': 'always',
};

// One turn of the recorded transcript has 87,598 tokens.
export const CAPS = { item: 20_000_000, system: 1_000_000 };

// The prompt of an item of a project that holds APPROVALS and no cut mode.
export const promptOf = (item: string): string =>
  `${CRAFT_COMMAND} ${POLICY_FLAGS} ${item}`;

// The stub gives this id to the session of the launch of this number.
export const sessionIdOf = (session: number): string =>
  `aaaaaaa${session}${FULL_ID.slice(8)}`;

// The kill comes at this line of the journal, counted from `cutAt`.
const cutting: { cut: Cut | undefined; lines: number } = {
  cut: undefined,
  lines: 0,
};

export const cutAt = (cut: Cut | undefined): void => {
  cutting.cut = cut;
  cutting.lines = 0;
};

const killAt = (when: Cut['when'], kind: string): void => {
  const { cut, lines } = cutting;
  if (cut?.when === when && cut.line === lines)
    throw new Error(`killed ${when} ${kind}`);
};

// Nothing in src catches: a throw at a line leaves what a kill there leaves.
// For the factory of a mock of src/journal.ts, so this file imports only types of src.
export const withCuts = (real: typeof Journal): typeof Journal => ({
  ...real,
  appendEvent: (journal, transition) => {
    cutting.lines += 1;
    killAt('before', transition.kind);
    real.appendEvent(journal, transition);
    killAt('after', transition.kind);
  },
});

const isCleanup = ({ args }: Call): boolean =>
  args[1] === '--name' &&
  args.at(-2) !== '--settings' &&
  !args.at(-1)?.startsWith(CRAFT_COMMAND);

// Three accepted items, a checkout, and what the first run leaves: a worktree and a branch.
export const openScene = (
  mode: string,
  state = 'MERGED',
  backlog = BACKLOG,
) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
  const home = join(root, 'home');
  const path = join(root, 'toy');
  const journalFile = join(home, 'journal');
  mkdirSync(home);
  keepCheck(home);
  publish(createAuthor(root, 'main'), 'BACKLOG.md', backlog);
  git(root, 'clone', remoteIn(root), path);
  git(path, 'worktree', 'add', `../toy-${RUN_ID}`, '-b', `feat/${RUN_ID}`);
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
  vi.spyOn(console, 'log').mockReturnValue();
  cutAt(undefined);

  const run: Start = {
    ...NO_HOLD,
    claude: stubClaude(root, mode, FULL_ID),
    gh: stubGh(root, { state, url: PULL_REQUEST }),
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
  const append = (event: Transition): void =>
    appendFileSync(
      journalFile,
      `${JSON.stringify({ ...event, at: new Date().toISOString() })}\n`,
    );
  const journal = (): readonly JournalEvent[] =>
    readFileSync(journalFile, 'utf8')
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line));
  for (const item of ITEMS)
    append({ kind: 'accept', path, item, origin: 'cli' });

  // A session that the owner attached: its process lives on after `claude stop`, which ends its listing.
  const attach = (session: number) => {
    const attached = startProcess();
    const stopped = join(root, 'stopped');
    const sessionId = sessionIdOf(session);
    const id = sessionId.slice(0, 8);
    const listing = JSON.stringify([{ id, sessionId, pid: attached.pid }]);
    const stub = readFileSync(run.claude, 'utf8');
    writeFileSync(
      run.claude,
      stub.replace(
        'exec',
        () =>
          `[ "$1" = stop ] && : > '${stopped}'\n[ "$1" = agents ] && [ ! -e '${stopped}' ] && echo '${listing}' && exit 0\nexec`,
      ),
    );
    return async (): Promise<void> => {
      writeFileSync(run.claude, stub);
      await endProcess(attached);
    };
  };

  // The lines of another process come once, while `claude` answers this command.
  const meanwhile = (command: string, ...events: readonly Transition[]) => {
    const lines = join(root, 'meanwhile');
    const at = new Date().toISOString();
    writeFileSync(
      lines,
      events.map((event) => `${JSON.stringify({ ...event, at })}\n`).join(''),
    );
    const write = `cat '${lines}' >> '${journalFile}'; : > '${lines}'`;
    const stub = readFileSync(run.claude, 'utf8');
    writeFileSync(
      run.claude,
      stub.replace(
        'exec',
        () => `[ "$1" = ${command} ] && { ${write}; }\nexec`,
      ),
    );
  };

  return {
    root,
    home,
    meanwhile,
    path,
    run,
    append,
    journal,
    attach,
    kinds: () => journal().map(({ kind }) => kind),
    printed: () => vi.mocked(console.log).mock.calls.flat(),
    answerAs: (next: string, version?: string) =>
      stubClaude(root, next, FULL_ID, undefined, version),
    decide: (next: string) => stubGh(root, { state: next, url: PULL_REQUEST }),
    cleanups: () =>
      calls(root)
        .filter(isCleanup)
        .map(({ args }) => args),
    launchesOf: (item: string) =>
      calls(root)
        .map(({ args }) => args)
        .filter((args) => args.at(-1) === promptOf(item)),
    // The launches of anything while the hand-off before them had no `settled` line.
    earlyLaunches: () =>
      journal()
        .filter(({ kind }) => ['launch', 'cleanup', 'settled'].includes(kind))
        .filter(
          ({ kind }, index, steps) =>
            kind !== 'settled' &&
            index > 0 &&
            steps[index - 1]?.kind !== 'settled',
        ),
    leftInGit: () => ({
      worktrees: git(path, 'worktree', 'list').trimEnd().split('\n').length,
      branch: git(path, 'branch', '--list', `feat/${RUN_ID}`).trim(),
    }),
    close: () => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      rmSync(root, { recursive: true, force: true });
    },
  };
};

export type Scene = ReturnType<typeof openScene>;

export const nextPolls = (polls: number) =>
  vi.advanceTimersByTimeAsync(polls * POLL_MS);

// The message of the error that ends a start, else `ended`.
export const toEnd = async (started: Promise<void>): Promise<string> => {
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
    await nextPolls(1);
  return end ?? 'still waiting';
};
