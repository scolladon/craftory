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
import {
  type CraftLaunch,
  findRunId,
  joinedRun,
  launchCraft,
  launchJoin,
  recordRunId,
  runIdIfAny,
} from '../src/craft.ts';
import type { Join } from '../src/hand-off.ts';
import { isHookCopyChanged } from '../src/hook-copy.ts';
import { readJournal } from '../src/journal.ts';
import { recordEvent } from '../src/recorder.ts';
import { sessionSettings } from '../src/session-settings.ts';
import { calls, stubClaude } from './claude.ts';
import { settingsIn } from './session.ts';

const INSTANT = '2026-12-21T09:30:00.000Z';
const SHORT_ID = '92888960';
const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const OTHER_FULL_ID = '544e751c-0357-4aa0-aa41-db1a822f8ee5';
const ITEM = 'T-001';
const OTHER_KEY =
  'other-run@2026-12-20T08:00:00Z /toy/.git/craft-runs/other-run.md';
const FIXTURE = readFileSync(
  join(
    import.meta.dirname,
    '..',
    'docs',
    'probes',
    'PB7',
    'transcript-run-key.jsonl',
  ),
  'utf8',
);
const [CALL_LINE = '', RESULT_LINE = ''] = FIXTURE.split('\n');
const KEY_ID = 'reverse-text';
const KEY_STDOUT: string = JSON.parse(RESULT_LINE).toolUseResult.stdout;

const printed = (stdout: string): string =>
  JSON.stringify({ type: 'user', toolUseResult: { stdout } });

// A session ends each line that it wrote whole.
const linesOf = (...lines: readonly string[]): string =>
  lines.map((line) => `${line}\n`).join('');

const prompted = (content: string): string =>
  JSON.stringify({ type: 'user', message: { role: 'user', content } });

const LAUNCHES = [
  {
    name: 'the six approvals',
    settled: {
      policy: {
        push: 'always',
        propose: 'always',
        integrate: 'always',
        teardown: 'always',
        'external-send': 'always',
        'backlog-write': 'never',
      },
    },
    entries: [
      'push=always',
      'propose=always',
      'integrate=always',
      'teardown=always',
      'external-send=always',
      'backlog-write=never',
    ],
    config: [],
  },
  {
    name: 'a policy that lacks actions and a config name',
    settled: { policy: { propose: 'always', push: 'always' }, config: 'toy' },
    entries: [
      'push=always',
      'propose=always',
      'integrate=never',
      'teardown=never',
      'external-send=never',
      'backlog-write=always',
    ],
    config: ['--config', 'toy'],
  },
  {
    name: 'an empty policy',
    settled: { policy: {} },
    entries: [
      'push=never',
      'propose=never',
      'integrate=never',
      'teardown=never',
      'external-send=never',
      'backlog-write=always',
    ],
    config: [],
  },
];
const CUT_MODES = [
  { given: 'compact', cutModes: { 'cut-mode': 'compact' }, mode: 'compact' },
  { given: 'continue', cutModes: { 'cut-mode': 'continue' }, mode: 'continue' },
  {
    given: 'auto, typed by hand',
    cutModes: { 'cut-mode': 'auto' },
    mode: 'continue',
  },
  {
    given: 'compact with one more flag, typed by hand',
    cutModes: { 'cut-mode': 'compact --policy integrate=always' },
    mode: 'continue',
  },
  {
    given: 'not set, and compact for the item',
    cutModes: { 'cut-mode-T-001': 'compact' },
    mode: 'compact',
  },
  {
    given: 'continue, and compact for the item',
    cutModes: { 'cut-mode': 'continue', 'cut-mode-T-001': 'compact' },
    mode: 'compact',
  },
  {
    given: 'compact, and continue for the item',
    cutModes: { 'cut-mode': 'compact', 'cut-mode-T-001': 'continue' },
    mode: 'continue',
  },
  {
    given: 'not set, and compact for another item',
    cutModes: { 'cut-mode-T-002': 'compact' },
    mode: 'continue',
  },
  {
    given: 'compact, and auto typed by hand for the item',
    cutModes: { 'cut-mode': 'compact', 'cut-mode-T-001': 'auto' },
    mode: 'compact',
  },
];
// A repeatable draw: the same seed gives the same mixes.
const randomFrom = (seed: number) => {
  let state = seed;
  return (bound: number): number => {
    state = (state * 48_271) % 2_147_483_647;
    return state % bound;
  };
};
// What the first session of a split run left.
const JOIN_PROMPT = readFileSync(
  join(
    import.meta.dirname,
    '..',
    'docs',
    'probes',
    'PB8',
    'state-1-resume.prompt.txt',
  ),
  'utf8',
);
const JOINED_ID = 'swap-case-text';
const JOIN_ENTRIES = [
  'push=always',
  'propose=always',
  'integrate=never',
  'teardown=never',
  'external-send=never',
  'backlog-write=always',
];
const SESSION = { fullId: FULL_ID, at: INSTANT };
const TRANSCRIPTS = [
  { name: 'the run key opening a stdout', transcript: FIXTURE },
  {
    name: 'other output before the run key',
    transcript: linesOf(printed(`ls: no such file\n${KEY_STDOUT}`)),
  },
  {
    name: "another run's key printed later",
    transcript: `${RESULT_LINE}\n${printed(OTHER_KEY)}\n`,
  },
  {
    name: "another run's key inside an earlier line",
    transcript: `${printed(`see ${OTHER_KEY}`)}\n${RESULT_LINE}\n`,
  },
  {
    name: "another run's key in an earlier prompt",
    transcript: `${prompted(OTHER_KEY)}\n${RESULT_LINE}\n`,
  },
];

describe('craft', () => {
  let root: string;
  let home: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(INSTANT);
    vi.stubEnv('CRAFT_DRIVER_STATE', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  describe('launchCraft', () => {
    let launch: CraftLaunch;

    beforeEach(() => {
      const checkout = join(root, 'checkout');
      mkdirSync(checkout);
      launch = {
        claude: stubClaude(root, 'ok', FULL_ID),
        home,
        project: {
          name: 'toy',
          path: checkout,
          backlog: 'BACKLOG.md',
          engine: 'craft',
          channel: 'slack',
          policy: { push: 'always' },
        },
        item: ITEM,
        stateDir: join(home, 'run-a1'),
      };
    });

    it.each(LAUNCHES)(
      'Given a project with $name, When craft is launched, Then the prompt holds one flag for each action, in order, then the cut mode, and the journal holds the launch with the same six approvals, then the session',
      ({ settled, entries, config }) => {
        // Arrange
        const sut = launchCraft;
        const flags = [
          ...entries.flatMap((entry) => ['--policy', entry]),
          '--boundaries',
          'continue',
          ...config,
        ];
        const prompt = `/craft:run ${flags.join(' ')} T-001`;

        // Act
        sut({ ...launch, project: { ...launch.project, ...settled } });

        // Assert
        expect(calls(root)[0]?.args.at(-1)).toBe(prompt);
        expect(readJournal(join(home, 'journal'))).toEqual([
          {
            kind: 'launch',
            path: launch.project.path,
            name: 'toy-T-001-1',
            item: ITEM,
            prompt,
            flags,
            approvals: Object.fromEntries(
              entries.map((entry) => entry.split('=')),
            ),
            stateDir: launch.stateDir,
            hooks: expect.stringMatching(/^[0-9a-f]{64}$/),
            at: INSTANT,
          },
          {
            kind: 'session',
            path: launch.project.path,
            name: 'toy-T-001-1',
            shortId: SHORT_ID,
            fullId: FULL_ID,
            at: INSTANT,
          },
        ]);
      },
    );

    it.each(LAUNCHES)(
      'Given a project with $name, When craft is launched, Then the settings hold the state directory and the same six approvals',
      ({ settled, entries }) => {
        // Arrange
        const sut = launchCraft;

        // Act
        sut({ ...launch, project: { ...launch.project, ...settled } });

        // Assert
        const args = calls(root)[0]?.args ?? [];
        const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '');
        expect(settings).toEqual(
          sessionSettings(home, launch.stateDir, entries, {}),
        );
        expect(settings.env).toEqual({
          CRAFT_DRIVER_STATE: launch.stateDir,
          ANTHROPIC_API_KEY: '',
        });
      },
    );

    it('Given a project with an auto-compact window, When craft is launched, Then the settings hold it and the launch line does not', () => {
      // Arrange
      const sut = launchCraft;
      const project = { ...launch.project, autoCompactWindow: 200_000 };

      // Act
      sut({ ...launch, project });

      // Assert
      const settings = settingsIn(calls(root)[0]?.args ?? []);
      const [line] = readJournal(join(home, 'journal'));
      expect(settings.autoCompactWindow).toBe(200_000);
      expect(line?.kind).toBe('launch');
      expect(line).not.toHaveProperty('autoCompactWindow');
    });

    it('Given a project with no auto-compact window, When craft is launched, Then the settings hold no such key', () => {
      // Arrange
      const sut = launchCraft;

      // Act
      sut(launch);

      // Assert
      const settings = settingsIn(calls(root)[0]?.args ?? []);
      expect(settings).not.toHaveProperty('autoCompactWindow');
    });

    it('Given a project record with an auto-compact window under 100000 tokens, When craft is launched, Then the settings hold no such key', () => {
      // Arrange
      const sut = launchCraft;
      const project = { ...launch.project, autoCompactWindow: 99_999 };

      // Act
      sut({ ...launch, project });

      // Assert
      const settings = settingsIn(calls(root)[0]?.args ?? []);
      expect(settings).not.toHaveProperty('autoCompactWindow');
    });

    it.each(CUT_MODES)(
      'Given a project whose cut mode is $given, When craft is launched, Then the prompt and the flags of the launch hold $mode, before the config name',
      ({ cutModes, mode }) => {
        // Arrange
        const sut = launchCraft;
        const project = { ...launch.project, config: 'toy', cutModes };

        // Act
        sut({ ...launch, project });

        // Assert
        const ending = ['--boundaries', mode, '--config', 'toy'];
        const [line] = readJournal(join(home, 'journal'));
        if (line?.kind !== 'launch')
          throw new Error('no launch in the journal');
        expect(calls(root)[0]?.args.at(-1)).toBe(line.prompt);
        expect(line.prompt).toMatch(
          new RegExp(` backlog-write=always ${ending.join(' ')} T-001$`),
        );
        expect(line.flags.slice(-ending.length)).toEqual(ending);
      },
    );

    it('Given an item, When craft is launched, Then the copy of its hooks is there before claude is called, and the launch line holds its hash', () => {
      // Arrange
      const sut = launchCraft;
      const seen = join(root, 'seen');
      const stub = readFileSync(launch.claude, 'utf8');
      writeFileSync(
        launch.claude,
        stub.replace(
          'exec',
          () => `ls '${join(home, 'hooks', 'run-a1')}' > '${seen}'\nexec`,
        ),
      );

      // Act
      sut(launch);

      // Assert
      const line = readJournal(join(home, 'journal')).find(
        (event) => event.kind === 'launch',
      );
      if (line === undefined) throw new Error('no launch in the journal');
      expect(readFileSync(seen, 'utf8')).toContain('guard-call.ts');
      expect(isHookCopyChanged(home, line)).toBe(false);
    });

    it('Given an untrusted checkout, When craft is launched, Then it throws and the journal holds the launch only', () => {
      // Arrange
      const sut = launchCraft;
      const claude = stubClaude(root, 'untrusted', FULL_ID);

      // Act / Assert
      expect(() => sut({ ...launch, claude })).toThrow(
        'Workspace not trusted.',
      );
      expect(
        readJournal(join(home, 'journal')).map(({ kind }) => kind),
      ).toEqual(['launch']);
    });

    it('Given a state directory that holds a status, When craft is launched, Then it throws, nothing is journaled and claude is not called', () => {
      // Arrange
      const sut = launchCraft;
      const { stateDir } = launch;
      mkdirSync(stateDir);
      writeFileSync(join(stateDir, 'status'), 'BLOCKED build: tests are red\n');

      // Act / Assert
      expect(() => sut(launch)).toThrow(
        `the state directory already holds a status: ${stateDir}`,
      );
      expect(readdirSync(home)).toEqual(['run-a1']);
      expect(readdirSync(root)).not.toContain('calls');
    });

    it('Given an environment with no state directory, When craft is launched, Then the environment of claude holds none', () => {
      // Arrange
      const sut = launchCraft;

      // Act
      sut(launch);

      // Assert
      const names = calls(root)[0]?.env;
      expect(names).toContain('PATH');
      expect(names).not.toContain('CRAFT_DRIVER_STATE');
    });
  });

  describe('launchJoin', () => {
    let host: Pick<CraftLaunch, 'claude' | 'home' | 'project'>;
    let due: Join;

    beforeEach(() => {
      const checkout = join(root, 'checkout');
      mkdirSync(checkout);
      host = {
        claude: stubClaude(root, 'ok', FULL_ID),
        home,
        project: {
          name: 'toy',
          path: checkout,
          backlog: 'BACKLOG.md',
          engine: 'craft',
          channel: 'slack',
          policy: { push: 'always', propose: 'always', integrate: 'always' },
          config: 'toy',
          cutModes: { 'cut-mode': 'compact' },
        },
      };
      due = {
        path: checkout,
        item: ITEM,
        name: 'toy-T-001-1',
        prompt: '/craft:run T-001',
        stateDir: join(home, 'run-a1'),
        approvals: { push: 'always', propose: 'always' },
        hooks: 'the hash of the first launch',
        at: INSTANT,
        session: undefined,
        retry: undefined,
        since: [],
        runId: JOINED_ID,
      };
    });

    it('Given a policy, a config name and a cut mode set since the first launch, When its run is joined, Then the prompt holds the approvals of that launch and the run id alone, in the same state directory, and the hooks are not copied again', () => {
      // Arrange
      const sut = launchJoin;
      const flags = JOIN_ENTRIES.flatMap((entry) => ['--policy', entry]);
      const prompt = `/craft:run ${flags.join(' ')} --join ${JOINED_ID}`;

      // Act
      sut(host, due);

      // Assert
      const args = calls(root)[0]?.args ?? [];
      const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '');
      expect(args.at(-1)).toBe(prompt);
      expect(settings).toEqual(
        sessionSettings(home, due.stateDir, JOIN_ENTRIES, {}),
      );
      expect(readJournal(join(home, 'journal'))).toEqual([
        {
          kind: 'launch',
          path: due.path,
          name: 'toy-T-001-1',
          item: ITEM,
          prompt,
          flags,
          approvals: due.approvals,
          stateDir: due.stateDir,
          hooks: due.hooks,
          joins: JOINED_ID,
          at: INSTANT,
        },
        expect.objectContaining({ kind: 'session', name: 'toy-T-001-1' }),
      ]);
      expect(readdirSync(home)).toEqual(['journal']);
    });

    it('Given a project with an auto-compact window, When its run is joined, Then the settings hold it and the launch line does not', () => {
      // Arrange
      const sut = launchJoin;
      const project = { ...host.project, autoCompactWindow: 200_000 };

      // Act
      sut({ ...host, project }, due);

      // Assert
      const settings = settingsIn(calls(root)[0]?.args ?? []);
      const [line] = readJournal(join(home, 'journal'));
      expect(settings.autoCompactWindow).toBe(200_000);
      expect(line?.kind).toBe('launch');
      expect(line).not.toHaveProperty('autoCompactWindow');
    });

    it('Given a state directory that holds a status, When its run is joined, Then it throws and nothing is journaled', () => {
      // Arrange
      const sut = launchJoin;
      mkdirSync(due.stateDir);
      writeFileSync(join(due.stateDir, 'status'), 'YIELDED other build\n');

      // Act / Assert
      expect(() => sut(host, due)).toThrow(
        `the state directory already holds a status: ${due.stateDir}`,
      );
      expect(readdirSync(home)).toEqual(['run-a1']);
    });
  });

  describe('joinedRun', () => {
    it.each([
      { given: 'the recorded prompt', prompt: JOIN_PROMPT, runId: JOINED_ID },
      {
        given: 'a prompt with more flags and a line of text',
        prompt: `${JOIN_PROMPT.trimEnd()} --policy integrate=always\nMerge it.\n`,
        runId: JOINED_ID,
      },
      {
        given: 'a prompt that joins nothing',
        prompt: `/craft:run ${JOINED_ID}\n`,
        runId: undefined,
      },
    ])(
      'Given $given, When its run is read, Then it is $runId',
      ({ prompt, runId }) => {
        // Arrange
        const sut = joinedRun;

        // Act
        const result = sut(prompt);

        // Assert
        expect(result).toBe(runId);
      },
    );
  });

  describe('the run of a session that joined one', () => {
    it.each([
      { name: 'findRunId', read: findRunId },
      { name: 'runIdIfAny', read: runIdIfAny },
    ])(
      'Given a session that joined a run and recorded no event, When $name reads its run, Then it is the one it joined',
      ({ read }) => {
        // Arrange
        const sut = read;
        const session = { ...SESSION, joins: JOINED_ID };

        // Act
        const result = sut(home, session);

        // Assert
        expect(result).toBe(JOINED_ID);
      },
    );
  });

  const recordSession = (fullId: string, transcript: string): void => {
    const path = join(root, `${fullId}.jsonl`);
    writeFileSync(path, transcript);
    recordEvent(
      home,
      JSON.stringify({
        session_id: fullId,
        transcript_path: path,
        hook_event_name: 'SessionStart',
      }),
    );
  };

  describe('recordRunId', () => {
    beforeEach(() => {
      recordSession(OTHER_FULL_ID, linesOf(printed(OTHER_KEY)));
    });

    it.each(TRANSCRIPTS)(
      'Given a transcript with $name, When the run id is recorded, Then the journal holds the run id',
      ({ transcript }) => {
        // Arrange
        const sut = recordRunId;
        recordSession(FULL_ID, transcript);

        // Act
        sut(home, SESSION);

        // Assert
        expect(readJournal(join(home, 'journal'))).toEqual([
          { kind: 'run', runId: KEY_ID, at: INSTANT },
        ]);
      },
    );

    it('Given a transcript with no run key yet, When the run id is recorded, Then the journal stays absent', () => {
      // Arrange
      const sut = recordRunId;
      recordSession(FULL_ID, linesOf(CALL_LINE));

      // Act
      sut(home, SESSION);

      // Assert
      expect(
        lstatSync(join(home, 'journal'), { throwIfNoEntry: false }),
      ).toBeUndefined();
    });

    it('Given a session with no recorded event, When the run id is recorded, Then it throws and names the session', () => {
      // Arrange
      const sut = recordRunId;

      // Act / Assert
      expect(() => sut(home, SESSION)).toThrow(
        `no recorded transcript for the session ${FULL_ID}`,
      );
    });
  });

  describe('findRunId', () => {
    const OLDER_RUN = `== .git/craft-runs/other-run.pointer\n${OTHER_KEY}`;
    const OWN_RUN =
      'own-run@2026-12-21T09:30:00Z /toy/.git/craft-runs/own-run.md';

    const LONGEST_ID = 'a'.repeat(252);
    const keyOf = (id: string): string =>
      `${id}@2026-12-21T09:30:00Z /toy/.git/craft-runs/${id}.md`;

    it.each([
      {
        name: 'a key built with an id too long for the name of a file, then its own',
        stdouts: [keyOf(`${LONGEST_ID}a`), OWN_RUN],
        expected: 'own-run',
      },
      {
        name: 'a key built with the longest id that the name of a file can hold',
        stdouts: [keyOf(LONGEST_ID)],
        expected: LONGEST_ID,
      },
      {
        name: 'the key of an older run, then its own',
        stdouts: [OLDER_RUN, OWN_RUN],
        expected: 'own-run',
      },
      {
        name: 'both keys in one output',
        stdouts: [`${OLDER_RUN}\n${OWN_RUN}`],
        expected: 'own-run',
      },
      {
        name: 'only the key of an older run',
        stdouts: [OLDER_RUN],
        expected: undefined,
      },
      {
        name: 'a dated line that names no ledger',
        stdouts: ['note\nother-run@2026-12-22T21:51:25Z started'],
        expected: undefined,
      },
      {
        name: 'a dated line with the ledger of another run',
        stdouts: [
          'other-run@2026-12-22T21:51:25Z /toy/.git/craft-runs/own-run.md',
        ],
        expected: undefined,
      },
      {
        name: 'a dated line whose path goes on after the ledger',
        stdouts: [
          'other-run@2026-12-22T21:51:25Z /toy/.git/craft-runs/other-run.md.bak',
        ],
        expected: undefined,
      },
    ])(
      'Given a session that printed $name, When its run id is looked for, Then it is $expected',
      ({ stdouts, expected }) => {
        // Arrange
        const sut = findRunId;
        recordSession(FULL_ID, linesOf(...stdouts.map(printed)));

        // Act
        const runId = sut(home, SESSION);

        // Assert
        expect(runId).toBe(expected);
      },
    );

    it('Given any mix of outputs, When the run id is looked for, Then it is the one that the session opened, or none', () => {
      // Arrange
      const sut = findRunId;
      const next = randomFrom(20_261_224);
      const noise = [
        OLDER_RUN,
        `${OLDER_RUN}\n`,
        'other-run@2026-12-22T21:51:25Z started',
        `see ${OWN_RUN}`,
        'other-run@2026-12-22T21:51:25Z /toy/.git/craft-runs/third.md',
        'own-run.md',
        '',
      ];
      const pick = () => noise[next(noise.length)] ?? '';
      const mixes = Array.from({ length: 300 }, () => {
        const opened = next(4) > 0;
        const before = Array.from({ length: next(5) }, pick);
        const after = Array.from({ length: next(5) }, pick);
        const own = opened ? [`${pick()}\n${OWN_RUN}\n${pick()}`] : [];
        return { opened, stdouts: [...before, ...own, ...after] };
      });

      // Act
      const wrong = mixes.filter(({ opened, stdouts }, index) => {
        const session = { fullId: `mix-${index}`, at: INSTANT };
        recordSession(session.fullId, linesOf(...stdouts.map(printed)));
        return sut(home, session) !== (opened ? 'own-run' : undefined);
      });

      // Assert
      expect(wrong).toEqual([]);
    });

    it.each([
      { given: 'after its run key', before: [RESULT_LINE], expected: KEY_ID },
      { given: 'before any run key', before: [CALL_LINE], expected: undefined },
    ])(
      'Given a recorded transcript built to end on a half-written line $given, When the run id is looked for, Then it is $expected',
      ({ before, expected }) => {
        // Arrange
        const sut = findRunId;
        const torn = RESULT_LINE.slice(0, -1);
        recordSession(FULL_ID, `${linesOf(...before)}${torn}`);

        // Act
        const runId = sut(home, SESSION);

        // Assert
        expect(runId).toBe(expected);
      },
    );

    it('Given a transcript built with a broken line that is ended, When the run id is looked for, Then the error names the file and holds no text of the line', () => {
      // Arrange
      const sut = findRunId;
      recordSession(FULL_ID, linesOf('a-secret'));

      // Act / Assert
      expect(() => sut(home, SESSION)).toThrow(
        new Error(`a line of ${join(root, `${FULL_ID}.jsonl`)} is not JSON`),
      );
    });

    it('Given a transcript that cannot be read, When the run id is looked for, Then it throws', () => {
      // Arrange
      const sut = findRunId;
      recordSession(FULL_ID, '');
      rmSync(join(root, `${FULL_ID}.jsonl`));
      mkdirSync(join(root, `${FULL_ID}.jsonl`));

      // Act / Assert
      expect(() => sut(home, SESSION)).toThrow('EISDIR');
    });
  });
});
