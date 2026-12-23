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
import { type CraftLaunch, launchCraft, recordRunId } from '../src/craft.ts';
import { readJournal } from '../src/journal.ts';
import { recordEvent } from '../src/recorder.ts';
import { sessionSettings } from '../src/session-settings.ts';
import { calls, stubClaude } from './claude.ts';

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
const KEY_STDOUT: string = JSON.parse(RESULT_LINE).toolUseResult.stdout;

const printed = (stdout: string): string =>
  JSON.stringify({ type: 'user', toolUseResult: { stdout } });

const prompted = (content: string): string =>
  JSON.stringify({ type: 'user', message: { role: 'user', content } });

const LAUNCHES = [
  {
    name: 'a policy',
    settled: { policy: { push: 'always', 'external-send': 'never' } },
    prompt:
      '/craft:run --policy push=always --policy external-send=never T-001',
    flags: ['--policy', 'push=always', '--policy', 'external-send=never'],
  },
  {
    name: 'a policy and a config name',
    settled: { policy: { push: 'always' }, config: 'toy' },
    prompt: '/craft:run --policy push=always --config toy T-001',
    flags: ['--policy', 'push=always', '--config', 'toy'],
  },
  {
    name: 'an empty policy',
    settled: { policy: {} },
    prompt: '/craft:run T-001',
    flags: [],
  },
];
const TRANSCRIPTS = [
  { name: 'the run key opening a stdout', transcript: FIXTURE },
  {
    name: 'other output before the run key',
    transcript: printed(`ls: no such file\n${KEY_STDOUT}`),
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
      'Given a project with $name, When craft is launched, Then the prompt is $prompt and the journal holds the launch, then the session',
      ({ settled, prompt, flags }) => {
        // Arrange
        const sut = launchCraft;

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
            approvals: settled.policy,
            stateDir: launch.stateDir,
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

    it('Given a state directory, When craft is launched, Then the settings are the session settings and their env holds that directory only', () => {
      // Arrange
      const sut = launchCraft;

      // Act
      sut(launch);

      // Assert
      const args = calls(root)[0]?.args ?? [];
      const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '');
      expect(settings).toEqual(sessionSettings(home, launch.stateDir));
      expect(settings.env).toEqual({ CRAFT_DRIVER_STATE: launch.stateDir });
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

  describe('recordRunId', () => {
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

    beforeEach(() => {
      recordSession(OTHER_FULL_ID, printed(OTHER_KEY));
    });

    it.each(TRANSCRIPTS)(
      'Given a transcript with $name, When the run id is recorded, Then the journal holds the run id',
      ({ transcript }) => {
        // Arrange
        const sut = recordRunId;
        recordSession(FULL_ID, transcript);

        // Act
        sut(home, FULL_ID);

        // Assert
        expect(readJournal(join(home, 'journal'))).toEqual([
          { kind: 'run', runId: 'reverse-text', at: INSTANT },
        ]);
      },
    );

    it('Given a transcript with no run key yet, When the run id is recorded, Then the journal stays absent', () => {
      // Arrange
      const sut = recordRunId;
      recordSession(FULL_ID, CALL_LINE);

      // Act
      sut(home, FULL_ID);

      // Assert
      expect(
        lstatSync(join(home, 'journal'), { throwIfNoEntry: false }),
      ).toBeUndefined();
    });

    it('Given a session with no recorded event, When the run id is recorded, Then it throws and names the session', () => {
      // Arrange
      const sut = recordRunId;

      // Act / Assert
      expect(() => sut(home, FULL_ID)).toThrow(
        `no recorded transcript for the session ${FULL_ID}`,
      );
    });
  });
});
