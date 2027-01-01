# Design — event-recorder-inline-settings

> Brief: F-004 (SES-1, SAF-7). The event recorder: a hook that writes each hook event in the
> craftory home. The settings craftory passes inline to a session: the state directory and
> the recorder, on top of the settings the session loads by itself. Evidence: tests replay
> the payloads PB2 captured and find each one in the recorded events; the inline settings
> hold craftory's additions only, and none replaces or removes a setting of the owner or of
> the repository. Not here: the guard (F-023), the session host and the stub `claude`
> (F-005), the craft adapter and `CRAFT_DRIVER_STATE` (F-006), the bin (F-007).
> Status: draft → self-reviewed ×2 → revised against rulings R-029..R-041 (no open candidate)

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
- **Binding rules.** D-1 (smallest code that passes the evidence; counter-cases R-013 for a
  field of a persisted format and R-041 for a path put in a shell command), D-2 (a command returns nothing, a query answers). R-002
  (flat `src/`), R-003 (plain strings), R-009 (sync fs), R-012 (the writer stamps the time,
  tests pin it with fake timers), R-017 (home functions take the home from their caller, no
  default), R-020 (one journal at `<home>/journal`, transitions only), R-023 (no explicit
  file mode), R-024 (no `bin` until F-007). R-029..R-041 settle this design (see "Decision
  candidates"). D-3 (from R-032): a value reaches a process as an argument; the settings
  `env` carries only what another program must read there (counter-case: the state
  directory, R-035). D-4 (from R-031, R-033): a process entry reads its inputs and calls one
  function of `src`.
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
3. R3. `recordEvent` given no home (`undefined`, the entry's missing argument) or an empty
   home (`''`, the entry's empty argument) throws an `Error` naming the missing home
   argument, before the payload is parsed and before anything is written. No code reads a
   home path from the environment (R-032).
4. R4. The entry `record-event.ts`, run by the command the settings hold
   (`'<node>' '<entry>' '<home>'`, each word in POSIX single quotes, R-041), with a PB2
   payload on stdin and the settings' `env` as its whole environment, exits 0, prints
   nothing on stdout, and the payload is in the recorded events of that home and nowhere
   else, also when the home holds a space or a single quote. Run with no home argument or
   with an empty one it exits 1 (never 2), prints nothing on stdout, names the missing
   argument on stderr and writes nothing.
5. R5. `sessionSettings(home, stateDir)` answers an object with exactly two keys: `env`,
   holding exactly `CRAFTORY_STATE_DIR` (R-035), and `hooks`, holding the recorder with the
   home as its single-quoted argument, one handler per recorded event, and nothing else. This is the
   second half of the evidence (see "Additions only").
6. R6. Filesystem and parse errors are rethrown, never swallowed: a missing home throws
   `ENOENT`; stdin that is not JSON throws.

## Design

### `src/` tree

```
record-event.ts     hook entry: reads argv[2] and stdin, calls recordEvent   (outside src/: not counted)
src/
  status.ts  state-dir.ts  journal.ts  home.ts  registry.ts  init.ts   (exist, unchanged)
  recorder.ts         recordEvent, readEvents, types                    (node:fs sync)
  session-settings.ts sessionSettings, type SessionSettings                      (pure)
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
    → { env: { CRAFTORY_STATE_DIR },
        hooks: { SessionStart: [ { hooks: [ { type: command, command: "'<node>' '<repo>/record-event.ts' '<home>'", timeout: 10 } ] } ], … 11 events } }
  claude --bg --settings '<JSON.stringify of it>'   (F-005)
        │
        ▼  on each registered event
Claude Code: sh -c "'<node>' '<repo>/record-event.ts' '<home>'"   argv[2] = <home>, stdin = payload JSON
        │
        ▼
record-event.ts: recordEvent(process.argv[2], readFileSync(0, 'utf8'))
        │
        ▼
<home>/events  += {"at":"2026-12-21T09:30:00.000Z","payload":{"session_id":"s-1","hook_event_name":"Stop", …}}\n
   exit 0, stdout empty            (no or empty home argument / missing home / bad JSON → stderr stack, exit 1: non-blocking)
```

Example. `sessionSettings('/h', '/h/run-a1')` answers:

```json
{
  "env": { "CRAFTORY_STATE_DIR": "/h/run-a1" },
  "hooks": {
    "SessionStart": [{ "hooks": [{ "type": "command", "command": "'<node>' '<repo>/record-event.ts' '/h'", "timeout": 10 }] }],
    "…": "the same group under each of the 11 events"
  }
}
```

`<node>` is `process.execPath`; `<repo>` is the directory `record-event.ts` sits in,
found from `import.meta.dirname`; the home is the last word of the command, so the
command is built per call. Each word sits in single quotes; a home `/it's h` becomes the
word `'/it'\''s h'` (close the quote, an escaped quote, reopen). F-005 passes
`JSON.stringify` of the object to `--settings`.

### `src/recorder.ts`

```ts
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type HookPayload = Readonly<Record<string, unknown>>;
export type RecordedEvent = {
  readonly at: string;
  readonly payload: HookPayload;
};

const MISSING_HOME = 'the craftory home argument is missing';
const EVENTS_FILE = 'events';
const LINE_END = '\n';

export const recordEvent = (
  home: string | undefined,
  payload: string,
): void => {
  if (!home) throw new Error(MISSING_HOME);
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

- `recordEvent` takes `home: string | undefined` because the entry hands it
  `process.argv[2]` as is: under `noUncheckedIndexedAccess` that is `string | undefined`,
  and D-4 keeps the check out of the entry. So the missing-argument check is the first
  line of `recordEvent`, where coverage and Stryker see it. It throws before the payload is
  parsed and before any write; the message names the argument, not a variable (R-032: no
  code reads a home path from the environment). No default (R-017).
- The check is `!home`: it refuses `undefined` and `''` in one condition. The quoting of
  R-041 makes an empty home reach the entry as an empty argument (`sh -c` no longer drops
  the word); unchecked, `join('', 'events')` is `events`, a silent write in the hook's cwd,
  the repository. An empty argument is a missing home, so the message stays. Refused
  shapes: `home === undefined || home === ''` (the same check, two conditions, more
  mutants); `isAbsolute(home)` (also refuses a relative home, a case D-1 leaves out);
  refusing `''` in `sessionSettings` (the entry gets the argument from the command, not
  from the builder, and the check would move away from the write it guards).
- `recordEvent` and `readEvents` join a fixed name inside the home, as `registry.ts` does
  (R-038). `readEvents` keeps `home: string`: its callers (tests now, SES-3 later) hold
  one.
- Smallest shape: one export the entry calls (D-4 "one function"), no third export. The
  rejected shapes: a `homeFrom(argv)` query beside `recordEvent` (two calls in the entry
  and one more export); `process.argv[2] ?? ''` in the entry (a branch where coverage
  cannot see it).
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
import { recordEvent } from './src/recorder.ts';

const HOME_ARGUMENT = 2;
const STDIN = 0;

recordEvent(process.argv[HOME_ARGUMENT], readFileSync(STDIN, 'utf8'));
```

One statement, no branch: it reads its two inputs and calls one function of `src` (D-4).
`process.argv` is `[<node>, <entry>, <home>]`, so the home is index 2. All logic is in
`src/recorder.ts`, where coverage and Stryker see it. The root place is covered by `tsconfig.json` `*.ts` and Biome `**` (both pinned
below) and is outside `src/**/*.ts`, so coverage and Stryker do not count a file they
cannot reach (it runs in a spawned child). An uncaught throw exits 1 with the stack on
stderr: a non-blocking error for Claude Code, never exit 2. It prints nothing on stdout.

### `src/session-settings.ts`

```ts
import { join } from 'node:path';

const STATE_DIR_VARIABLE = 'CRAFTORY_STATE_DIR';
const RECORDER_ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
const RECORDER_TIMEOUT_SECONDS = 10;
const RECORDED_EVENTS: readonly string[] = [
  'InstructionsLoaded', 'SessionStart', 'UserPromptSubmit', 'PreToolUse',
  'PermissionRequest', 'Notification', 'PostToolUse', 'PostToolBatch',
  'Stop', 'SubagentStop', 'SessionEnd',
];
const QUOTE = "'";
const ESCAPED_QUOTE = `${QUOTE}\\${QUOTE}${QUOTE}`;
const WORD_SEPARATOR = ' ';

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

const shellWord = (word: string): string =>
  `${QUOTE}${word.replaceAll(QUOTE, ESCAPED_QUOTE)}${QUOTE}`;

const recorderGroup = (home: string): HookGroup => ({
  hooks: [
    {
      type: 'command',
      command: [process.execPath, RECORDER_ENTRY, home]
        .map(shellWord)
        .join(WORD_SEPARATOR),
      timeout: RECORDER_TIMEOUT_SECONDS,
    },
  ],
});

export const sessionSettings = (
  home: string,
  stateDir: string,
): SessionSettings => {
  const recorder = recorderGroup(home);
  return {
    env: { [STATE_DIR_VARIABLE]: stateDir },
    hooks: Object.fromEntries(
      RECORDED_EVENTS.map((event) => [event, [recorder]]),
    ),
  };
};
```

Notes:

- A query: it answers a value and touches nothing. F-005 serialises it for `--settings`
  (R-040).
- The command holds the home, so it is built per call by `recorderGroup(home)`, not held
  in a module constant. One group object is shared by the 11 events of one call: the value
  is read-only and serialised, never mutated.
- The home goes as the third word of the shell-form command (R-032, D-3), not through
  `env`: no code reads a home path from the environment. The exec form (`args`) is refused
  (R-032): not pinned on 2.1.353.
- Each of the three words is quoted by the private `shellWord` (R-041, D-1's second
  counter-case): the word goes inside single quotes, where POSIX `sh` interprets nothing,
  and each single quote inside it becomes `'\''` (close, an escaped quote, reopen). The
  command is the three quoted words joined by one space. `ESCAPED_QUOTE` is the four
  characters `'\''`. `replaceAll` is in the `es2024` target. Refused (R-041): leaving the
  words unquoted until a home with a space is used; refusing a home that holds whitespace
  or a shell metacharacter. The quoting is POSIX `sh` only; see "Out of scope".
- The shape is PB2's, pinned on 2.1.353: shell form, `type` + `command` + `timeout: 10`,
  no `matcher` (match all). The 11 events are the ones PB2 saw fire; each has a fixture
  payload. `WorktreeCreate` and `WorktreeRemove` are never registered: a hook there
  replaces the worktree a background session makes.
- `process.execPath` is the Node that runs craftory, so it has type stripping. A bare
  `node` would resolve on the `PATH` of Claude Code's environment, which may hold another
  Node.
- `CRAFTORY_STATE_DIR` carries the run's state directory (HND-8, R-035). It is the whole
  inline `env`, and D-3's counter-case: the engine and the session's commands can read it
  nowhere else. Nothing reads it in this item. F-006 adds `CRAFT_DRIVER_STATE` beside it
  for craft (HND-2); the plain adapter (HND-3) reads `CRAFTORY_STATE_DIR`. The names do not
  collide.
- `CRAFT_DRIVER_STATE` does not start with `CRAFTORY_`: F-006 widens the name rule of the
  additions-only test (R-036) when it adds it.
- The guard (F-023) is a later entry in `hooks`: the type allows it, nothing else changes.

### Additions only (SAF-7)

```
scope (highest first)      what craftory's inline block can do to it
managed                    nothing: higher than --settings
--settings (craftory)      env: CRAFTORY_STATE_DIR   hooks: recorder <home> × 11
project local / project /  hooks: merged, never replaced (settings.md)
user                       env: per variable, the higher one wins (settings-reference#env);
                                craftory names only CRAFTORY_* variables: it shadows one of the
                                owner's or the repository's only if they already use that prefix
                           every other key: omitted by craftory → keeps its file value (cli-reference)
```

The test proves what the value controls: no top-level key but `env` and `hooks` (so no
scalar is overridden), only `CRAFTORY_`-prefixed variables (so no variable of the owner or
repository is shadowed unless it already uses craftory's names), and every handler is the
recorder (so no handler of another scope is restated) (R-036). That the session then
merges these as the docs say is a stated limit: documented, not pinned live (R-037). A
live check belongs to SES-7's preflight. The home no longer goes through `env` (R-032), so
the recorder works whatever the `env` merge does; the residual reliance on that merge is
the state directory alone (R-035), which nothing reads in this item.

### Edge behaviour: in or out

| Case | In F-004? | Behaviour | Why |
|---|---|---|---|
| first event, `events` absent | in | created by `appendFileSync` | R1 |
| home directory missing | in, as no swallow | `ENOENT`, exit 1, Claude Code goes on | the session host opens the home first |
| no home argument | in | throws `Error: the craftory home argument is missing`, exit 1, stdout empty, nothing written (pinned) | R3, R4 |
| home given as `''` | in, by the same check | the quoted `''` reaches the entry as an empty argument; `!home` throws the same error, exit 1, nothing written in the cwd (pinned) | R3; quoting keeps the empty word (R-041) |
| stdin not JSON | in, as no swallow | `JSON.parse` throws, exit 1, nothing written (pinned) | R6 |
| stdin JSON but not an object | out | recorded as given | Claude Code always sends an object; not observed |
| relative home | out | `events` lands under the hook's cwd, the repository | `sessionSettings` is given the home `openHome` opened; not observed (D-1) |
| a space, a single quote or a shell metacharacter in the home path | in | the home is one quoted word: the entry gets it whole, `events` lands in that home and nowhere else, exit 0 (pinned for a space with and without the shorter path present, a single quote, and `;`, `$` and a backquote) | R-041 |
| several hooks or sessions appending at once | in | whole lines, any order (pinned on macOS, up to 1 MiB lines); the write is an append that needs no read of the file (tested on a write-only `events`) | parallel hooks, several projects |
| hook after `EnterWorktree` (cwd moves) | in | unchanged: the home is absolute | PB2 fact 6 |
| `SessionEnd` 1.5 s budget | in | one call ≈ 50 ms through `sh -c` (pinned) | hooks.md |
| a space or a shell metacharacter in the Node path or the install path | in | both are quoted words like the home; exit 0, `events` in the home (pinned for a space in both at once) | R-041 |
| a non-POSIX hook shell (PowerShell, Windows) | out | not quoted for it | hooks.md runs `sh -c` on macOS and Linux; not observed (D-1) |
| craftory installed under `node_modules` | out | type stripping refuses the entry (F-003 pinned) | F-007 picks the install |
| events file growth, rotation, a reader per session | out | grew forever, until `events-file-size-cap.md` cut it past 4 MB; readers filter on `session_id` | SES-3's need, not observed then |
| the 18 registered-never-fired events, and the 4 unpinned ones | out | not registered | no fixture, not observed (R-034) |
| `async: true`, a `matcher`, exec form `args` | out | not set | PB2 pinned the sync shell form; `args` refused by R-032 |
| file mode of `events` | out | umask default inside the `0700` home | R-023 |

### Pinned behaviour

Pinned on 2026-12-21 (UTC), macOS, Node v22.22.3, in a throwaway copy of the repo (a
`mktemp -d` and a scratch dir, never the worktree, no `claude`, no network).

Spike: the sketches above plus tests in the shape of the test strategy. The first draft's
spike pinned the rows marked "first draft"; the rows marked "revised" were re-run on
2026-12-21 (UTC) on the sketches as revised against R-032 (home as an argument, `env`
holding the state directory alone). The rows marked "R-041" were re-run on 2026-12-21
(UTC) on the sketches as revised against R-041 (quoted words, the `!home` check, the
tests of the test strategy), in a fresh `mktemp -d` copy.

| Probe | Result | Run |
|---|---|---|
| `npx tsc --noEmit` with a type error added to root `record-event.ts` | reports `record-event.ts(8,7): error TS2322` (the root file is type-checked) | first draft |
| `npx biome check record-event.ts` with an unused variable | reports `lint/correctness/noUnusedVariables` (the root file is linted) | first draft |
| `npm test` equivalent (tsc, biome, vitest with coverage) | green, 102 tests, 100 % statements, lines, branches and functions over 8 files; `record-event.ts` absent from the report | R-041 |
| `import.meta.dirname` in `src/session-settings.ts` under vitest | the spawned command found `record-event.ts` | R-041 |
| `npx stryker run --mutate src/recorder.ts` | 100 % (19 killed, 0 survived), the `!home` check included (the empty-home row kills the `home === undefined` shape) | R-041 |
| `npx stryker run --mutate src/session-settings.ts` | 100 % (32 killed, 0 survived), event names, timeout, `QUOTE`, `ESCAPED_QUOTE`, `WORD_SEPARATOR` and the home word included | R-041 |
| fixture read with `join(import.meta.dirname, '..', 'docs', 'probes', 'PB2', file)` under vitest and in Stryker's sandbox | read | first draft |
| replay of all 48 payloads through `recordEvent` then `readEvents` | deep-equal, in order | first draft |

Entry process (`sh -c` on the command `sessionSettings` builds, env
`{ CRAFTORY_STATE_DIR }` only, cwd an empty throwaway dir `<cwd>`; `<tmp>` a fresh
`mkdtemp`):

| Case | Exit | stdout | stderr | Written | Run |
|---|---|---|---|---|---|
| a JSON object on stdin, a home argument | 0 | empty | empty | one line in `<home>/events` | R-041 |
| no home argument (`'<node>' '<entry>'`) | 1 | empty | stack, `Error: the craftory home argument is missing` | nothing (`<cwd>` stays empty) | R-041 |
| an empty home argument (`'<node>' '<entry>' ''`) | 1 | empty | stack, `Error: the craftory home argument is missing` | nothing (`<cwd>` stays empty) | R-041 |
| a home `<tmp>/my home` (space), `<tmp>/my` absent | 0 | empty | empty | `<tmp>/my home/events` only | R-041 |
| the same, `<tmp>/my` present | 0 | empty | empty | `<tmp>/my home/events` only; `<tmp>/my` stays empty | R-041 |
| a home `<tmp>/it's home` (single quote; word `'<tmp>/it'\''s home'`) | 0 | empty | empty | `<tmp>/it's home/events` only | R-041 |
| a home `` <tmp>/a;$HOME`x` `` (`;`, `$`, a backquote) | 0 | empty | empty | `` <tmp>/a;$HOME`x`/events `` only; nothing run, nothing expanded | R-041 |
| the Node binary copied to `<tmp>/inst dir/node bin/node`, the repo copied to `<tmp>/inst dir/repo copy`, run from there | 0 | empty | empty | one line in `<home>/events`; the command's first two words hold the spaces | R-041 |
| stdin `not json`, a home argument | 1 | empty | stack, `SyntaxError: … is not valid JSON` | nothing | revised |
| a home argument naming a missing dir | 1 | empty | `Error: ENOENT … open '<dir>/missing/events'` | nothing | revised |
| wall time, 20 calls through `spawnSync('sh', ['-c', …])` | — | — | — | ≈ 50 ms per call | revised |

Before R-041 the unquoted command split a home with a space: with `<tmp>/my` absent the
hook failed with `ENOENT`, with it present the hook exited 0 and wrote `<tmp>/my/events`,
outside the home (pinned in the revision against R-032; this file's history holds the
rows).

`appendFileSync` with concurrent appenders (first draft; `recordEvent`'s write is
unchanged): 16 Node processes appending to one file at once, each line a JSON object:

| Line size | Lines | Lines that fail `JSON.parse` |
|---|---|---|
| 1 400 B | 1 600 | 0 |
| 64 KiB | 1 600 | 0 |
| 1 MiB | 160 | 0 |

Not pinned: Linux (CI runs the tests, not the concurrency probe or the entry matrix); a
live session; how Claude Code merges `env` across scopes (documented only); a non-POSIX
hook shell.

### Suggested parts

| Part | Files | Context block |
|---|---|---|
| 1 | `src/recorder.ts`, `test/recorder.test.ts` | new exports `type HookPayload`, `type RecordedEvent`, `recordEvent(home: string \| undefined, payload: string): void` (throws `the craftory home argument is missing` on `undefined` or `''`: `if (!home)`, first line), `readEvents(home: string): readonly RecordedEvent[]`; the message constant stays unexported; copy the shape of `src/journal.ts` (`appendEvent`, `readJournal`, `LINE_END`) and of `test/journal.test.ts` (fake timers, `EARLIER_BYTES`, ENOENT tests); fixtures `docs/probes/PB2/events-manual.jsonl` and `events-auto.jsonl` read with `join(import.meta.dirname, '..', 'docs', 'probes', 'PB2', file)` |
| 2 | `record-event.ts` (root), `src/session-settings.ts`, `test/session-settings.test.ts` | new exports `type SessionSettings`, `sessionSettings(home: string, stateDir: string): SessionSettings` (`STATE_DIR_VARIABLE` stays internal: nothing imports it in this item), built through a private `recorderGroup(home)` that maps `[process.execPath, RECORDER_ENTRY, home]` through a private `shellWord(word)` and joins with `WORD_SEPARATOR` (constants `QUOTE`, `ESCAPED_QUOTE`, `WORD_SEPARATOR`, unexported); `record-event.ts` is the one-statement entry above (`HOME_ARGUMENT = 2`, `STDIN = 0`, `recordEvent(process.argv[HOME_ARGUMENT], readFileSync(STDIN, 'utf8'))`); spawn with `spawnSync('sh', ['-c', command], { input, env: { ...settings.env }, encoding: 'utf8' })` from `node:child_process`; the no-home and empty-home commands are `` `'${process.execPath}' '${ENTRY}'` `` and the same plus `` ` ''` ``, run with `cwd: root`; assert with `readEvents` (part 1) and `readdirSync` |

Each part's gate: `npm test`, then `npx stryker run --mutate src/recorder.ts` (part 1) or
`npx stryker run --mutate src/session-settings.ts` (part 2). If the dry run dies with
"Worker exited unexpectedly", read the owner's Stryker rule (`stryker.md` in the user-level
rules) first. Biome flags `settings.hooks['SessionStart']` (`useLiteralKeys`): write
`settings.hooks.SessionStart`; under `noUncheckedIndexedAccess` the spike read the command
as `settings.hooks.SessionStart?.[0]?.hooks[0]?.command ?? ''`.

## Decision candidates

None open. All thirteen are settled by R-029..R-041; twelve follow the recommendation, one
(candidate 4) went against it. The earlier alternatives and their reasons are in this
file's history.

| # | Choice | Taken | Refused | Ruling |
|---|---|---|---|---|
| 1 | Where recorded events go | one JSON lines file `<home>/events` for every session of every project, created by the first recorder call | one file per session under `<home>/events/`; the journal, as `kind: 'hook'` | R-029 |
| 2 | Shape of a recorded line; who stamps the time | `{ at, payload }`: `at` from `new Date().toISOString()` in `recordEvent`, `payload` the parsed stdin; no `kind` | PB2's `{ ts, ms, payload }`; the payload alone | R-030 |
| 3 | The recorder process | a Node `.ts` entry run by `process.execPath`, logic in `src/recorder.ts` | bash + jq; a bare `node` on the `PATH` | R-031 |
| 4 | How the hook learns the home | an argument of the shell-form command: `<node> <entry> <home>`; no code reads a home path from the environment | `CRAFTORY_HOME` in the inline `env` (the recommendation); the exec form with `args` | R-032, against the recommendation |
| 5 | Where the entry file lives | `record-event.ts` at the repo root | `bin/record-event.ts`; `src/record-event.ts` with exclusions | R-033 |
| 6 | Which events the settings register | the 11 PB2 saw fire | PB2's 29; every documented event but the two worktree ones | R-034 |
| 7 | How the state directory enters the settings | `CRAFTORY_STATE_DIR` in `env` | an env map from the caller; `CRAFT_DRIVER_STATE` now | R-035 |
| 8 | How "additions only" is proven | a test on the value (keys `env` and `hooks` only, `CRAFTORY_` names, every handler the recorder); the merge cited from the docs | a test against a model of the merge; leaving it to a later live check | R-036 |
| 9 | The `env` merge across scopes | the documented per-variable merge, stated as not pinned live; the home left `env` by R-032, so only the state directory relies on it | a paid live probe first | R-037 |
| 10 | What `recordEvent` and `readEvents` take | the home, joining `events` inside | the events file path plus an `eventsFile(home)` query | R-038 |
| 11 | A reader in `src/` | `readEvents(home)`, lines typed with no runtime check | no reader | R-039 |
| 12 | What `sessionSettings` answers | the object; F-005 serialises it | the JSON string | R-040 |
| 13 | Quoting the words of the hook command | the Node path, the entry path and the home each in POSIX single quotes, a quote inside closed, escaped and reopened | leaving the words unquoted until a home with a space is used; refusing a home that holds whitespace or a shell metacharacter | R-041 |

Shapes inside those rulings. R-032 with D-4: the missing-home check sits in `recordEvent`,
which takes `home: string | undefined`, so the entry stays one branch-free statement (see
`src/recorder.ts`, notes). R-041 with R3: quoting keeps an empty home as an empty
argument, so the check is `!home` and refuses `''` with `undefined`; a relative non-empty
home stays out (D-1).

Settled before this design, never candidates: flat `src/` (R-002); plain strings (R-003);
sync `node:fs` (R-009); writer-stamped time (R-012, applied by analogy); no file mode
(R-023); no `bin` (R-024); `journal.ts` unchanged (R-015, R-020).

## Test strategy

No collaborators to double. Real `mkdtemp` dirs; no test reads `homedir()`: the home is
a `mkdtemp` path passed as the command's argument, and spawned children get the settings'
`env` (the state directory only) as their whole environment. Constants in the tests are
independent literals (the event names, `'CRAFTORY_STATE_DIR'`, `10`, the message
`'the craftory home argument is missing'`), never imported from `src/`, so Stryker's
literal mutants die.

### `test/recorder.test.ts` — `describe('recorder')`

`beforeEach`: `home = mkdtempSync(…)`, fake `Date`, `vi.setSystemTime(INSTANT)`.

- `describe('recordEvent')`
  - "Given events with earlier bytes, When a payload is recorded, Then only its stamped
    line is added" (exact bytes: `EARLIER_BYTES + STOP_LINE`, as `test/journal.test.ts`).
  - "Given events its owner can only write to, When a payload is recorded, Then its line
    is appended without reading the file": `events` is set to mode `0o200` before the
    call and back to `0o600` to assert the bytes. It tells an append from a rewrite of
    the whole file, which would lose lines under parallel hooks: a read-modify-write
    recorder fails it with `EACCES` (5 of 5 runs), where every other test stayed green.
    A spawned test of 8 writers at once was tried and dropped: it caught that recorder
    in 13 of 20 runs only.
  - "Given a payload spread over several lines, When it is recorded, Then it is one line"
    (`'{\n  "session_id": "s-1",\n  "hook_event_name": "Stop"\n}'` gives `STOP_LINE`).
  - `it.each` table `ABSENT_HOMES`: `{ name: 'no home', home: undefined }`,
    `{ name: 'an empty home', home: '' }`: "Given $name, When stdin that is not JSON is
    recorded, Then it throws an error naming the home argument": `sut(home, 'not json')`
    throws `new Error('the craftory home argument is missing')`. This is R3. The stdin is
    not JSON on purpose: a regressed check then throws `SyntaxError` (the test fails)
    instead of writing `events` in the test runner's cwd, and the order "check before
    parse" is proved. `process.chdir` is not an option: Stryker runs vitest in worker
    threads.
  - "Given a missing home, When a payload is recorded, Then it throws ENOENT".
  - "Given a payload that is not JSON, When it is recorded, Then it throws and nothing is
    written" (`lstatSync(events, { throwIfNoEntry: false })` is `undefined`).
- `describe('readEvents')`
  - `it.each` table `PB2_FIXTURES`:
    `{ name: 'the manual session', file: 'events-manual.jsonl', count: 25 }`,
    `{ name: 'the auto session', file: 'events-auto.jsonl', count: 23 }`: "Given every
    payload of $name recorded in order, When the events are read, Then they hold each
    payload in order, stamped". Arrange: read the fixture, keep each line's `payload`,
    `recordEvent(home, JSON.stringify(payload))` for each. Assert: `toHaveLength(count)`,
    so an empty fixture read cannot pass, then `toEqual(payloads.map((payload) => ({ at:
    INSTANT, payload })))`. Deep equality covers every key, nested `tool_response`
    included. This is R2, the first half of the evidence.
  - "Given no recorded event, When the events are read, Then it throws ENOENT".

### `test/session-settings.test.ts` — `describe('sessionSettings')` and `describe('the recorder command')`

- `describe('sessionSettings')`
  - "Given a home and a state directory, When the settings are built, Then they register
    the recorder with the home on each recorded event": `toEqual({ env: {
    CRAFTORY_STATE_DIR: '/h/run-a1' }, hooks: Object.fromEntries(EVENTS.map((event) =>
    [event, [{ hooks: [{ type: 'command', command: `'${process.execPath}' '${ENTRY}' '/h'`,
    timeout: 10 }] }]])) })`, with `EVENTS` the test's own list of the 11 names and `ENTRY`
    the test's own `join(import.meta.dirname, '..', 'record-event.ts')`. Kills the
    event-name, timeout, variable-name, quote and separator mutants.
  - `it.each` table `HOME_WORDS`:
    ``{ name: 'a home with shell metacharacters', home: '/a;$b`c`', word: "'/a;$b`c`'" }``,
    `{ name: 'a home with a single quote', home: "/it's h", word: "'/it'\\''s h'" }`
    (a plain home is already pinned by the test above):
    "Given $name, When the settings are built, Then the command holds each word in single
    quotes": `sut.hooks.Stop?.[0]?.hooks[0]?.command` is
    `` `'${process.execPath}' '${ENTRY}' ${word}` ``. Kills the `ESCAPED_QUOTE` mutants.
  - "Given a home and a state directory, When the settings are built, Then they hold
    craftory's additions only": three assertions on the value: `Object.keys(sut)` equals
    `['env', 'hooks']`; every `Object.keys(sut.env)` starts with `CRAFTORY_`; every handler
    under every event has the same recorder `command`. This is R5, the second half of the
    evidence (R-036); the merge itself is the stated limit of R-037.
  - "Given the settings, When the worktree events are looked up, Then neither is
    registered": `sut.hooks` has no `WorktreeCreate` and no `WorktreeRemove` key.
- `describe('the recorder command')` (spawned; `root = mkdtempSync(…)` in `beforeEach`,
  every spawn with `cwd: root`; the command taken from
  `sessionSettings(home, join(home, 'run-a1')).hooks.SessionStart[0].hooks[0].command`)
  - `it.each` table `CONTEXT_EVENTS`: manual line 4 (`SessionStart`) and manual line 5
    (`UserPromptSubmit`), the events whose stdout enters the model's context: "Given the
    $name payload on stdin, When the recorder command runs, Then it exits 0, prints
    nothing and the payload is recorded". `spawnSync('sh', ['-c', command], { input:
    JSON.stringify(payload), env: { ...settings.env }, encoding: 'utf8' })`; assert
    `toMatchObject({ status: 0, stdout: '' })` and `readEvents(root).map(({ payload }) =>
    payload)` equals `[payload]` (the home is `root`). Proves R4, the `command` string,
    `process.execPath`, `import.meta.dirname` and the entry together.
  - `it.each` table `ODD_HOMES`: `{ name: 'a space', dir: 'my home' }`,
    `{ name: 'a single quote', dir: "my'home" }`: "Given a home holding $name, When the
    recorder command runs, Then the payload lands in that home and nowhere else". Arrange:
    `home = join(root, dir)` and a decoy `join(root, 'my')`, both made with `mkdirSync`;
    the payload is manual line 4. Assert: `toMatchObject({ status: 0, stdout: '' })`,
    `readEvents(home)` payloads equal `[payload]`, `readdirSync(root)` sorted equals
    `['my', dir]` sorted, and `readdirSync(join(root, 'my'))` is `[]`. The decoy is the
    shorter path an unquoted space would write to (pinned before R-041).
  - `it.each` table `ABSENT_HOME_WORDS`: `{ name: 'no home argument', suffix: '' }`,
    `{ name: 'an empty home argument', suffix: " ''" }`: "Given a command with $name, When
    it runs, Then it exits 1, names the missing argument and writes nothing": the command
    is `` `'${process.execPath}' '${ENTRY}'${suffix}` ``, spawned with
    `env: { CRAFTORY_STATE_DIR: join(root, 'run-a1') }`; assert
    `toMatchObject({ status: 1, stdout: '' })` (`1`, not `2`), `stderr` contains
    `Error: the craftory home argument is missing`, and `readdirSync(root)` is `[]`. The
    `cwd` makes "nothing written" checkable: a relative write, `events` from an empty home
    included, would land there.

What coverage and Stryker see: the child runs `record-event.ts` and its own copy of
`src/recorder.ts`. Coverage counts neither for the child; `record-event.ts` is outside
`src/**/*.ts`, so it is not in the report at all. Stryker's active mutant lives in the
worker, not the child, so the spawn tests kill no `recorder.ts` mutant; the in-process
tests above do (pinned 100 %, the missing-home check included). For
`session-settings.ts` the spawn tests do kill mutants: a wrong entry path, Node path or
home word fails the spawn. Each spawn costs ≈ 50 ms (pinned); six spawns (two context
events, two odd homes, two absent homes) keep the file well under a second (the whole
suite ran in 572 ms, pinned).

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
- The 18 never-fired and 4 unpinned events: no payload observed (R-034).
- Rotation or size limits on `events`: not observed then. `events-file-size-cap.md` cuts the file since.
- A non-POSIX hook shell (PowerShell, Windows): the quoting is POSIX `sh` only; not
  observed (D-1).
- A relative home: not observed (D-1).
- Widening the additions-only name rule for `CRAFT_DRIVER_STATE`: F-006.
