# Design — event-recorder-inline-settings

> Brief: F-004 (SES-1, SAF-7). The event recorder: a hook that writes each hook event in the
> craftory home. The settings craftory passes inline to a session: the state directory and
> the recorder, on top of the settings the session loads by itself. Evidence: tests replay
> the payloads PB2 captured and find each one in the recorded events; the inline settings
> hold craftory's additions only, and none replaces or removes a setting of the owner or of
> the repository. Not here: the guard (F-023), the session host and the stub `claude`
> (F-005), the craft adapter and `CRAFT_DRIVER_STATE` (F-006), the bin (F-007).
> Status: draft → self-reviewed ×2

## Context

- **Fourth code in the repo.** `src/` holds `status.ts`, `state-dir.ts`, `journal.ts`,
  `home.ts`, `registry.ts`, `init.ts`. No `bin`, no runtime dependency. This design adds two
  files to `src/` and one entry file at the repo root.
- **Exports this design builds next to (none changes):**
  - `src/journal.ts`: `appendEvent(journal, transition): void` stamps
    `at: new Date().toISOString()` and appends one JSON line; `readJournal(journal)` splits
    on `\n`, drops empty lines, `JSON.parse` each (R-011, R-012, R-016).
  - `src/home.ts`: `openHome(home: string): void` (refuses a home in a work tree, then
    `mkdirSync(home, { recursive: true, mode: 0o700 })`).
  - `src/registry.ts`: `projects.json` joined inside the home (R-019): the home functions
    take the home and join a fixed name.
  - `src/state-dir.ts`: `createStateDir(parent: string): string` (mkdtemp `run-XXXXXX`).
- **Binding rules.** D-1 (smallest code that passes the evidence; counter-case R-013 for a
  field of a persisted format), D-2 (a command returns nothing, a query answers). R-002
  (flat `src/`), R-003 (plain strings), R-009 (sync fs), R-012 (the writer stamps the time,
  tests pin it with fake timers), R-017 (home functions take the home from their caller, no
  default), R-020 (one journal at `<home>/journal`, transitions only), R-023 (no explicit
  file mode), R-024 (no `bin` until F-007).
- **PRD.** SES-1 (`docs/PRD.md` line 347): craftory's settings go inline, on top of the
  ones the session loads, and carry the state directory, the event recorder and the guard.
  SAF-7 (line 560): the session loads the owner's, the repository's and the local settings;
  craftory adds its own and removes none. HND-2 (line 373): the craft adapter passes
  `CRAFT_DRIVER_STATE` through the settings `env`, never an exported variable. HND-8 (line
  396): one new state directory per run. OBS-2 (line 607): the journal holds one event per
  transition. SES-3 (line 353) is the later reader of the recorded events.
- **PB2** (`docs/probes/PB2.md`). On Claude Code 2.1.353 a `--bg` session ran a bash + jq
  recorder registered inline on 29 events (11 fired). Its lines are `{ts, ms, payload}`;
  `payload` is the stdin JSON, untouched. Fixtures: `docs/probes/PB2/events-manual.jsonl`
  (25 lines) and `docs/probes/PB2/events-auto.jsonl` (23 lines). Fact 12: the inline `env`
  reached the hook. Fact 6: `cwd` changes after `EnterWorktree`, `session_id` stays. The
  fixtures hold the owner's absolute paths: this doc cites them by file and line only.
- **Claude Code docs, read 2026-12-21:**
  - `https://code.claude.com/docs/en/cli-reference`, `--settings`: a file or an inline JSON
    string; "Values you set here override the same keys in your `settings.json` files for
    this session, but most lists merge with theirs. Keys you omit keep their file-based
    values."
  - `https://code.claude.com/docs/en/settings.md`: precedence, highest first: managed,
    command line (`--settings`), project local, shared project, user. "Lists merge instead
    of overriding." Hooks: "Hook entries merge across settings levels rather than replacing
    each other." "An `env` block inside a settings file is an ordinary key and follows the
    levels above."
  - `https://code.claude.com/docs/en/settings-reference.md#env`: "when more than one
    settings file sets a variable, the highest-precedence one applies", and it speaks of
    "the merged `env`". So the docs state a per-variable merge. Not pinned by a live run.
    `env` from `--settings` applies "at startup"; project and local `env` waits for trust.
  - `https://code.claude.com/docs/en/hooks.md`: 35 events. Shell form (`args` absent) runs
    `sh -c <command>` on macOS and Linux; exec form (`args` present) spawns `command`
    directly. Omitted matcher = every occurrence. Exit 0 = no decision; exit 2 = blocking
    error on events that can block; other non-zero = non-blocking error. Stdout on exit 0
    enters the model's context on `UserPromptSubmit`, `UserPromptExpansion`, `SessionStart`
    and `PostModelSwitch`. Timeouts: 600 s default for a command hook; "`SessionEnd`: hooks
    share a 1.5-second budget". `WorktreeCreate` "Replaces default git behavior".
- **Runtime and gate.** Node v22.22.3 here, `engines` `^22.18 || >=24.2`, type stripping,
  `erasableSyntaxOnly`, `exactOptionalPropertyTypes`, `.ts` imports. `tsconfig.json`
  `include`: `src`, `test`, `*.ts`. Biome: `**` minus `*.md`. Vitest coverage and Stryker
  `mutate`: `src/**/*.ts`. `npm test` = `tsc --noEmit` + `biome check` +
  `vitest run --coverage` (80 % lines). CI runs `stryker run` (break 80).
- **Test style.** As `test/journal.test.ts`: `mkdtempSync(join(tmpdir(), 'craftory-test-'))`
  in `beforeEach`, `rmSync` in `afterEach`, `vi.useFakeTimers({ toFake: ['Date'] })`,
  `it.each` with `$name`, Given/When/Then titles, `// Arrange / Act / Assert`, a `sut`,
  `toThrow(expect.objectContaining({ code }))`. No `node:fs` mock.

## Requirements

1. R1. `recordEvent(home, payload)` appends one line to `<home>/events`: the payload JSON
   from the hook's stdin, parsed, under `payload`, stamped with the current UTC instant
   under `at`. Earlier bytes stay. The first call creates the file.
2. R2. Every payload of both PB2 fixture files, recorded in order, reads back with
   `readEvents(home)` deep-equal and in the same order. This is the first half of the
   evidence.
3. R3. `homeFrom(env)` answers the value of `CRAFTORY_HOME` in the given env and throws an
   `Error` naming the variable when it is unset.
4. R4. The entry `record-event.ts`, run by the command the settings hold, with a PB2
   payload on stdin and the settings' `env` as its whole environment, exits 0, prints
   nothing on stdout, and the payload is in the recorded events. With `CRAFTORY_HOME`
   unset it exits 1 (never 2) and records nothing.
5. R5. `sessionSettings(home, stateDir)` answers an object with exactly two keys: `env`,
   holding exactly `CRAFTORY_HOME` and `CRAFTORY_STATE_DIR`, and `hooks`, holding the
   recorder, one handler per recorded event, and nothing else. This is the second half of
   the evidence (see "Additions only").
6. R6. Filesystem and parse errors are rethrown, never swallowed: a missing home throws
   `ENOENT`; stdin that is not JSON throws.

## Design

### `src/` tree

```
record-event.ts     hook entry: reads env and stdin, calls the recorder   (outside src/: not counted)
src/
  status.ts  state-dir.ts  journal.ts  home.ts  registry.ts  init.ts   (exist, unchanged)
  recorder.ts         HOME_VARIABLE, homeFrom, recordEvent, readEvents, types   (node:fs sync)
  session-settings.ts STATE_DIR_VARIABLE, sessionSettings, type SessionSettings  (pure)
test/
  recorder.test.ts  session-settings.test.ts
```

One concept per file (R-002). No port: the fs is a real temp dir, the hook process is a
real `sh -c` spawn, nothing needs a swap.

### Home layout

```
<home>/              0700 (R-022)
  projects.json      registry (R-019)
  journal            transitions (R-020), first appender F-007
  events             recorded hook events: JSON lines, every session of every project;
                     created by the first recorder call; no explicit mode (R-023)
```

### Flow

```
craftory (F-005 later; a test now)
  sessionSettings('<home>', '<state-dir>')
    → { env: { CRAFTORY_HOME, CRAFTORY_STATE_DIR },
        hooks: { SessionStart: [ { hooks: [ { type: command, command: '<node> <repo>/record-event.ts', timeout: 10 } ] } ], … 11 events } }
  claude --bg --settings '<JSON.stringify of it>'   (F-005)
        │
        ▼  on each registered event
Claude Code: sh -c '<node> <repo>/record-event.ts'   env ⊇ { CRAFTORY_HOME }, stdin = payload JSON
        │
        ▼
record-event.ts: recordEvent(homeFrom(process.env), readFileSync(0, 'utf8'))
        │
        ▼
<home>/events  += {"at":"2026-12-21T09:30:00.000Z","payload":{"session_id":"s-1","hook_event_name":"Stop", …}}\n
   exit 0, stdout empty            (unset CRAFTORY_HOME / missing home / bad JSON → stderr stack, exit 1: non-blocking)
```

Example. `sessionSettings('/h', '/h/run-a1')` answers:

```json
{
  "env": { "CRAFTORY_HOME": "/h", "CRAFTORY_STATE_DIR": "/h/run-a1" },
  "hooks": {
    "SessionStart": [{ "hooks": [{ "type": "command", "command": "<node> <repo>/record-event.ts", "timeout": 10 }] }],
    "…": "the same group under each of the 11 events"
  }
}
```

`<node>` is `process.execPath`; `<repo>` is the directory `record-event.ts` sits in,
found from `import.meta.dirname`. F-005 passes `JSON.stringify` of the object to
`--settings`.

### `src/recorder.ts`

```ts
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type HookPayload = Readonly<Record<string, unknown>>;
export type RecordedEvent = {
  readonly at: string;
  readonly payload: HookPayload;
};
type Env = Readonly<Record<string, string | undefined>>;

export const HOME_VARIABLE = 'CRAFTORY_HOME';
const EVENTS_FILE = 'events';
const LINE_END = '\n';

export const homeFrom = (env: Env): string => {
  const home = env[HOME_VARIABLE];
  if (home === undefined) throw new Error(`${HOME_VARIABLE} is not set`);
  return home;
};

export const recordEvent = (home: string, payload: string): void => {
  const event: RecordedEvent = {
    at: new Date().toISOString(),
    payload: JSON.parse(payload),
  };
  appendFileSync(join(home, EVENTS_FILE), `${JSON.stringify(event)}${LINE_END}`);
};

export const readEvents = (home: string): readonly RecordedEvent[] =>
  readFileSync(join(home, EVENTS_FILE), 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map((line): RecordedEvent => JSON.parse(line));
```

Notes:

- `homeFrom` is a query (D-2) and takes the env as a parameter: the entry passes
  `process.env`, tests pass a literal. No default: unset throws. `recordEvent` and
  `readEvents` take the home from their caller (R-017) and join a fixed name, as
  `registry.ts` does.
- `recordEvent` parses and re-serialises the payload. That guarantees one line per event
  whatever whitespace the stdin carries, and makes `payload` an object a reader gets back
  deep-equal (pinned over all 48 fixture payloads).
- `at` is stamped by the writer, as R-012 does for the journal; tests pin it with fake
  timers. No `kind`: the file holds one kind of line, and `payload.hook_event_name` already
  names the event.
- `readEvents` mirrors `readJournal`. The `JSON.parse` annotation is the same accepted
  boundary as R-016: craftory alone writes `events`.

### `record-event.ts` (repo root)

```ts
import { readFileSync } from 'node:fs';
import { homeFrom, recordEvent } from './src/recorder.ts';

const STDIN = 0;

recordEvent(homeFrom(process.env), readFileSync(STDIN, 'utf8'));
```

Two statements, no branch. All logic is in `src/recorder.ts`, where coverage and Stryker
see it. The root place is covered by `tsconfig.json` `*.ts` and Biome `**` (both pinned
below) and is outside `src/**/*.ts`, so coverage and Stryker do not count a file they
cannot reach (it runs in a spawned child). An uncaught throw exits 1 with the stack on
stderr: a non-blocking error for Claude Code, never exit 2. It prints nothing on stdout.

### `src/session-settings.ts`

```ts
import { join } from 'node:path';
import { HOME_VARIABLE } from './recorder.ts';

export const STATE_DIR_VARIABLE = 'CRAFTORY_STATE_DIR';
const RECORDER_ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
const RECORDER_TIMEOUT_SECONDS = 10;
const RECORDED_EVENTS = [
  'InstructionsLoaded', 'SessionStart', 'UserPromptSubmit', 'PreToolUse',
  'PermissionRequest', 'Notification', 'PostToolUse', 'PostToolBatch',
  'Stop', 'SubagentStop', 'SessionEnd',
];

type CommandHook = {
  readonly type: 'command';
  readonly command: string;
  readonly timeout: number;
};
type HookGroup = { readonly hooks: readonly CommandHook[] };
export type SessionSettings = {
  readonly env: Readonly<Record<string, string>>;
  readonly hooks: Readonly<Record<string, readonly HookGroup[]>>;
};

const RECORDER_GROUP: HookGroup = {
  hooks: [
    {
      type: 'command',
      command: `${process.execPath} ${RECORDER_ENTRY}`,
      timeout: RECORDER_TIMEOUT_SECONDS,
    },
  ],
};

export const sessionSettings = (home: string, stateDir: string): SessionSettings => ({
  env: { [HOME_VARIABLE]: home, [STATE_DIR_VARIABLE]: stateDir },
  hooks: Object.fromEntries(RECORDED_EVENTS.map((event) => [event, [RECORDER_GROUP]])),
});
```

Notes:

- A query: it answers a value and touches nothing. F-005 serialises it for `--settings`.
- The shape is PB2's, pinned on 2.1.353: shell form, `type` + `command` + `timeout: 10`,
  no `matcher` (match all). The 11 events are the ones PB2 saw fire; each has a fixture
  payload. `WorktreeCreate` and `WorktreeRemove` are never registered: a hook there
  replaces the worktree a background session makes.
- `process.execPath` is the Node that runs craftory, so it has type stripping. A bare
  `node` would resolve on the `PATH` of Claude Code's environment, which may hold another
  Node.
- `CRAFTORY_STATE_DIR` carries the run's state directory (HND-8). Nothing reads it in this
  item. F-006 adds `CRAFT_DRIVER_STATE` beside it for craft (HND-2); the plain adapter
  (HND-3) reads `CRAFTORY_STATE_DIR`. The names do not collide.
- The guard (F-023) is a later entry in `hooks`: the type allows it, nothing else changes.

### Additions only (SAF-7)

```
scope (highest first)      what craftory's inline block can do to it
managed                    nothing: higher than --settings
--settings (craftory)      env: CRAFTORY_HOME, CRAFTORY_STATE_DIR   hooks: recorder × 11
project local / project /  hooks: merged, never replaced (settings.md)
user                       env: per variable, the higher one wins (settings-reference#env);
                                craftory names only CRAFTORY_* variables: it shadows one of the
                                owner's or the repository's only if they already use that prefix
                           every other key: omitted by craftory → keeps its file value (cli-reference)
```

The test proves what the value controls: no top-level key but `env` and `hooks` (so no
scalar is overridden), only `CRAFTORY_`-prefixed variables (so no variable of the owner or
repository is shadowed unless it already uses craftory's names), and every handler is the
recorder (so no handler of another scope is restated). That the session then merges these
as the docs say is a stated limit: documented, not pinned live (Decision candidate 9). A
live check belongs to SES-7's preflight.

### Edge behaviour: in or out

| Case | In F-004? | Behaviour | Why |
|---|---|---|---|
| first event, `events` absent | in | created by `appendFileSync` | R1 |
| home directory missing | in, as no swallow | `ENOENT`, exit 1, Claude Code goes on | the session host opens the home first |
| `CRAFTORY_HOME` unset | in | throws naming it, exit 1, nothing written | R3, R4 |
| stdin not JSON | in, as no swallow | `JSON.parse` throws, exit 1, nothing written (pinned) | R6 |
| stdin JSON but not an object | out | recorded as given | Claude Code always sends an object; not observed |
| `CRAFTORY_HOME` empty or relative | out | `events` lands in the hook's cwd, the repository | `sessionSettings` is given the home `openHome` opened; not observed (D-1) |
| several hooks or sessions appending at once | in | whole lines, any order (pinned on macOS, up to 1 MiB lines) | parallel hooks, several projects |
| hook after `EnterWorktree` (cwd moves) | in | unchanged: the home is absolute | PB2 fact 6 |
| `SessionEnd` 1.5 s budget | in | one call ≈ 45 ms (pinned) | hooks.md |
| a space in the Node path or the install path | out | `sh -c` splits the command, the hook fails | dev, CI and Stryker sandbox paths have none (D-1) |
| craftory installed under `node_modules` | out | type stripping refuses the entry (F-003 pinned) | F-007 picks the install |
| events file growth, rotation, a reader per session | out | grows forever; readers filter on `session_id` | SES-3's need, not observed |
| the 18 registered-never-fired events, and the 4 unpinned ones | out | not registered | no fixture, not observed; see candidate 6 |
| `async: true`, a `matcher`, exec form `args` | out | not set | PB2 pinned the sync shell form |
| file mode of `events` | out | umask default inside the `0700` home | R-023 |

### Pinned behaviour

Pinned on 2026-12-21 (UTC), macOS, Node v22.22.3, in a throwaway copy of the repo (a
`mktemp -d` and a scratch dir, never the worktree, no `claude`, no network).

Spike: the sketches above plus tests in the shape of the test strategy.

| Probe | Result |
|---|---|
| `npx tsc --noEmit` with a type error added to root `record-event.ts` | reports `record-event.ts(8,7): error TS2322` (the root file is type-checked) |
| `npx biome check record-event.ts` with an unused variable | reports `lint/correctness/noUnusedVariables` (the root file is linted) |
| `npm test` equivalent (tsc, biome, vitest with coverage) | green, 100 % lines; `record-event.ts` absent from the report |
| `import.meta.dirname` in `src/session-settings.ts` under vitest | the spawned command found `record-event.ts` |
| `npx stryker run --mutate src/recorder.ts` | 100 % (20 killed); the dry run ran the spawn tests, whose child loaded the instrumented `src/recorder.ts` under type stripping and passed |
| `npx stryker run --mutate src/session-settings.ts` | 100 % (26 killed), event names and timeout included |
| fixture read with `join(import.meta.dirname, '..', 'docs', 'probes', 'PB2', file)` under vitest and in Stryker's sandbox | read |
| replay of all 48 payloads through `recordEvent` then `readEvents` | deep-equal, in order |

Entry process (`sh -c '<node> record-event.ts'` or `node record-event.ts`):

| Case | Exit | stdout | stderr | Written |
|---|---|---|---|---|
| env `{ CRAFTORY_HOME, CRAFTORY_STATE_DIR }` only, a JSON object on stdin | 0 | empty | empty | one line |
| `CRAFTORY_HOME` unset (env `{}`) | 1 | empty | stack, `Error: CRAFTORY_HOME is not set` | nothing |
| stdin `not json` | 1 | empty | stack | nothing |
| `CRAFTORY_HOME` names a missing dir | 1 | empty | `ENOENT … open '<dir>/missing/events'` | nothing |
| wall time, 20 calls in a row | — | — | — | ≈ 45 ms per call; 54 ms through `spawnSync('sh', ['-c', …])` |

`appendFileSync` with concurrent appenders: 16 Node processes appending to one file at
once, each line a JSON object:

| Line size | Lines | Lines that fail `JSON.parse` |
|---|---|---|
| 1 400 B | 1 600 | 0 |
| 64 KiB | 1 600 | 0 |
| 1 MiB | 160 | 0 |

Not pinned: Linux (CI runs the tests, not the concurrency probe); a live session; how
Claude Code merges `env` across scopes (documented only).

### Suggested parts

| Part | Files | Context block |
|---|---|---|
| 1 | `src/recorder.ts`, `test/recorder.test.ts` | new exports `type HookPayload`, `type RecordedEvent`, `HOME_VARIABLE`, `homeFrom(env: Readonly<Record<string, string \| undefined>>): string`, `recordEvent(home: string, payload: string): void`, `readEvents(home: string): readonly RecordedEvent[]`; copy the shape of `src/journal.ts` (`appendEvent`, `readJournal`, `LINE_END`) and of `test/journal.test.ts` (fake timers, `EARLIER_BYTES`, ENOENT tests); fixtures `docs/probes/PB2/events-manual.jsonl` and `events-auto.jsonl` read with `join(import.meta.dirname, '..', 'docs', 'probes', 'PB2', file)` |
| 2 | `record-event.ts` (root), `src/session-settings.ts`, `test/session-settings.test.ts` | new exports `STATE_DIR_VARIABLE`, `type SessionSettings`, `sessionSettings(home: string, stateDir: string): SessionSettings`; imports `HOME_VARIABLE` from part 1; spawn with `spawnSync('sh', ['-c', command], { input, env: { ...settings.env }, encoding: 'utf8' })` from `node:child_process`; assert with `readEvents` (part 1) and `lstatSync(…, { throwIfNoEntry: false })` |

Each part's gate: `npm test`, then `npx stryker run --mutate src/recorder.ts` (part 1) or
`npx stryker run --mutate src/session-settings.ts` (part 2). If the dry run dies with
"Worker exited unexpectedly", read the owner's Stryker rule (`stryker.md` in the user-level
rules) first. Biome flags `settings.hooks['SessionStart']` (`useLiteralKeys`): write
`settings.hooks.SessionStart`.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| 1 | Where recorded events go | **A** one JSON lines file `<home>/events` for every session of every project. **B** one file per session, `<home>/events/<session_id>`. **C** the journal of R-020, as a `kind: 'hook'` event | **A** | Hook events are not transitions: OBS-2 keeps the journal to one event per transition, and R-016 relies on craftory alone shaping journal lines; C breaks both and floods the journal. B turns a payload field into a path segment (needs a check against `../`) and a `mkdir`; a per-session reader is SES-3's need, not observed. A mirrors R-020's posture: one named file, created by its first appender. |
| 2 | Shape of a recorded line; who stamps the time | **A** `{ at, payload }`: `at` from `new Date().toISOString()` in `recordEvent` (R-012 posture), `payload` the parsed stdin. **B** PB2's `{ ts, ms, payload }` (seconds ISO plus epoch ms). **C** the payload line verbatim, no stamp | **A** | The payload carries no time, and a line written without one cannot get it later: R-013's counter-case says add it now. One ISO field with milliseconds holds what B's two fields hold. Writer-stamped, fake-timer tests, as the journal. No `kind`: one kind of line; `hook_event_name` discriminates. |
| 3 | The recorder process | **A** a Node `.ts` entry run by `process.execPath`, logic in `src/recorder.ts`. **B** bash + jq, as PB2. **C** A, run by a bare `node` | **A** | A keeps the logic under coverage and Stryker (pinned 100 %), adds no `jq` dependency on the owner's machine, and costs ≈ 45 ms per event, far below `SessionEnd`'s 1.5 s budget. B is untestable by vitest and Stryker. C depends on the `PATH` of Claude Code's environment, which may hold a Node without type stripping. |
| 4 | How the hook learns the home | **A** `CRAFTORY_HOME` in the inline `env`, read by `homeFrom(process.env)`. **B** argv in the shell-form command: `<node> <entry> <home>`. **C** exec form: `command: <node>`, `args: [<entry>, <home>]` | **A** | Flag: R-017 refused "a `homePath()` that reads `CRAFTORY_HOME` with a default under the user home". A has no default and keeps every home function on a parameter; the env is the hook's only channel and the entry is the caller. If the owner reads A as re-opening R-017, B is the fallback. A is the channel PB2 pinned (fact 12), and the `env` block is needed anyway for the state directory (HND-2). B puts a path through `sh` quoting. C was not pinned on 2.1.353. |
| 5 | Where the entry file lives | **A** `record-event.ts` at the repo root. **B** `bin/record-event.ts`, adding `bin` to `tsconfig.json` `include`. **C** `src/record-event.ts`, excluded in `vitest.config.ts` coverage and `stryker.config.json` `mutate` | **A** | A needs no config change: `*.ts` and `**` already type-check and lint it (pinned); `src/**/*.ts` leaves it out of coverage and mutation, which cannot reach a spawned child. B adds a folder and reads like the `bin` R-024 defers. C adds two exclusions to keep an unreachable file from counting. |
| 6 | Which events the settings register | **A** the 11 PB2 saw fire. **B** PB2's 29 (accepted by 2.1.353, 18 never fired). **C** all 33 documented events but the two worktree ones | **A** | Each of the 11 has a fixture payload the evidence replays (D-1). B is cheap and pinned as accepted, but 18 events with no observed payload. C adds four events no probe ran on 2.1.353 (`PreSkillShellCommand`, `PreModelSwitch` can block; `FileChanged` needs a `matcher`; `MessageDisplay`); the installed CLI's help says, of one mode, that settings files failing validation are silently ignored, which would lose the whole block. |
| 7 | How the state directory enters the settings | **A** `CRAFTORY_STATE_DIR` in `env`; F-006 adds `CRAFT_DRIVER_STATE` beside it. **B** `sessionSettings` takes an env map from the adapter; no state variable named here. **C** name it `CRAFT_DRIVER_STATE` now | **A** | The brief delivers the state directory in the settings; A does it under craftory's own name, so no collision with F-006 and a name the plain adapter (HND-3) can read. B is an abstraction for a later caller. C takes F-006's piece and gives a plain session a craft variable. |
| 8 | How "additions only" is proven | **A** a test on the value: keys exactly `env` and `hooks`, every `env` name `CRAFTORY_`-prefixed, every handler the recorder; the merge is cited from the docs. **B** A plus a test that merges the value into fixture owner and repository settings with a model of the documented rules. **C** leave it to SES-7's preflight live check | **A** | The value is what craftory controls; A proves it adds no scalar, shadows no foreign variable and restates no foreign handler. B tests a model craftory wrote of Claude Code, not Claude Code. C leaves the evidence unproven in this item. |
| 9 | The `env` merge across scopes | **A** accept the documented per-variable merge (settings-reference#env), state it as not pinned live. **B** a live probe before part 2: an `env` variable in a user or project settings file plus the inline block, both seen by the hook (a paid session; the owner runs it). **C** keep the home out of `env` (candidate 4 B or C) | **A** | The docs say "the highest-precedence one applies" per variable and speak of "the merged `env`". C does not remove the risk: the state directory goes through `env` anyway (HND-2). B is the proof if the owner wants it before the session host. SES-7 already plans the live check. |
| 10 | What `recordEvent` and `readEvents` take | **A** the home, joining the fixed name `events` inside (R-017, as `registry.ts`). **B** the events file path, as `appendEvent` takes the journal path (R-015), plus a query `eventsFile(home)` | **A** | With A the entry holds no logic: `recordEvent(homeFrom(process.env), stdin)`. B adds a function, and its join sits either in the entry, out of Stryker's reach, or in a third export. |
| 11 | A reader in `src/` | **A** `readEvents(home)` in `src/recorder.ts`, used by the tests now and SES-3 later. **B** no reader: the tests parse the file themselves | **A** | The evidence is "find each one in the recorded events": reading them is part of it, as `readJournal` was for the journal. B duplicates the parse in two test files and leaves it unmutated. |
| 12 | What `sessionSettings` answers | **A** the object; F-005 calls `JSON.stringify`. **B** the JSON string for `--settings` | **A** | The tests read fields off the object. F-005 owns the command line. B makes every test parse first. |

Settled before this design, never candidates: flat `src/` (R-002); plain strings (R-003);
sync `node:fs` (R-009); writer-stamped time (R-012, applied by analogy); no file mode
(R-023); no `bin` (R-024); `journal.ts` unchanged (R-015, R-020).

## Test strategy

No collaborators to double. Real `mkdtemp` dirs; no test reads `homedir()` or the real
`CRAFTORY_HOME`: spawned children get the settings' `env` as their whole environment.
Constants in the tests are independent literals (the event names, `'CRAFTORY_HOME'`,
`'CRAFTORY_STATE_DIR'`, `10`), never imported from `src/`, so Stryker's literal mutants
die.

### `test/recorder.test.ts` — `describe('recorder')`

`beforeEach`: `home = mkdtempSync(…)`, fake `Date`, `vi.setSystemTime(INSTANT)`.

- `describe('homeFrom')`
  - `it.each` table `HOMES`: `{ name: 'only CRAFTORY_HOME', env: { CRAFTORY_HOME: '/h' } }`,
    `{ name: 'CRAFTORY_HOME among other variables', env: { PATH: '/bin', CRAFTORY_HOME: '/h' } }`:
    "Given an env with $name, When the home is read, Then it returns its value".
  - "Given an env without CRAFTORY_HOME, When the home is read, Then it throws an error
    naming CRAFTORY_HOME".
- `describe('recordEvent')`
  - "Given events with earlier bytes, When a payload is recorded, Then only its stamped
    line is added" (exact bytes: `EARLIER_BYTES + STOP_LINE`, as `test/journal.test.ts`).
  - "Given a payload spread over several lines, When it is recorded, Then it is one line"
    (`'{\n  "session_id": "s-1",\n  "hook_event_name": "Stop"\n}'` gives `STOP_LINE`).
  - "Given a missing home, When a payload is recorded, Then it throws ENOENT".
  - "Given a payload that is not JSON, When it is recorded, Then it throws and nothing is
    written" (`lstatSync(events, { throwIfNoEntry: false })` is `undefined`).
- `describe('readEvents')`
  - `it.each` table `PB2_FIXTURES`: `{ file: 'events-manual.jsonl' }` (25 payloads),
    `{ file: 'events-auto.jsonl' }` (23 payloads): "Given every payload of $file recorded
    in order, When the events are read, Then they hold each payload in order, stamped".
    Arrange: read the fixture, keep each line's `payload`, `recordEvent(home,
    JSON.stringify(payload))` for each. Assert: `toEqual(payloads.map((payload) => ({ at:
    INSTANT, payload })))`. Deep equality covers every key, nested `tool_response`
    included. This is R2, the first half of the evidence.
  - "Given no recorded event, When the events are read, Then it throws ENOENT".

### `test/session-settings.test.ts` — `describe('sessionSettings')` and `describe('the recorder command')`

- `describe('sessionSettings')`
  - "Given a home and a state directory, When the settings are built, Then they register
    the recorder on each recorded event": `toEqual({ env: { CRAFTORY_HOME: '/h',
    CRAFTORY_STATE_DIR: '/h/run-a1' }, hooks: Object.fromEntries(EVENTS.map((event) =>
    [event, [{ hooks: [{ type: 'command', command: expect.stringMatching(/ \S*record-event\.ts$/),
    timeout: 10 }] }]])) })`, with `EVENTS` the test's own list of the 11 names. Kills the
    event-name, timeout and variable-name mutants.
  - "Given a home and a state directory, When the settings are built, Then they hold
    craftory's additions only": three assertions on the value: `Object.keys(sut)` equals
    `['env', 'hooks']`; every `Object.keys(sut.env)` starts with `CRAFTORY_`; every handler
    under every event has the same recorder `command`. This is R5, the second half of the
    evidence; the merge itself is the stated limit of candidate 9.
  - "Given the settings, When the worktree events are looked up, Then neither is
    registered": `sut.hooks` has no `WorktreeCreate` and no `WorktreeRemove` key.
- `describe('the recorder command')` (spawned; `home = mkdtempSync(…)`, the command taken
  from `sessionSettings(home, join(home, 'run-a1')).hooks.SessionStart[0].hooks[0].command`)
  - `it.each` table `CONTEXT_EVENTS`: manual line 4 (`SessionStart`) and manual line 5
    (`UserPromptSubmit`), the events whose stdout enters the model's context: "Given the
    $name payload on stdin, When the recorder command runs, Then it exits 0, prints
    nothing and the payload is recorded". `spawnSync('sh', ['-c', command], { input:
    JSON.stringify(payload), env: { ...settings.env }, encoding: 'utf8' })`; assert
    `toMatchObject({ status: 0, stdout: '' })` and `readEvents(home).map(({ payload }) =>
    payload)` equals `[payload]`. Proves R4, the `command` string, `process.execPath`,
    `import.meta.dirname` and the entry together.
  - "Given an env without CRAFTORY_HOME, When the recorder command runs, Then it exits 1
    and records nothing": `env: {}`, `status` is `1` (not `2`), `events` absent.

What coverage and Stryker see: the child runs `record-event.ts` and its own copy of
`src/recorder.ts`. Coverage counts neither for the child; `record-event.ts` is outside
`src/**/*.ts`, so it is not in the report at all. Stryker's active mutant lives in the
worker, not the child, so the spawn tests kill no `recorder.ts` mutant; the in-process
tests above do (pinned 100 %). For `session-settings.ts` the spawn tests do kill
mutants: a wrong entry path or Node path fails the spawn. Each spawn costs ≈ 54 ms
(pinned); three spawns keep the file well under a second.

No property test: the round trip is `JSON.parse` / `JSON.stringify`, the platform's, and
the 48 real payloads cover the input space PB2 observed.

## Out of scope

- The guard in the inline settings: F-023.
- The session host, `--settings` serialisation, the session name, the stub `claude`:
  F-005.
- The craft adapter and `CRAFT_DRIVER_STATE`: F-006.
- The `bin`, the default home path, an installed entry: F-007 (R-024).
- A reader per session, filtering on `session_id`, the hand-off logic over events: SES-3.
- A live check that the inline settings reach the session and merge as documented:
  SES-7's preflight.
- The 18 never-fired and 4 unpinned events: no payload observed (candidate 6).
- Rotation or size limits on `events`: not observed.
- Shell quoting of the command, an empty or relative `CRAFTORY_HOME`: not observed (D-1).
