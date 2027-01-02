import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
import type { Project } from '../src/registry.ts';
import {
  type Launch,
  launchSession,
  listedSession,
  livenessOf,
  namedSession,
  nextName,
  pidOf,
  resumeSession,
  stopSession,
} from '../src/session-host.ts';
import { sessionSettings } from '../src/session-settings.ts';
import { calls, stubClaude } from './claude.ts';

const INSTANT = '2026-12-21T09:30:00.000Z';
const SHORT_ID = '12c837a3';
const FULL_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
const COPY_ID = 'c0b1c0b1';
const PURPOSE = 'F-005';
const PROMPT = '/craft:run F-005';
const FIRST_NAME = 'toy-F-005-1';
const LISTING_ARGS = ['agents', '--json', '--all'];
const FAILED_LAUNCHES = [
  {
    name: 'an untrusted checkout',
    mode: 'untrusted',
    message: 'Workspace not trusted.',
  },
  {
    name: 'a launch that prints no short id',
    mode: 'silent',
    message: 'no short id in the launch output',
  },
  {
    name: 'a session the listing lacks',
    mode: 'unlisted',
    message: 'no listed session has the short id 12c837a3',
  },
];
const START: Transition = { kind: 'start', path: '/work/toy', origin: 'cli' };
const SESSION: Transition = {
  kind: 'session',
  path: '/work/other',
  name: 'other-F-001-1',
  shortId: '544e751c',
  fullId: '544e751c-0357-4aa0-aa41-db1a822f8ee5',
};
const EARLIER_JOURNALS = [
  { name: 'a start event only', earlier: [START], expected: 'toy-F-005-1' },
  {
    name: 'a session of another project, a start',
    earlier: [SESSION, START],
    expected: 'toy-F-005-2',
  },
  {
    name: 'two sessions',
    earlier: [SESSION, SESSION],
    expected: 'toy-F-005-3',
  },
];

describe('launchSession', () => {
  let root: string;
  let home: string;
  let checkout: string;
  let project: Project;

  const launch = (claude: string): Launch => ({
    claude,
    home,
    project,
    name: FIRST_NAME,
    prompt: PROMPT,
    settings: sessionSettings(home, join(home, 'run-a1'), ['push=always'], {}),
  });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    checkout = join(root, 'checkout');
    mkdirSync(home);
    mkdirSync(checkout);
    project = {
      name: 'toy',
      path: checkout,
      backlog: 'BACKLOG.md',
      engine: 'craft',
      channel: 'slack',
      policy: {},
    };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(INSTANT);
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given a project and a home with no journal, When a session is launched, Then the journal holds the path of the project, its name, its short id and its full id', () => {
    // Arrange
    const sut = launchSession;

    // Act
    sut(launch(stubClaude(root, 'ok', FULL_ID)));

    // Assert
    expect(readJournal(join(home, 'journal'))).toEqual([
      {
        kind: 'session',
        path: checkout,
        name: FIRST_NAME,
        shortId: SHORT_ID,
        fullId: FULL_ID,
        at: INSTANT,
      },
    ]);
  });

  it('Given a project, When a session is launched, Then claude starts one background session in the checkout, then lists the sessions', () => {
    // Arrange
    const sut = launchSession;
    const given = launch(stubClaude(root, 'ok', FULL_ID));

    // Act
    sut(given);

    // Assert
    expect(calls(root).map(({ args, cwd }) => ({ args, cwd }))).toEqual([
      {
        args: [
          '--bg',
          '--name',
          FIRST_NAME,
          '--remote-control',
          '--settings',
          JSON.stringify(given.settings),
          PROMPT,
        ],
        cwd: checkout,
      },
      { args: LISTING_ARGS, cwd: checkout },
    ]);
  });

  it.each(EARLIER_JOURNALS)(
    'Given a journal holding $name, When the next session is named, Then its name is $expected',
    ({ earlier, expected }) => {
      // Arrange
      const sut = nextName;
      const journal = join(home, 'journal');
      for (const transition of earlier) appendEvent(journal, transition);

      // Act
      const result = sut(home, project, PURPOSE);

      // Assert
      expect(result).toBe(expected);
    },
  );

  it.each(FAILED_LAUNCHES)(
    'Given $name, When a session is launched, Then it throws and the journal stays absent',
    ({ mode, message }) => {
      // Arrange
      const sut = launchSession;

      // Act / Assert
      expect(() => sut(launch(stubClaude(root, mode, FULL_ID)))).toThrow(
        message,
      );
      expect(
        lstatSync(join(home, 'journal'), { throwIfNoEntry: false }),
      ).toBeUndefined();
    },
  );

  it('Given a claude that does not exist, When a session is launched, Then the error names the missing program', () => {
    // Arrange
    const sut = launchSession;
    const claude = join(root, 'missing');

    // Act / Assert
    expect(() => sut(launch(claude))).toThrow(
      expect.objectContaining({
        code: 'ENOENT',
        message: `spawnSync ${claude} ENOENT`,
      }),
    );
  });
});

describe('stopSession', () => {
  let root: string;
  let checkout: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    checkout = join(root, 'checkout');
    mkdirSync(checkout);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('Given a session and a cause, When it is stopped, Then claude stops that session in the checkout and the stop is journaled with its cause', () => {
    // Arrange
    const sut = stopSession;
    const claude = stubClaude(root, 'ok', FULL_ID);

    // Act
    sut(claude, root, { path: checkout, shortId: SHORT_ID }, 'pause');

    // Assert
    expect(calls(root).map(({ args, cwd }) => ({ args, cwd }))).toEqual([
      { args: ['stop', SHORT_ID], cwd: checkout },
    ]);
    expect(readJournal(join(root, 'journal'))).toEqual([
      {
        kind: 'stop',
        path: checkout,
        shortId: SHORT_ID,
        cause: 'pause',
        at: expect.any(String),
      },
    ]);
  });

  it('Given a claude that fails and prints nothing, When a session is stopped, Then the error is the failed command alone and nothing is journaled', () => {
    // Arrange
    const sut = stopSession;
    const claude = stubClaude(root, 'unstoppable', FULL_ID);

    // Act / Assert
    expect(() =>
      sut(claude, root, { path: checkout, shortId: SHORT_ID }, 'pause'),
    ).toThrow(
      expect.objectContaining({
        message: `Command failed: ${claude} stop ${SHORT_ID}`,
      }),
    );
    expect(readdirSync(root)).not.toContain('journal');
  });
});

describe('resumeSession', () => {
  let root: string;
  let checkout: string;

  const session = () => ({
    path: checkout,
    shortId: SHORT_ID,
    fullId: FULL_ID,
  });
  const lines = () => readJournal(join(root, 'journal'));
  const at = expect.any(String);
  const RETRY = { cause: 'retry', message: 'The key is rotated.' } as const;
  const NOTE = `note: session ${SHORT_ID} woke`;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    checkout = join(root, 'checkout');
    mkdirSync(checkout);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given a dead session, When it is resumed, Then claude resumes its full id in the checkout with the message and no option, and the resume is journaled with its cause', () => {
    // Arrange
    const sut = resumeSession;

    // Act
    sut(stubClaude(root, 'exited', FULL_ID), root, session(), RETRY);

    // Assert
    expect(calls(root).map(({ args, cwd }) => ({ args, cwd }))).toEqual([
      { args: ['--bg', '--resume', FULL_ID, RETRY.message], cwd: checkout },
    ]);
    expect(lines()).toEqual([
      { kind: 'resume', path: checkout, fullId: FULL_ID, cause: 'retry', at },
    ]);
  });

  it('Given a resume that starts a copy, When it answers, Then the copy is stopped and the stop is journaled with its cause', () => {
    // Arrange
    const sut = resumeSession;

    // Act
    sut(stubClaude(root, 'copied', FULL_ID), root, session(), RETRY);

    // Assert
    expect(calls(root).at(-1)).toMatchObject({
      args: ['stop', COPY_ID],
      cwd: checkout,
    });
    expect(lines()).toEqual([
      expect.objectContaining({ kind: 'resume' }),
      { kind: 'stop', path: checkout, shortId: COPY_ID, cause: 'copy', at },
    ]);
  });

  it('Given a claude that prints a note on its standard error, When a session is resumed, Then the note reaches the terminal', () => {
    // Arrange
    const sut = resumeSession;
    const claude = stubClaude(root, 'exited', FULL_ID);
    const stub = readFileSync(claude, 'utf8');
    writeFileSync(
      claude,
      stub.replace('exec', () => `echo '${NOTE}' >&2\nexec`),
    );
    const terminal = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    // Act
    sut(claude, root, session(), RETRY);

    // Assert
    expect(terminal.mock.calls).toEqual([[`${NOTE}\n`]]);
  });

  it('Given a claude that refuses, When a session is resumed, Then it throws and the resume is journaled', () => {
    // Arrange
    const sut = resumeSession;

    // Act / Assert
    expect(() =>
      sut(stubClaude(root, 'untrusted', FULL_ID), root, session(), RETRY),
    ).toThrow('Workspace not trusted.');
    expect(lines().map(({ kind }) => kind)).toEqual(['resume']);
  });

  it('Given a claude that refuses, When a session is resumed, Then what claude says reaches the terminal', () => {
    // Arrange
    const sut = resumeSession;
    const claude = stubClaude(root, 'untrusted', FULL_ID);
    const terminal = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    // Act
    const act = () => sut(claude, root, session(), RETRY);

    // Assert
    expect(act).toThrow();
    expect(terminal.mock.calls).toEqual([
      [expect.stringContaining('Workspace not trusted.')],
    ]);
  });
});

describe('namedSession', () => {
  const NAMELESS = { id: '0badc0de', sessionId: 'x' };
  const NAMED = { ...NAMELESS, name: FIRST_NAME };
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    {
      given: 'a session of that name after one with no name',
      listed: [NAMELESS, NAMED],
      expected: {
        kind: 'session',
        name: FIRST_NAME,
        shortId: '0badc0de',
        fullId: 'x',
      },
    },
    { given: 'no session', listed: [], expected: undefined },
    {
      given: 'a session of another name',
      listed: [{ ...NAMED, name: 'toy-F-005-10' }],
      expected: undefined,
    },
    { given: 'an entry with no name', listed: [NAMELESS], expected: undefined },
    {
      given: 'an interactive session of that name, with no short id',
      listed: [{ name: FIRST_NAME, sessionId: 'x' }],
      expected: undefined,
    },
    {
      given: 'a session of that name with no full id',
      listed: [{ name: FIRST_NAME, id: '0badc0de' }],
      expected: undefined,
    },
  ])(
    'Given a listing with $given, When a session is looked for by its name, Then it is $expected',
    ({ listed, expected }) => {
      // Arrange
      const sut = namedSession;
      const claude = join(root, 'claude');
      const answer = `#!/bin/sh\necho '${JSON.stringify(listed)}'\n`;
      writeFileSync(claude, answer, { mode: 0o755 });

      // Act
      const result = sut(claude, root, FIRST_NAME);

      // Assert
      expect(result).toEqual(expected && { ...expected, path: root });
    },
  );
});

describe('pidOf', () => {
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    { given: 'a session listed with a pid', mode: 'ok', expected: 4343 },
    {
      given: 'a session listed without a pid',
      mode: 'exited',
      expected: undefined,
    },
    { given: 'an empty listing', mode: 'gap', expected: undefined },
  ])(
    'Given $given, When its pid is read, Then it is $expected',
    ({ mode, expected }) => {
      // Arrange
      const sut = pidOf;

      // Act
      const result = sut(stubClaude(root, mode, FULL_ID, 4343), FULL_ID);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('livenessOf', () => {
  it.each([
    {
      given: 'a session listed with a pid',
      session: { pid: 4343, status: 'busy' },
      expected: 'alive',
    },
    {
      given: 'a session listed with a pid and no status',
      session: { pid: 4343 },
      expected: 'alive',
    },
    {
      given: 'a session listed with a pid and the state done',
      session: { pid: 4343, state: 'done' },
      expected: 'alive',
    },
    {
      given: 'a session listed without a pid and with the state failed',
      session: { state: 'failed' },
      expected: 'dead',
    },
    {
      given: 'a session listed without a pid and with the state stopped',
      session: { state: 'stopped' },
      expected: 'dead',
    },
    {
      given: 'a session listed without a pid and with the state done',
      session: { state: 'done' },
      expected: 'dead',
    },
    {
      given: 'a session listed without a pid and with the state blocked',
      session: { state: 'blocked' },
      expected: 'unknown',
    },
    {
      given: 'a session listed without a pid and with the state working',
      session: { state: 'working' },
      expected: 'unknown',
    },
    {
      given: 'a session listed without a pid and with no state',
      session: {},
      expected: 'unknown',
    },
    {
      given: 'a session listed without a pid and with a state nobody knows',
      session: { state: 'napping' },
      expected: 'unknown',
    },
    {
      given: 'a session the listing lacks',
      session: undefined,
      expected: 'unknown',
    },
  ])(
    'Given $given, When its liveness is read, Then it is $expected',
    ({ session, expected }) => {
      // Arrange
      const sut = livenessOf;

      // Act
      const result = sut(session);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('listedSession', () => {
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    {
      given: 'a session at work',
      mode: 'ok',
      expected: [FULL_ID, 4343, 'busy'],
    },
    {
      given: 'a session just after a restart of the supervisor',
      mode: 'restarted',
      expected: [FULL_ID, 4343, undefined],
    },
    {
      given: 'a session that ended',
      mode: 'exited',
      expected: [FULL_ID, undefined, undefined],
    },
  ])(
    'Given $given, When it is looked for by its full id, Then its entry is answered by one call',
    ({ mode, expected }) => {
      // Arrange
      const sut = listedSession;

      // Act
      const result = sut(stubClaude(root, mode, FULL_ID, 4343), FULL_ID);

      // Assert
      expect([result?.sessionId, result?.pid, result?.status]).toEqual(
        expected,
      );
      expect(calls(root).map(({ args }) => args)).toEqual([LISTING_ARGS]);
    },
  );

  it.each([
    { given: 'a session the listing lacks', mode: 'unlisted' },
    { given: 'an empty listing', mode: 'gap' },
  ])(
    'Given $given, When it is looked for by its full id, Then there is no entry',
    ({ mode }) => {
      // Arrange
      const sut = listedSession;

      // Act
      const result = sut(stubClaude(root, mode, FULL_ID), FULL_ID);

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it('Given a missing claude, When a session is looked for by its full id, Then there is no entry', () => {
    // Arrange
    const sut = listedSession;

    // Act
    const result = sut(join(root, 'missing'), FULL_ID);

    // Assert
    expect(result).toBeUndefined();
  });
});
