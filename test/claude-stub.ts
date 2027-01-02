import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  constants,
  copyFileSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { SessionSettings } from '../src/session-settings.ts';
import { endTurn, stateDirIn, writeElection, writeStatus } from './session.ts';

const [record = '', mode = '', fullId = '', pid = '', ...args] =
  process.argv.slice(2);
const FINISHED = 'FINISHED https://example.test/toy/pull/1\n';
const BLOCKED = 'BLOCKED build: tests are red\n';
const NOT_MERGED =
  'BLOCKED integrate: not merged https://example.test/toy/pull/1\n';
const CRAFT_COMMAND = '/craft:run';
const ELECTING_ITEM = ' T-001';
const SHORT_ID_LENGTH = 8;
const COPY_ID = 'c0b1c0b1';
const resumed = args[1] === '--resume';
const shortId =
  mode === 'copied' && resumed ? COPY_ID : fullId.slice(0, SHORT_ID_LENGTH);
const INTERACTIVE_DECOY = {
  cwd: '/elsewhere',
  kind: 'interactive',
  name: 'desk',
  pid: 4242,
  sessionId: 'feedface-0000-4000-8000-000000000000',
  startedAt: 0,
  status: 'idle',
};
const BACKGROUND_DECOY = {
  cwd: '/elsewhere',
  kind: 'background',
  startedAt: 0,
  id: '0badc0de',
  state: 'done',
  sessionId: '0badc0de-0000-4000-8000-000000000000',
};

appendFileSync(
  record,
  `${JSON.stringify({ args, cwd: process.cwd(), env: Object.keys(process.env) })}\n`,
);

// Mode `faithful`: one session for each launch, dead once it is stopped. Each stop exits 0.
// Mode `working`: the same, but the first session has no status until the test writes it.
// Mode `blocked`: the same as `faithful`, but the first session ends blocked, then finished once it is resumed.
// Mode `unmerged`: the same as `faithful`, but the first session ends not merged.
// Modes `dirty`, `lost` and `crashed`: the same as `unmerged`, but a cleanup ends blocked, writes nothing, or dies.
// Mode `refused`: the same as `unmerged`, for each session of an item.
// Mode `forgotten`: the same as `faithful`, but the first session is no longer listed, and a stop of it fails.
// Mode `split`: the same as `faithful`, but the first two sessions yield, as the ones that were recorded.
// Mode `yielding`: the same as `split`, but only the first session yields.
// Mode `joining`: the first session yields, and the second has no status until the test writes it.
// The other modes are the same as `faithful`, but for a check session, which has no prompt.
// Modes `hookless` and `envless`: its hooks do not run, or get no env. With `resumed-`, at its resume only.
// Mode `late`: its first listing has no pid.
// Mode `copying`: its resume starts a copy, whose hooks run, and says so on its standard error, as the real CLI.
const RESUMED = 'resumed-';
const CHECKED = [
  'hookless',
  'envless',
  'resumed-hookless',
  'resumed-envless',
  'late',
  'copying',
];
const UNMERGED = ['unmerged', 'dirty', 'lost', 'crashed', 'refused'];
// The launch whose session has no status until the test writes it.
const WORKING_BY_MODE: Readonly<Record<string, number>> = {
  working: 0,
  joining: 1,
};
const YIELDS_BY_MODE: Readonly<Record<string, number>> = {
  split: 2,
  yielding: 1,
  joining: 1,
};
const RECORDED_YIELDS = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB8',
);
const recorded = (): readonly (readonly string[])[] =>
  readFileSync(record, 'utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line).args);

const idAt = (index: number): string => `aaaaaaa${index + 1}`;

const fullIdAt = (index: number): string =>
  `${idAt(index)}${fullId.slice(SHORT_ID_LENGTH)}`;

const isStopped = (id: string): boolean => {
  const own = recorded().filter(
    ([command, option, target]) =>
      (command === 'stop' && option === id) ||
      (option === '--resume' && target?.startsWith(id)),
  );
  return own.at(-1)?.[0] === 'stop';
};

const isCleanup = (launch: readonly string[]): boolean =>
  !launch.at(-1)?.startsWith(CRAFT_COMMAND);

const isCheck = (launch: readonly string[]): boolean =>
  launch.at(-2) === '--settings';

const listings = (): number =>
  recorded().filter(([command]) => command === 'agents').length;

const processOf = (launch: readonly string[], id: string): object => {
  if (mode === 'late' && listings() === 1) return { state: 'working' };
  if (mode === 'crashed' && isCleanup(launch)) return { state: 'failed' };
  if (isStopped(id)) return { state: 'stopped' };
  return { state: 'working', pid: Number(pid) };
};

// The session of a cleanup runs one of the two report commands that end its prompt.
const report = (launch: readonly string[]): void => {
  const [cleaned = '', blocked = ''] =
    launch.at(-1)?.split('\n').slice(-2) ?? [];
  execFileSync('/bin/sh', ['-c', mode === 'dirty' ? blocked : cleaned], {
    env: { PATH: process.env.PATH, CRAFT_DRIVER_STATE: stateDirIn(launch) },
  });
};

const startCheck = (launch: readonly string[], moment = ''): void => {
  if (mode === `${moment}hookless`) return;
  const { env, hooks }: SessionSettings = JSON.parse(launch.at(-1) ?? '');
  for (const { command } of hooks.SessionStart?.[0]?.hooks ?? [])
    execFileSync('/bin/sh', ['-c', command], {
      env: mode === `${moment}envless` ? {} : env,
    });
};

const resumeCheck = (launch: readonly string[], id: string): void => {
  const answered = mode === 'copying' ? COPY_ID : id;
  if (mode === 'copying')
    process.stderr.write(
      `note: could not check whether session ${id} is running, so this started a copy as ${COPY_ID}.\n`,
    );
  process.stdout.write(`backgrounded · ${answered} · resumed\n`);
  startCheck(launch, RESUMED);
};

const sessionAt = (launch: readonly string[], index: number): object => ({
  kind: 'background',
  id: idAt(index),
  sessionId: fullIdAt(index),
  name: launch[2],
  ...processOf(launch, idAt(index)),
});

// craft refuses to write a status over another one: the flag fails when the old one is still there.
const endResumed = (launches: readonly (readonly string[])[]): void => {
  const [, , resumedId = ''] = args;
  const id = resumedId.slice(0, SHORT_ID_LENGTH);
  const launch = launches.find((_, index) => idAt(index) === id) ?? [];
  if (isCheck(launch)) {
    resumeCheck(launch, id);
    return;
  }
  process.stdout.write(`backgrounded · ${id} · resumed\n`);
  endTurn(launch, resumedId);
  if (isCleanup(launch)) report(launch);
  else
    writeFileSync(join(stateDirIn(launch), 'status'), FINISHED, { flag: 'wx' });
};

const yieldAt = (launch: readonly string[], index: number): void => {
  const recordedAs = join(RECORDED_YIELDS, `state-${index + 1}-`);
  const stateDir = stateDirIn(launch);
  copyFileSync(
    `${recordedAs}resume.prompt.txt`,
    join(stateDir, 'resume.prompt'),
  );
  // craft refuses to write a status over another one.
  copyFileSync(
    `${recordedAs}status.txt`,
    join(stateDir, 'status'),
    constants.COPYFILE_EXCL,
  );
};

const endRunAt = (index: number): void => {
  process.stdout.write(`backgrounded · ${idAt(index)} · ${args[2]}\n`);
  if (isCheck(args)) {
    startCheck(args);
    return;
  }
  if (WORKING_BY_MODE[mode] === index) return;
  endTurn(args, fullIdAt(index));
  if (isCleanup(args)) {
    if (mode !== 'lost' && mode !== 'crashed') report(args);
    return;
  }
  if (UNMERGED.includes(mode) && (index === 0 || mode === 'refused')) {
    writeStatus(args, NOT_MERGED);
    return;
  }
  if (mode === 'blocked' && index === 0) {
    writeStatus(args, BLOCKED);
    return;
  }
  if (index < (YIELDS_BY_MODE[mode] ?? 0)) {
    yieldAt(args, index);
    return;
  }
  if (args.at(-1)?.endsWith(ELECTING_ITEM))
    writeElection(args, 'It is urgent.\n', '/craft:run T-003\n');
  writeStatus(args, FINISHED);
};

const faithful = (): void => {
  const launches = recorded().filter(
    ([command, option]) => command === '--bg' && option !== '--resume',
  );
  const listed = [
    INTERACTIVE_DECOY,
    BACKGROUND_DECOY,
    ...launches.map(sessionAt).slice(mode === 'forgotten' ? 1 : 0),
  ];
  if (mode === 'forgotten' && args[0] === 'stop' && args[1] === idAt(0)) {
    process.stderr.write(`No session matching '${args[1]}'.\n`);
    process.exit(1);
  }
  if (args[0] === 'agents') process.stdout.write(JSON.stringify(listed));
  if (resumed) endResumed(launches);
  else if (args[0] === '--bg') endRunAt(launches.length - 1);
};

if (
  [
    'faithful',
    'working',
    'blocked',
    'forgotten',
    'split',
    'yielding',
    'joining',
    ...UNMERGED,
    ...CHECKED,
  ].includes(mode)
) {
  faithful();
  process.exit(0);
}

const LIVE = { pid: Number(pid), status: 'busy' };
// A listed session keeps its entry after its process ended, without these two.
// Just after a restart of the supervisor, a live session has no status yet.
const PROCESS_BY_MODE: Readonly<Record<string, object>> = {
  exited: { state: 'failed' },
  idle: { ...LIVE, status: 'idle' },
  copied: { state: 'failed' },
  restarted: { pid: LIVE.pid },
};
// Mode `waiting: <prompt>`: the session waits on that prompt.
const WAITING = 'waiting: ';
const WAITING_FOR = {
  status: 'waiting',
  waitingFor: mode.slice(WAITING.length),
};
// Mode `no pid: <state>`: the session is listed in that state, with no process.
const NO_PID = 'no pid: ';
const processIn = (): object => {
  if (mode.startsWith(WAITING)) return { ...LIVE, ...WAITING_FOR };
  if (mode.startsWith(NO_PID)) return { state: mode.slice(NO_PID.length) };
  return PROCESS_BY_MODE[mode] ?? LIVE;
};

const listing = (): string =>
  JSON.stringify([
    INTERACTIVE_DECOY,
    BACKGROUND_DECOY,
    ...(mode === 'unlisted'
      ? []
      : [
          {
            cwd: process.cwd(),
            kind: 'background',
            startedAt: 1,
            id: shortId,
            state: 'working',
            sessionId: fullId,
            ...processIn(),
          },
        ]),
  ]);

const launched = (name: string): string =>
  [
    'Starting background service…',
    `backgrounded · ${shortId} · ${name}`,
    '  claude agents             list sessions',
    `  claude attach ${shortId}    open in this terminal`,
    '',
  ].join('\n');

if (mode === 'untrusted') {
  process.stderr.write(
    `Workspace not trusted. Run \`claude\` in ${process.cwd()} once and accept the trust prompt, then retry.\n`,
  );
  process.exit(1);
}
if (mode === 'unstoppable' && args[0] === 'stop') process.exit(1);
if (args[0] === 'agents') process.stdout.write(mode === 'gap' ? '' : listing());
else if (mode !== 'silent') process.stdout.write(launched(args[2] ?? ''));
if (mode === 'finished' && args[0] === '--bg') {
  endTurn(args, fullId);
  writeStatus(args, FINISHED);
}
