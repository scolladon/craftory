# Design — session-host-background-launch

> Brief: F-005 (SES-1, SES-2, NF-10). The session host: one launch is one fresh background
> session in the project's main checkout, with the inline settings and a name made of the
> project, the item or the system purpose, and a sequence number. The stub `claude` the
> hermetic tests run against. Evidence: tests against the stub: one launch starts one
> session; its name, its short id and its full id are in the journal. No test reaches the
> real CLI. Not here: the craft adapter and `CRAFT_DRIVER_STATE` (F-006), the bin and
> `start` (F-007), the meter (F-027), the guard (F-023), Remote Control (M4).
> Status: draft → self-reviewed ×3

## Context

- **Fifth code in the repo.** `src/` holds `status.ts`, `state-dir.ts`, `journal.ts`,
  `home.ts`, `registry.ts`, `init.ts`, `recorder.ts`, `session-settings.ts`; the hook entry
  `record-event.ts` sits at the repo root. No `bin`, no runtime dependency. This design adds
  one file to `src/`, widens one type, and adds the stub under `test/`.
- **Exports this design builds on:**
  - `src/journal.ts`: `type Transition` (one shape, `kind: 'launch'` with `prompt`,
    `flags`, `approvals`), `type JournalEvent = Transition & { at }`,
    `appendEvent(journal, transition): void` (stamps `at`, `appendFileSync` one JSON line),
    `readJournal(journal): readonly JournalEvent[]` (throws `ENOENT` when absent). No code
    appends to `<home>/journal` yet.
  - `src/session-settings.ts`: `sessionSettings(home, stateDir): SessionSettings`, a
    query; the session host serialises it for `--settings` (R-040).
  - `src/registry.ts`: `type Project` (`name`, `path`, `backlog`, `prd?`, `engine`,
    `config?`, `channel`, `policy`); `path` is the repository `init` registered.
  - `src/registry.ts` `readRegistry`: the absent-file pattern
    `lstatSync(file, { throwIfNoEntry: false }) === undefined`, and the why-comment on an
    equivalent `'utf8'` mutant.
- **Binding rules.** D-1 (smallest code that passes the evidence; counter-cases R-013, a
  persisted field the evidence names, and R-041, shell quoting), D-2 (a command returns
  nothing; counter-case R-007, a maker returns its handle), D-3 (a value reaches a process
  as an argument), D-4 (a process entry holds no logic). R-002 (flat `src/`, a port only
  when a test must swap a dependency it cannot run), R-003 (plain strings), R-009 (sync
  until blocking is seen), R-010..R-016 (the journal: JSON lines, writer-stamped `at`, a
  `kind` from the first event, the caller gives the path, reads typed with no runtime
  check), R-017 (home functions take the home), R-020 (one journal, `<home>/journal`, the
  first appender creates it), R-024 (no `bin`), R-031/R-033 (process entries at the repo
  root, outside `src`), R-036 (every inline env name starts with `CRAFTORY_`), R-038 (home
  functions join a fixed name inside the home).
- **PRD.** SES-1 (`docs/PRD.md` line 347): one fresh background session per launch, in the
  project's main checkout, craftory's settings inline. SES-2 (line 350): a name the owner
  reads in `claude agents`: project, item or system purpose, sequence number; craftory
  records the short id and the full id. Glossary (line 163): the short id stops a session,
  the full id resumes it. NF-10 (line 628): hermetic tests against a stub `claude`. PRJ-5
  (line 293): an untrusted directory is refused with the command that trusts it; it is not
  in F-005's covers. E21 (line 74): the CLI's listing printed nothing 7 times during two
  runs while the session was alive (spike-1, an older CLI). HND-5 (line 384): before it
  launches again craftory looks for the session by its name.
- **PB2** (`docs/probes/PB2.md`, Claude Code 2.1.353, macOS). The launch:
  `claude --bg --model haiku [--permission-mode manual] --name pb2-toy-<n> --settings '<json>' '<prompt>'`,
  from an environment with no `CLAUDE*` and no `ANTHROPIC*` variable, cwd the toy
  repository. Untrusted: exit 1, ``Workspace not trusted. Run `claude` in <dir> once and
  accept the trust prompt, then retry.`` (stream not recorded). Short id / full id:
  `12c837a3` / `12c837a3-f304-4644-9e1c-05cca156f1da` and `544e751c` /
  `544e751c-0357-4aa0-aa41-db1a822f8ee5`. `SessionStart` (manual:4) holds `session_id`
  (the full id) and `session_title` (the `--name` value). PB2 does not record the line
  `--bg` printed.
- **Claude Code docs, read 2026-12-21** (`code.claude.com/docs/en/`):
  - `agent-view.md`: "After backgrounding, Claude prints the session's short ID and the
    commands for managing it. When the service that hosts background sessions isn't
    already running, `--bg` may first print `Starting background service…` above this
    output. When you pass `--name`, the name appears after the short ID:"
    `backgrounded · 7c5dcf5d · flaky-test-fix`, then four indented command lines. The
    stream is not named.
  - `agent-view.md`, "List sessions as JSON": `claude agents --json` prints active
    sessions and exits; `--all` adds completed background sessions. Fields: `cwd`, `kind`,
    `startedAt` always; `id` (short id) and `state` for background sessions; `pid`,
    `status` while alive; `sessionId` (the full UUID, usable with `claude --resume`) and
    `name` "when set". "`claude agents --json` is the supported way to read session state
    from outside Claude Code."
  - `cli-reference.md`, `--bg`: "return immediately. Prints the session ID and management
    commands … Checks workspace trust for the directory before it starts." `--name`: a
    display name. `--session-id`: "Use a specific session ID for the conversation (must
    be a valid UUID)"; nothing says how it acts with `--bg`.
  - `errors.md`, "Workspace not trusted when dispatching a background session": the
    message above; "From a terminal in the session's own directory, the same command shows
    the trust dialog instead … This message appears where no dialog can, such as in a
    script."
- **Runtime and gate.** Node v22.22.3, type stripping, `erasableSyntaxOnly`,
  `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `.ts` imports. `tsconfig.json`
  `include`: `src`, `test`, `*.ts`. Vitest `include`: `test/**/*.test.ts`; coverage and
  Stryker `mutate`: `src/**/*.ts`. `npm test` = tsc + Biome + vitest (80 % lines); CI
  Stryker break 80.
- **Test style.** As `test/recorder.test.ts` and `test/session-settings.test.ts`: real
  `mkdtemp` dirs, `it.each` with `$name`, Given/When/Then titles, AAA, a `sut`, fake `Date`,
  constants as independent literals, no `node:fs` mock, no `process.chdir`, no
  `process.umask`.

## Requirements

1. R1. `launchSession(launch)` runs the `claude` executable the caller names once with the
   argv `['--bg', '--name', <name>, '--settings', JSON.stringify(<settings>), <prompt>]`,
   no shell, cwd the project's `path`, environment as candidate 7 settles (recommended:
   craftory's own minus every `CLAUDE*` and `ANTHROPIC*` variable).
2. R2. The name is `<project name>-<purpose>-<n>`. `purpose` is an item id or a system
   purpose. `n` comes as candidate 4 settles (recommended: 1 plus the `session` events
   already in `<home>/journal`, 1 when the journal is absent).
3. R3. The short id is the word after `backgrounded · ` in the launch's stdout. The full id
   comes as candidate 3 settles (recommended: the `sessionId` of the
   `claude agents --json --all` entry whose `id` is the short id).
4. R4. One launch appends one line to `<home>/journal`:
   `{"kind":"session","name":…,"shortId":…,"fullId":…,"at":…}`; the first launch creates
   the file. This is the evidence.
5. R5. A failed launch throws and appends nothing: a non-zero exit (the trust refusal
   included) rethrows Node's error, which carries the CLI's stderr; stdout with no
   `backgrounded · ` word throws an `Error` naming it; a listing with no entry for the
   short id throws an `Error` naming the short id; a missing executable throws `ENOENT`.
6. R6. The stub `test/claude-stub.ts` answers the launch and the listing as the docs show
   them and records each call. No test reaches the real CLI or the real home.

## Design

### `src/` tree

```
record-event.ts          (exists, unchanged)
src/
  journal.ts             Transition widened: + kind 'session'                    (type only)
  session-host.ts        launchSession, type Launch                               (new)
  status.ts state-dir.ts home.ts registry.ts init.ts recorder.ts session-settings.ts (unchanged)
test/
  claude-stub.ts         the stub claude: not collected (*.test.ts only), not counted (outside src)
  session-host.test.ts   (new)
```

One concept per file (R-002). No port (candidate 1): the test runs the stub executable,
so nothing needs an in-process swap.

### Home layout

```
<home>/              0700 (R-022)
  projects.json      registry (R-019)
  journal            transitions (R-020); first appender: launchSession
  events             recorded hook events (R-029)
```

### Flow

```
caller (a test now; F-006 / F-007 later)
  launchSession({ claude: '<claude>', home: '<home>', project: { name: 'toy', path: '<checkout>', … },
                  purpose: 'F-005', prompt: '/craft:run F-005', settings: sessionSettings('<home>', '<state-dir>') })
    │
    ├─ nextSequence('<home>/journal')        absent → 1; else 1 + count(kind === 'session')
    │    name = 'toy-F-005-1'
    │
    ├─ execFileSync('<claude>', ['--bg', '--name', 'toy-F-005-1', '--settings', '{"env":…,"hooks":…}', '/craft:run F-005'],
    │               { cwd: '<checkout>', env: <craftory's env minus CLAUDE*, ANTHROPIC*>, encoding: 'utf8' })
    │    stdout:  Starting background service…
    │             backgrounded · 12c837a3 · toy-F-005-1          → shortId '12c837a3'
    │             …
    │
    ├─ execFileSync('<claude>', ['agents', '--json', '--all'], same cwd and env)
    │    stdout:  [ { id: '0badc0de', sessionId: '0badc0de-…', … },
    │               { id: '12c837a3', sessionId: '12c837a3-f304-4644-9e1c-05cca156f1da', … } ]
    │                                                            → fullId
    ▼
<home>/journal += {"kind":"session","name":"toy-F-005-1","shortId":"12c837a3","fullId":"12c837a3-f304-4644-9e1c-05cca156f1da","at":"2026-12-21T09:30:00.000Z"}\n

failure at any arrow → throw, nothing appended
```

### `src/journal.ts` (type only)

```ts
export type Transition =
  | {
      readonly kind: 'launch';
      readonly prompt: string;
      readonly flags: readonly string[];
      readonly approvals: Readonly<Record<string, string>>;
    }
  | {
      readonly kind: 'session';
      readonly name: string;
      readonly shortId: string;
      readonly fullId: string;
    };
```

`JournalEvent = Transition & { at }` distributes over the union; `appendEvent` and
`readJournal` do not change, and their tests stay green (pinned). No runtime code, so no
new mutant. The three fields are the ones the evidence names (R-013's counter-case: a
persisted field the evidence names is added now). Values are plain strings (R-003).

### `src/session-host.ts`

```ts
import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { appendEvent, readJournal } from './journal.ts';
import type { Project } from './registry.ts';
import type { SessionSettings } from './session-settings.ts';

export type Launch = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly purpose: string;
  readonly prompt: string;
  readonly settings: SessionSettings;
};

type ListedSession = { readonly id?: string; readonly sessionId?: string };

const JOURNAL_FILE = 'journal';
const FIRST_SEQUENCE = 1;
const NAME_SEPARATOR = '-';
const BACKGROUNDED = /backgrounded · (\S+)/;
const LISTING = ['agents', '--json', '--all'];
const CLEARED_PREFIXES = ['CLAUDE', 'ANTHROPIC'];

const nextSequence = (journal: string): number => {
  if (lstatSync(journal, { throwIfNoEntry: false }) === undefined)
    return FIRST_SEQUENCE;
  return (
    readJournal(journal).filter(({ kind }) => kind === 'session').length +
    FIRST_SEQUENCE
  );
};

const launchEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !CLEARED_PREFIXES.some((prefix) => name.startsWith(prefix)),
    ),
  );

const runClaude = (launch: Launch, args: readonly string[]): string =>
  execFileSync(launch.claude, args, {
    cwd: launch.project.path,
    env: launchEnv(),
    // Explicit utf8 types the output as a string; a Buffer parses to the same value.
    encoding: 'utf8',
  });

const shortIdOf = (output: string): string => {
  const shortId = BACKGROUNDED.exec(output)?.[1];
  if (shortId === undefined)
    throw new Error(`no short id in the launch output: ${output}`);
  return shortId;
};

const fullIdOf = (launch: Launch, shortId: string): string => {
  const listed: readonly ListedSession[] = JSON.parse(
    runClaude(launch, LISTING),
  );
  const fullId = listed.find(({ id }) => id === shortId)?.sessionId;
  if (fullId === undefined)
    throw new Error(`no listed session has the short id ${shortId}`);
  return fullId;
};

export const launchSession = (launch: Launch): void => {
  const journal = join(launch.home, JOURNAL_FILE);
  const name = [launch.project.name, launch.purpose, nextSequence(journal)].join(
    NAME_SEPARATOR,
  );
  const shortId = shortIdOf(
    runClaude(launch, [
      '--bg',
      '--name',
      name,
      '--settings',
      JSON.stringify(launch.settings),
      launch.prompt,
    ]),
  );
  const fullId = fullIdOf(launch, shortId);
  appendEvent(journal, { kind: 'session', name, shortId, fullId });
};
```

Notes:

- **A command** (D-2): it returns nothing; the journal is where the ids go (candidate 10).
  It reads the journal first (the sequence), then writes it once, last, so a failure at
  any step appends nothing.
- **One parameter object.** Six inputs, so one `Launch` value, as `registerProject` takes
  a `Project`. `claude` is the executable's path, given by the caller (D-3, candidate 2).
  `home` gives the journal: the function joins `journal` inside it, as `recorder.ts` joins
  `events` (R-017, R-020, R-038). `settings` is the `SessionSettings` value; the host
  serialises it (R-040, candidate 11). `project` gives the name's first part and the cwd.
- **argv, no shell.** `execFileSync` runs the file with an argv array; the settings JSON,
  with the hook command's single quotes inside, reaches the CLI as one argument, byte for
  byte (pinned by the stub's record). R-041's quoting does not apply: no shell parses the
  words. A project name or a prompt with spaces stays one argument.
- **Flag order** follows PB2 and the docs: flags first, the prompt last ("Put the flag
  first, as in `claude --bg "<prompt>"`"). No `--model`, no `--permission-mode`: the
  evidence names neither; the session takes the owner's defaults, as PB2's run 2 did.
- **The short id** is the first word after `backgrounded · ` (U+00B7 between spaces)
  anywhere in stdout, so the optional `Starting background service…` line above it is
  skipped. No `^`, no `m` flag: the shortest pattern the stub's output pins; `\S+` stops at
  the space before the name.
- **The full id** is the listing entry whose `id` equals the short id. Matching by id, not
  by `cwd` or `name`, needs no path normalisation (the CLI may report a resolved cwd, as
  macOS resolves `/var` to `/private/var`, pinned) and no name parsing. `--all` keeps a
  session that already ended (`done`, `failed`) in the listing.
- **The listing is typed with no runtime check**, like R-016 and R-039, but it comes from
  Claude Code, not from craftory. The only field read, `sessionId` of the matching entry,
  is checked for `undefined`; a listing that is not JSON throws `SyntaxError`. A wrong
  shape fails loudly, never silently.
- **The environment** (candidate 7, recommended shape): craftory's own environment minus
  every name starting `CLAUDE` or `ANTHROPIC`, the one environment PB2 pinned a launch in.
  It forwards values; it reads none as a setting (D-3 holds). When craftory runs from
  inside a Claude Code session its environment holds such names: this design session's
  shell has 13, among them `CLAUDECODE`, `CLAUDE_CODE_SESSION_ID` and
  `CLAUDE_CODE_CHILD_SESSION` (pinned with `env | grep -E '^(CLAUDE|ANTHROPIC)'`).
- **No TTY.** `execFileSync` pipes stdin and stdout (pinned: the child sees no terminal
  on fd 0 or 1). Per `errors.md`, the trust dialog then cannot appear and the CLI refuses
  instead of waiting for an answer. stderr is echoed to craftory's stderr and carried in
  the thrown error's message (pinned).
- **Sync** (R-009, candidate 8): `--bg` "returns immediately"; nothing in craftory runs
  on the event loop yet.
- **The `'utf8'` survivor.** Stryker's `encoding: ""` mutant survives: a `Buffer` gives
  the same regex match and the same `JSON.parse` value. The why-comment is the one
  `src/registry.ts` carries for the same equivalent mutant. No `stdio` option: the spike
  showed `stdio: 'pipe'` is an equivalent mutant too, and the default already pipes.
- **Size.** Every function is under 20 lines, no nesting above one level, no boolean
  parameter.

### `test/claude-stub.ts`

```ts
import { appendFileSync } from 'node:fs';

const [record = '', mode = '', fullId = '', ...args] = process.argv.slice(2);
const SHORT_ID_LENGTH = 8;
const shortId = fullId.slice(0, SHORT_ID_LENGTH);
const DECOY = {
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

const listing = (): string =>
  JSON.stringify([
    DECOY,
    ...(mode === 'unlisted'
      ? []
      : [{ cwd: process.cwd(), kind: 'background', startedAt: 1, id: shortId, state: 'working', sessionId: fullId }]),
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
if (args[0] === 'agents') process.stdout.write(listing());
else if (mode !== 'silent') process.stdout.write(launched(args[2] ?? ''));
```

How a test runs it (candidate 6): the test writes an executable `claude` into its
`mkdtemp` dir, a two-line POSIX `sh` wrapper that bakes the stub's inputs in as arguments:

```sh
#!/bin/sh
exec '<node>' '<repo>/test/claude-stub.ts' '<root>/calls' 'ok' '12c837a3-f304-4644-9e1c-05cca156f1da' "$@"
```

`<node>` is `process.execPath` (as R-031 for the recorder: no bare `node` from the
`PATH`); the wrapper is written with `writeFileSync(…, { mode: 0o755 })`. The stub learns
where to record, its mode and the full id from its arguments, not its environment (D-3),
so the launch environment craftory passes reaches it untouched and the stub can report it.

- **Modes:** `ok` (the launch line, then a listing with a decoy and the session),
  `untrusted` (the trust message on stderr, exit 1), `silent` (exit 0, no launch line),
  `unlisted` (the launch line, then a listing with the decoy only).
- **Output** copies the docs' shapes: the optional service line, the
  `backgrounded · <short id> · <name>` line, indented command lines; a JSON array of
  entries with the documented fields. The short id is the full id's first 8 characters,
  as in PB2's two runs and in all 53 background entries of the owner's listing (pinned).
  The decoy comes first, so a "take the first entry" shape fails.
- **The record:** one JSON line per call: `args`, `cwd`, the environment's names (names
  only, never values). The test reads it back to prove one launch, its argv, its cwd and
  its environment.
- **Not counted:** under `test/` and not `*.test.ts`, so vitest does not collect it,
  coverage (`src/**/*.ts`) does not count it, Stryker (`src/**/*.ts`) does not mutate it;
  `tsc` (`include: test`) checks it and Biome (`**`) lints it (both pinned). F-007's
  end-to-end test reuses it.
- **Its branches** are test scaffolding. D-4 binds craftory's process entries; the stub is
  a test double. What the stub decides is asserted by the tests that use it.

### Edge behaviour: in or out

| Case | In F-005? | Behaviour | Why |
|---|---|---|---|
| first launch, journal absent | in | sequence 1; `appendEvent` creates the file | R2, R4, R-020 |
| journal holds `launch` events and `session` events of other projects | in | only `session` events count, all projects (pinned: 1 launch → `-1`; 1 session + 1 launch → `-2`; 2 sessions → `-3`) | R2, candidate 4 |
| `Starting background service…` above the launch line | in | skipped by the pattern; the stub always prints it | docs |
| untrusted checkout | in, by the generic throw | Node's error, status 1, message carries the CLI's text naming the dir and the fix; nothing appended (pinned with the stub) | R5; PRJ-5's refusal is not F-005's (candidate 9) |
| exit 0, no `backgrounded · ` word (another stream, a format change) | in | `Error: no short id in the launch output: <stdout>`; nothing appended; a session may be running unjournaled | R5; the type forces the check |
| the listing lacks the session (E21 gap, timing) | in | `Error: no listed session has the short id <id>`; nothing appended; the session runs, findable by its name or its short id | R5; candidate 3 |
| a launch that failed after `--bg` started a session, then a new launch | out | the new launch reuses the sequence, so two sessions share a name | the sequence counts journaled sessions only; not observed (D-1) |
| listing not JSON | in, as no swallow | `JSON.parse` throws `SyntaxError` | not tested: the platform's throw (D-1) |
| `claude` path missing | in | `ENOENT` from `execFileSync` (pinned) | R5 |
| home missing | out | the launch runs, then `appendEvent` throws `ENOENT`: an unjournaled session | the caller opens the home first (`openHome`); not observed |
| a TTY on stdin | out by construction | stdin is a pipe; the CLI refuses rather than shows the trust dialog | errors.md; pinned no TTY |
| spaces or shell metacharacters in the project name, the prompt, the settings | in, no code | one argv element each, no shell (pinned for the settings JSON with its single quotes) | argv, not a shell string |
| a prompt starting with `-` or `--` | out | the CLI may read it as a flag | prompts start with `/craft:run` or a brief; not observed (D-1) |
| two launches into one home at once | out | they may get the same sequence | one item at a time; parallel projects are F-043 |
| a resolved cwd in the listing (`/private/var` for `/var`) | in, no code | matched by `id`, never by `cwd` (resolution pinned) | — |
| `--model`, `--permission-mode` | out | the owner's defaults | not in the evidence; F-006, F-022 |
| `--session-id` with `--bg` | out | not passed | not pinned (candidate 3) |
| a retry of a failed listing read | out | none | E21's gap not observed on 2.1.353 (D-1) |
| resume, supervisor restart, stop | out | — | SES-5, HND-7, SES-6 |
| Windows | out | — | macOS and Linux only; not observed |

### Pinned behaviour

Pinned on 2026-12-21 (UTC), macOS, Node v22.22.3, Claude Code 2.1.353. No session was
started: only `--help` pages and the read-only listing ran against the real CLI.

Real CLI, read-only:

| Probe | Result |
|---|---|
| `claude --version` | `2.1.353 (Claude Code)` |
| `claude --help`, `--bg` | "Start the session in the background and return immediately. Prints the id that `claude attach`, `logs`, `stop` and `rm` take; `claude agents` lists them." |
| `claude --help`, `--session-id`, `--name`, `--settings` | present; `--session-id` "must be a valid UUID"; nothing on `--bg` with it |
| `claude agents --help` | `--json` "Print active sessions (interactive and background) as a JSON array and exit (for scripts; works without a terminal)"; `--all` "With --json: also include completed background sessions"; `--cwd <path>` |
| `claude agents --json --all` (owner's machine) | exit 0, JSON array on stdout, 59 entries. 53 `background`: key set `cwd,id,kind,name,sessionId,startedAt,state`, `id` 8 characters, `sessionId` present in 53 of 53, `id === sessionId.slice(0, 8)` in 53 of 53, `state` ∈ done 36, stopped 15, failed 1, blocked 1. 6 `interactive`: `cwd,kind,name,pid,sessionId,startedAt,status[,waitingFor]`, no `id` |

`node:child_process` (throwaway scripts in the scratch dir):

| Probe | Result |
|---|---|
| `execFileSync` of a script that writes the trust message to stderr and exits 1, default `stdio` | throws `Error`, `status: 1`, `message` = `Command failed: <file> <args>\n<stderr>`, `stderr` set; the text is also echoed to the parent's stderr |
| the same with `stdio: 'pipe'` | same error; no echo |
| `execFileSync` of a missing file | throws, `code: 'ENOENT'`, `status: null` |
| `[ -t 0 ]`, `[ -t 1 ]` in a child of `execFileSync` | not a TTY on either |

Spike: the sketches above in a `mktemp -d` copy of the repo (never the worktree), with the
tests of the test strategy.

| Probe | Result |
|---|---|
| `npm test` (tsc, Biome, vitest with coverage) | green, 113 tests, 100 % lines, branches, functions; `test/claude-stub.ts` type-checked and linted, absent from the coverage report |
| `npx stryker run --mutate src/session-host.ts` | 98.28 % (57 killed, 1 survived: `encoding: ""`, equivalent); with `stdio: 'pipe'` present, a second equivalent survivor (dropped from the sketch) |
| the `launchEnv` mutants (`!`, `some`/`every`, `startsWith`, the two prefixes) under `vi.stubEnv` in Stryker's worker threads | all killed |
| stub call through the `sh` wrapper | ≈ 110 ms; one launch test (two calls) ≈ 225 ms; the missing-claude test 1 ms |
| the cwd assertion with `root` from `mkdtempSync` alone | fails: the child's `process.cwd()` is `/private/var/…` for a `/var/…` dir; `realpathSync(mkdtempSync(…))` passes |
| the settings JSON argument | arrives byte for byte (`JSON.stringify(settings)` equals the recorded argv element) |
| `import.meta.dirname` for the stub path, under vitest and in Stryker's sandbox | found |

Not pinned:

- The `backgrounded · <short id> · <name>` line on 2.1.353, and its stream. The format is
  from the docs only; PB2 did not record it. A different line or stream fails loudly
  (R5), with the session possibly running.
- That `claude agents --json --all`, run right after `--bg` returns, lists the new session
  with its `sessionId`. The docs say the listing holds "every live session" and
  `sessionId` "when set"; E21 saw empty listings on an older CLI.
- `--session-id <uuid>` together with `--bg`.
- The stream of the trust refusal on the real CLI (the stub writes it on stderr; either
  stream throws, the status is non-zero).
- Whether inherited `CLAUDE*` variables change a launched session.
- Linux (CI runs the tests, which run the stub, not the CLI).

F-008, the live run, is the first point where the real CLI exercises these.

### Suggested parts

| Part | Files | Context block |
|---|---|---|
| 1 | `src/journal.ts`, `src/session-host.ts`, `test/claude-stub.ts`, `test/session-host.test.ts` | widen `Transition` in `src/journal.ts` to the union above (no runtime change; `test/journal.test.ts` stays green untouched); new exports `type Launch`, `launchSession(launch: Launch): void`; privates `nextSequence(journal)` (absent-file check copied from `src/registry.ts` `readRegistry`), `launchEnv()`, `runClaude(launch, args)`, `shortIdOf(output)`, `fullIdOf(launch, shortId)`; constants `JOURNAL_FILE`, `FIRST_SEQUENCE`, `NAME_SEPARATOR`, `BACKGROUNDED`, `LISTING`, `CLEARED_PREFIXES`, unexported; imports `appendEvent`, `readJournal` from `./journal.ts`, `type Project` from `./registry.ts`, `type SessionSettings` from `./session-settings.ts`; the stub and its `sh` wrapper as above; the test builds `settings` with `sessionSettings(home, join(home, 'run-a1'))` and reads the journal with `readJournal(join(home, 'journal'))` |

One part: the type widening alone has no runtime code to gate, and the stub alone has no
caller. Gate: `npm test`, then `npx stryker run --mutate src/session-host.ts` (expect one
equivalent survivor, `encoding`, ≥ 98 %). If the dry run dies with "Worker exited
unexpectedly", read the owner's Stryker rule (`stryker.md` in the user-level rules) first.
If candidates settle away from the recommendations, the sketch changes as each row's
"Why" says; the part stays one.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| 1 | A SessionHost port | (a) no port: one function `launchSession(launch)` given the `claude` path, the stub executable as the swap; (b) a `SessionHost` type with a `claude --bg` adapter and an in-memory fake for callers' tests; (c) a port for the listing read only | (a) | R-002: a port only when a test must swap a dependency it cannot run; the test runs the stub. Every mutant of the adapter dies in-process through the stub (pinned 57 of 58, the survivor equivalent). The backlog's "port and adapter" wording predates R-002. (b) adds a type, a fake and a second implementation nothing needs yet. |
| 2 | How the host finds `claude` | (a) an argument: `Launch.claude`, the executable's path; (b) the `PATH`: `execFileSync('claude', …)`, tests prepend the stub's dir with `vi.stubEnv('PATH', …)`; (c) an env variable such as `CRAFTORY_CLAUDE` | (a) | D-3: a value reaches a process as an argument. Tests pass the wrapper path; no environment edit for the lookup. F-007's bin resolves the path once, where a bin may read its environment. (b) makes each test edit `PATH` and lets a broken stub path silently reach a real `claude` found later on the `PATH`. (c) is D-3's refused shape. |
| 3 | How the short id and the full id are obtained | (a) design around it: short id from the `--bg` stdout line, full id from the `claude agents --json --all` entry with that `id`; (b) design around it: both from the listing entry found by the (unique) name, stdout unread; (c) needs a live probe first: craftory makes the full id with `randomUUID()` and passes `--session-id`, the short id from the stdout line (or the first 8 characters); one paid toy launch pins `--session-id` with `--bg`, the stdout line and its stream before the part starts | (a) | Every piece of (a) is documented; the listing's JSON shape is pinned on 2.1.353; matching by `id` needs no path or name handling. Unpinned: the stdout line and that the listing holds the session right after `--bg` returns; both fail loudly (R5). (b) bets both ids on the listing, the read E21 saw come back empty. (c) is the smallest and needs no listing read at all, but rests on an undocumented flag pairing: worth it only if the owner approves the probe. F-008 is the first live check of (a). |
| 4 | The name format and the sequence | (a) `<project>-<purpose>-<n>`, `n` = 1 + every `session` event in the journal (all projects), 1 when absent; (b) the same format, `n` per project and purpose, counted from names in the journal that start with `<project>-<purpose>-`; (c) the caller passes `n` | (a) | The journal is craftory's state (R-010) and the one place the sequence can come from after a restart. A global count makes every name unique, which HND-5 needs to find a session by name, with no name parsing. (b) reads better (`-2` is the item's second session) but `a` + `b-c` and `a-b` + `c` give the same prefix. (c) moves the count to F-007 with the same choice still open. `-` joins the parts, as PB2's `pb2-toy-<n>`. |
| 5 | The journal event, and the first appender | (a) a new kind `session` with `name`, `shortId`, `fullId`; `launchSession` appends it to `<home>/journal`, the first appender; (b) the three fields added to `launch` (the host then also writes `prompt`, `flags`, `approvals`, the engine's values, F-006's); (c) a new kind that also holds `project` and `purpose` | (a) | R-013: a `kind` per transition; a session start is a transition of its own. The three fields are the ones the evidence names (R-013's counter-case). (b) couples the host to the engine's flags and approvals (R-014), which F-006 builds. (c) adds fields no reader needs under candidate 4 (a). R-020: the home holds the journal at `<home>/journal`; `launchSession` takes the home and joins the name (R-017, R-038). |
| 6 | Where the stub lives, in what language | (a) `test/claude-stub.ts` in Node, run through a two-line `sh` wrapper each test writes in its `mkdtemp` dir with `process.execPath` and the stub's inputs as arguments; (b) a committed executable `test/claude` with a `#!/usr/bin/env node` shebang and the exec bit in git; (c) a POSIX `sh` stub | (a) | Under `test/` and not `*.test.ts`: type-checked and linted, not collected, not counted, not mutated (pinned). `process.execPath` avoids a bare `node` from the `PATH` (R-031's refused shape), which (b) uses. The inputs as arguments keep the launch environment free for the test to inspect (D-3). (c) writes JSON by hand in `sh` and escapes tsc and Biome. |
| 7 | The launch cwd and environment | cwd: the project's registered `path` in all three. Env: (a) craftory's environment minus every `CLAUDE*` and `ANTHROPIC*` name; (b) craftory's environment unchanged (the `execFileSync` default, no code); (c) minus `CLAUDE*` only | (a) | The cwd is SES-1's main checkout, the `path` `init` registered; no `git` lookup. (a) reproduces the one environment PB2 pinned a launch in. When craftory runs from inside a Claude Code session, its environment holds 13 such names, among them `CLAUDE_CODE_SESSION_ID` and `CLAUDE_CODE_CHILD_SESSION` (pinned); what they do to a launched session is not pinned. Cost: one 6-line private function and one test, every mutant killed (pinned). (b) is D-1's choice if PB2's clean environment was probe hygiene only; F-007's bin runs from the owner's shell. (a) and (c) differ only for an owner authenticated through an `ANTHROPIC_*` gateway, not observed. |
| 8 | Sync or async spawn | (a) `execFileSync`; (b) `execFile` behind a promise; (c) `spawn` detached, not awaited | (a) | R-009 by analogy: sync until blocking is seen. `--bg` "returns immediately"; nothing runs on craftory's event loop yet (no bin, no watcher). (b) makes every caller async now for no observed need. (c) cannot read the short id. |
| 9 | The untrusted-workspace refusal | (a) out as a case: the generic non-zero-exit throw carries the CLI's own text (it names the dir and the fix), nothing appended, one stub test; (b) a dedicated refusal: match the text, throw an `Error` naming the trust command; (c) a trust pre-check before the launch | (a) | D-1. PRJ-5 (refuse with the command that trusts it) is its own requirement, outside F-005's covers, and the CLI's message already names the command. (b) adds a branch on a message format the docs could change. (c) reads Claude Code's private trust store, which no doc describes. |
| 10 | What `launchSession` returns | (a) nothing: the ids are in the journal (D-2); (b) the session record `{ name, shortId, fullId }`, also journaled (R-007's handle counter-case); (c) the ids only, the caller appends (the first appender moves to F-007) | (a) | No caller exists in F-005; the evidence reads the journal. D-2 holds until a caller needs the handle; F-006 or F-007 then weighs R-007 against a journal read. (c) splits the launch from its record: a crash between the two loses a running session's ids. |
| 11 | What the host takes for the settings | (a) the `SessionSettings` value, serialised by the host; (b) the state directory, the host calling `sessionSettings(home, stateDir)` itself | (a) | R-040: "the session host serialises it". F-006 adds `CRAFT_DRIVER_STATE` to the settings `env` (HND-2); with (a) it hands the host a different value and the host does not change. (b) saves the caller one call and makes F-006 edit the host. |

## Test strategy

The stub is the one double, and it is a real process. Real `mkdtemp` dirs; the home, the
checkout and the record file are under one `root`. `root` is
`realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')))`, so the stub's `cwd`
matches the given path on macOS (pinned). No test reads `homedir()` or runs `claude`.
Constants are independent literals, never imported from `src/`: `'--bg'`, `'--name'`,
`'--settings'`, `'agents'`, `'--json'`, `'--all'`, the names `'toy-F-005-1'`…, PB2's ids
`'12c837a3'` and `'12c837a3-f304-4644-9e1c-05cca156f1da'`, the messages.

### `test/session-host.test.ts` — `describe('launchSession')`

`beforeEach`: `root`, `home = join(root, 'home')` and `checkout = join(root, 'checkout')`
made with `mkdirSync`, `record = join(root, 'calls')`, a `Project`
`{ name: 'toy', path: checkout, backlog: 'BACKLOG.md', engine: 'craft', channel: 'slack', policy: {} }`,
fake `Date` at `2026-12-21T09:30:00.000Z`. `afterEach`: real timers,
`vi.unstubAllEnvs()`, `rmSync(root)`. Helpers: `stub(mode)` writes the wrapper and answers
its path; `calls()` reads the record lines; `launch(claude)` builds the `Launch` with
purpose `'F-005'`, prompt `'/craft:run F-005'` and `sessionSettings(home, join(home, 'run-a1'))`.

- "Given a project and a home with no journal, When a session is launched, Then the
  journal holds its name, its short id and its full id": `readJournal(<home>/journal)`
  equals `[{ kind: 'session', name: 'toy-F-005-1', shortId: '12c837a3', fullId:
  '12c837a3-f304-4644-9e1c-05cca156f1da', at: INSTANT }]`. This is R4, the evidence.
  Kills the field, kind, separator, `FIRST_SEQUENCE` and absent-journal mutants.
- "Given a project, When a session is launched, Then claude starts one background session
  in the checkout, then lists the sessions": `calls()` mapped to `{ args, cwd }` equals
  exactly two calls: `['--bg', '--name', 'toy-F-005-1', '--settings',
  JSON.stringify(settings), '/craft:run F-005']` in `checkout`, then `['agents', '--json',
  '--all']` in `checkout`. "One launch starts one session" is the single `--bg` call. R1.
- `it.each` table `EARLIER_JOURNALS`: `{ name: 'a launch event only', earlier: [LAUNCH],
  expected: 'toy-F-005-1' }`, `{ name: 'a session of another project and a launch',
  earlier: [SESSION, LAUNCH], expected: 'toy-F-005-2' }`, `{ name: 'two sessions',
  earlier: [SESSION, SESSION], expected: 'toy-F-005-3' }`: "Given a journal holding $name,
  When a session is launched, Then its name is $expected"; arrange with `appendEvent`,
  assert the last event `toMatchObject({ name: expected })`. Kills the `kind` filter and
  count mutants. R2.
- "Given CLAUDE and ANTHROPIC variables in its environment, When a session is launched,
  Then claude runs without them and with the others": `vi.stubEnv` sets `CLAUDECODE`,
  `CLAUDE_CODE_SESSION_ID`, `ANTHROPIC_BASE_URL` and `KEPT_BY_LAUNCH`; for each recorded
  call, `env` contains `KEPT_BY_LAUNCH` and no name matching `^(CLAUDE|ANTHROPIC)`. Only
  under candidate 7 (a) or (c); dropped under (b).
- `it.each` table `FAILED_LAUNCHES`: `{ name: 'an untrusted checkout', mode: 'untrusted',
  message: 'Workspace not trusted.' }`, `{ name: 'a launch that prints no short id', mode:
  'silent', message: 'no short id in the launch output' }`, `{ name: 'a session the
  listing lacks', mode: 'unlisted', message: 'no listed session has the short id
  12c837a3' }`: "Given $name, When a session is launched, Then it throws and the journal
  stays absent"; `toThrow(message)` and `lstatSync(<home>/journal, { throwIfNoEntry:
  false })` is `undefined`. R5.
- "Given a missing claude, When a session is launched, Then it throws ENOENT":
  `launch(join(root, 'missing'))`, `toThrow(expect.objectContaining({ code: 'ENOENT' }))`.

What coverage and Stryker see: `launchSession` runs in the test's process (the worker,
under Stryker), so every mutant in `src/session-host.ts` changes what reaches the stub or
what is parsed from it, and the assertions above see it (pinned 57 killed, 1 equivalent).
The stub runs in a child; it is outside `src/**/*.ts`, so neither tool counts it. Ten
tests, sixteen stub calls, ≈ 2 s for the file (pinned). The untrusted case echoes the
stub's stderr into the test output; the assertion reads the thrown message.

No property test: no parser/serialiser pair is added; the one pattern is pinned by the
stub's documented output.

## Out of scope

- The craft adapter, the launch prompt, `CRAFT_DRIVER_STATE`, the `launch` event's
  writer: F-006.
- The bin, the default home and `claude` path, `start`, the first caller: F-007 (R-024).
- The live launch with the real CLI: F-008.
- PRJ-5's refusal naming the trust command: its own requirement (candidate 9).
- Stopping, resuming, a supervisor restart, liveness: SES-4..SES-6, HND-7.
- Looking a session up by name before a relaunch: HND-5.
- `--model`, `--permission-mode`, the approvals: F-006, F-022.
- The meter (F-027), the guard (F-023), Remote Control (M4).
- Parallel launches into one home: F-043.
- A retry of an empty listing: E21 not observed on 2.1.353 (D-1).
