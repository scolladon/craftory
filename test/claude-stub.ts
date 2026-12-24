import { appendFileSync, readFileSync } from 'node:fs';
import { endTurn, writeElection, writeStatus } from './session.ts';

const [record = '', mode = '', fullId = '', pid = '', ...args] =
  process.argv.slice(2);
const FINISHED = 'FINISHED https://example.test/toy/pull/1\n';
const ELECTING_PROMPT = '/craft:run T-001';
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
const recorded = (): readonly (readonly string[])[] =>
  readFileSync(record, 'utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line).args);

const idAt = (index: number): string => `aaaaaaa${index + 1}`;

const fullIdAt = (index: number): string =>
  `${idAt(index)}${fullId.slice(SHORT_ID_LENGTH)}`;

const isStopped = (id: string): boolean =>
  recorded().some(([command, target]) => command === 'stop' && target === id);

const sessionAt = (launch: readonly string[], index: number): object => ({
  kind: 'background',
  id: idAt(index),
  sessionId: fullIdAt(index),
  name: launch[2],
  ...(isStopped(idAt(index)) ? {} : { pid: Number(pid) }),
});

const endRunAt = (index: number): void => {
  process.stdout.write(`backgrounded · ${idAt(index)} · ${args[2]}\n`);
  if (mode === 'working' && index === 0) return;
  endTurn(args, fullIdAt(index));
  if (args.at(-1) === ELECTING_PROMPT)
    writeElection(args, 'It is urgent.\n', '/craft:run T-003\n');
  writeStatus(args, FINISHED);
};

const faithful = (): void => {
  const launches = recorded().filter(([command]) => command === '--bg');
  const listed = [
    INTERACTIVE_DECOY,
    BACKGROUND_DECOY,
    ...launches.map(sessionAt),
  ];
  if (args[0] === 'agents') process.stdout.write(JSON.stringify(listed));
  if (args[0] === '--bg') endRunAt(launches.length - 1);
};

if (mode === 'faithful' || mode === 'working') {
  faithful();
  process.exit(0);
}

const LIVE = { pid: Number(pid), status: 'busy' };
// A listed session keeps its entry after its process ended, without these two.
// Just after a restart of the supervisor, a live session has no status yet.
const PROCESS_BY_MODE: Readonly<Record<string, object>> = {
  exited: {},
  copied: {},
  restarted: { pid: LIVE.pid },
};
const PROCESS = PROCESS_BY_MODE[mode] ?? LIVE;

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
            ...PROCESS,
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
