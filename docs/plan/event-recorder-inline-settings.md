# Plan — event-recorder-inline-settings

> Source: design doc `docs/design/event-recorder-inline-settings.md` · Rulings `R-029, R-030, R-031, R-032, R-033, R-034, R-035, R-036, R-037, R-038, R-039, R-040, R-041`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.
> After review, the landed files differ from the blocks below in four places:
> `RECORDED_EVENTS` and the test's `EVENTS` are typed `readonly string[]`;
> test/recorder.test.ts gained a write-only-file test and names its fixture rows; the
> plain-home row of test/session-settings.test.ts became a home with shell metacharacters.
> The design's test strategy holds the current list.

## Sizing rules

- Every part costs a full agent lifecycle (spin-up, zero-context rebuild, gate) — it
  must earn it. No standalone test-only parts for FEATURE code: coverage/interop/property
  tests fold into the implementation part whose code they exercise. EXCEPTION:
  test-infra-only and docs-only parts (tooling config, test helpers, fixtures,
  harness/ADV/property suites, docs/prose) with no `src/` delta ARE standalone — they
  have no implementation part to fold into.
- A part that would be a pure test pass over already-landed code merges into its
  neighbour.
- A part should land in ~100 tool calls. More than ~5 RED→GREEN cycles, or more than 6
  files in its `### Context` block, is two parts. What counts is a backticked path:
  backtick the files the part CREATES or EDITS, and write read-only reference paths in
  plain text.

Two parts, as the design suggests. Each has three RED→GREEN cycles and lands as one
commit. Part 2 imports part 1's `readEvents` in its test and `recordEvent` in its entry,
so the parts are sequential in one working tree.

```
Part 1  src/recorder.ts          HookPayload, RecordedEvent,      <- nothing
                                 recordEvent, readEvents
Part 2  src/session-settings.ts  SessionSettings, sessionSettings <- nothing
        record-event.ts (root)   one statement                    <- src/recorder.ts
```

End state, one example. `sessionSettings('/h', '/h/run-a1')` answers
`{ env: { CRAFTORY_STATE_DIR: '/h/run-a1' }, hooks: { SessionStart: [{ hooks: [{ type:
'command', command: "'<node-bin>' '<worktree>/record-event.ts' '/h'", timeout: 10 }] }],
… 11 events } }`. `sh -c` on that command with a hook payload on stdin exits 0, prints
nothing, and appends to `/h/events` the line
`{"at":"2026-12-21T09:30:00.000Z","payload":{…the payload…}}\n`.

Every code block below was run during planning in a throwaway copy of the repo
(macOS, Node v22.22.3): `npm test` green with 102 tests at 100 % statements, branches,
functions and lines; `npx stryker run --mutate src/recorder.ts` 100 % (19 killed);
`npx stryker run --mutate src/session-settings.ts` 100 % (32 killed). Each RED's failure
reason below was observed by removing the GREEN's code in that copy.

## Shared constraints (every part)

- **Repo state.** src/ holds status.ts, state-dir.ts, journal.ts, home.ts, registry.ts and
  init.ts; test/ holds their tests plus package-manifest.test.ts. This plan adds
  src/recorder.ts, src/session-settings.ts, the root entry record-event.ts and two test
  files. Touch nothing else: no existing src or test file, no package.json (no `bin`), no
  config (tsconfig.json, vitest.config.ts, stryker.config.json, biome.json stay as they
  are). tsconfig.json already includes `*.ts` at the root and Biome already covers `**`,
  so the root entry is type-checked and linted with no config change; vitest coverage and
  Stryker take `src/**/*.ts` only, so the entry is counted by neither (it only runs in a
  spawned child).
- **Doctrine.** docs/DOCTRINE.md. D-1: the smallest code that makes the evidence pass; its
  counter-case R-041 is why the hook command's words are quoted now. D-2: a command
  returns nothing (`recordEvent` is `void`), a query answers (`readEvents`,
  `sessionSettings`). D-3: the home reaches the hook as a command argument; the settings
  `env` holds only `CRAFTORY_STATE_DIR`. D-4: the entry reads its inputs and calls one
  function of src, with no branch. Write each module exactly as its Context block gives
  it; add no option, guard, catch, file mode, `isAbsolute` check, default home or helper
  beyond it.
- **Runtime.** Node type stripping, no build step. tsconfig.json sets erasableSyntaxOnly,
  verbatimModuleSyntax, exactOptionalPropertyTypes, noUncheckedIndexedAccess,
  allowImportingTsExtensions, target es2024 (`replaceAll` is available). So: no enum, no
  namespace, no parameter properties; relative imports end in `.ts`; a type-only import
  uses an inline `type` (`import { type SessionSettings, sessionSettings } from
  '../src/session-settings.ts';`). Under noUncheckedIndexedAccess an index read is
  `T | undefined`: `process.argv[2]` is `string | undefined` (hence `recordEvent`'s
  parameter type), and a test reads the command as
  `settings.hooks.SessionStart?.[0]?.hooks[0]?.command ?? ''`.
- **Biome traps.** `useLiteralKeys` flags `settings.hooks['SessionStart']`: write
  `settings.hooks.SessionStart`. Biome wraps the `appendFileSync` call over four lines and
  the long `it.each` row of the quote table over five; the code below is already in that
  form. Run `npx biome check --write <the part's files>` before the gate anyway.
- **Paths from the module.** `import.meta.dirname` gives the directory of the current
  file, under plain Node, under vitest and in Stryker's sandbox. src/session-settings.ts
  finds the entry with `join(import.meta.dirname, '..', 'record-event.ts')`; tests find
  the entry and the fixtures the same way from test/.
- **Layout (R-002).** Flat: one file per concept directly under src/. No port, no folder,
  no barrel/index file.
- **Public surface decision.** Public module exports, decided here, no later revisit:
  part 1 `HookPayload`, `RecordedEvent`, `recordEvent`, `readEvents`; part 2
  `SessionSettings`, `sessionSettings`. Internal (not exported):
  `MISSING_HOME`, `EVENTS_FILE`, `LINE_END` (part 1); `STATE_DIR_VARIABLE`, `RECORDER_ENTRY`,
  `RECORDER_TIMEOUT_SECONDS`, `RECORDED_EVENTS`, `QUOTE`, `ESCAPED_QUOTE`,
  `WORD_SEPARATOR`, `CommandHook`, `HookGroup`, `shellWord`, `recorderGroup` (part 2);
  `HOME_ARGUMENT`, `STDIN` (the entry). The package is private: no bin, no barrel, no
  facade, no generated API report, no README API section, no registry of commands. The
  only downstream surface gate is `npm test` (tsc, Biome, vitest coverage at 80 % lines
  over src/) plus the CI Stryker job (`npm run mutation`, break 80). Nothing else to
  pre-pay.
- **Test style.** Copy test/journal.test.ts: `mkdtempSync(join(tmpdir(), 'craftory-test-'))`
  in `beforeEach`, `rmSync(dir, { recursive: true, force: true })` in `afterEach`,
  `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.useRealTimers()`, `it.each` tables
  with `$name` (or `$file`) in the title, Given/When/Then titles, `// Arrange`, `// Act`,
  `// Assert` (or one `// Act / Assert` for a throw), a `sut` variable, ENOENT asserted
  with `toThrow(expect.objectContaining({ code: 'ENOENT' }))`. Expected values are named
  constants at the top of the file, written as independent literals: never import a
  constant from src/ into a test, so Stryker's literal mutants die. No test double, no
  mock of node:fs: real mkdtemp dirs, a real `sh -c` spawn.
- **Never the real home.** Every home is a mkdtemp path. No test calls `homedir()`. A
  spawned child gets the settings' `env` as its whole environment (no `PATH`, no `HOME`):
  the command starts with the absolute Node path, so `sh` needs no `PATH`.
- **Workers.** Stryker runs vitest in worker threads: never call `process.umask()` or
  `process.chdir()` in a test. That is why the absent-home tests feed stdin that is not
  JSON instead of changing directory (see part 1, RED 2).
- **Mutation.** A spawned child is not mutated: Stryker's active mutant lives in the
  worker, the child loads its own clean copy of src/recorder.ts. So every mutant of
  src/recorder.ts is killed by an in-process test of part 1. For src/session-settings.ts
  the spawn tests also kill mutants (a wrong entry path, Node path or home word fails the
  spawn). A survivor means a missing row or a loose assertion: fix the test, not the
  code. If `npx stryker run` dies with "Worker exited unexpectedly": repeat the same
  unchanged run 2–3 times before concluding anything, keep the sandbox the failed run
  leaves, and read the owner's user-level stryker.md rule (under the user's Claude rules
  folder) before theorising.
- **Fixtures.** docs/probes/PB2/events-manual.jsonl (25 lines) and
  docs/probes/PB2/events-auto.jsonl (23 lines), each ending in one newline. Each line is
  `{ts, ms, payload}`; `payload` is a hook's stdin JSON. Line 4 of both files is a
  `SessionStart` payload, line 5 a `UserPromptSubmit` payload. They hold the owner's
  absolute paths: tests read them at run time; never copy a value from them into a test,
  the plan, a comment or a commit.
- **Hygiene.** No suppression comment of any flavour, no try/catch anywhere (errors
  propagate), no provenance ref (ruling, doctrine, design, PRD, backlog or probe id) in a
  name, comment or test title; a fixture appears only as its file path. Functions under
  20 lines, nesting 0 or 1, early return, named constants, no boolean parameter, no
  comment that says what. The only `any` boundary is the `JSON.parse` annotation the
  modules below already carry.
- **Commits.** One conventional commit per part, one line, no body, no AI trace (no
  trailer, no session link, no agent name). Commit only the part's files, with
  `git commit -m "<message>"`. Never change the branch, the index beyond your files, the
  working tree of other files, or the stash.

## Decision candidates

None open. R-029..R-041 settle the design's thirteen candidates; the design names every
export, constant and test. Planning surfaced no new load-bearing choice. Readings made
explicit so no part re-opens them:

- `STATE_DIR_VARIABLE` is internal, not exported: nothing imports it in this item (D-1).
  The item that needs the name from another file exports it. The test writes
  `'CRAFTORY_STATE_DIR'` as its own literal (mutation rule above).
- Additions to the design's test list, test-only, no source change: the fixture table
  carries a `count` (25, 23) asserted with `toHaveLength`, so a fixture read that
  silently yields no line cannot pass the deep-equality check vacuously; the spawn tests
  share a local `runCommand` helper and named line constants instead of magic `4` and `5`.
- The TDD order lands the code in three steps per part (part 1: append, then the
  missing-home check, then the reader; part 2: the settings with unescaped quoting, then
  the quote escape, then the entry). The end state is byte-identical to the design.

## Part 1 — record hook payloads as stamped JSON lines in the home

### Context

Files this part CREATES:

- `src/recorder.ts` — exports `type HookPayload`, `type RecordedEvent`,
  `recordEvent(home: string | undefined, payload: string): void`,
  `readEvents(home: string): readonly RecordedEvent[]`. Imports appendFileSync,
  readFileSync from node:fs; join from node:path.
- `test/recorder.test.ts` — one top-level `describe('recorder')` with nested
  `describe('recordEvent')` and `describe('readEvents')`.

Read-only references (plain text, do not edit): src/journal.ts (`appendEvent`,
`readJournal`, `LINE_END`: the same append and read idiom); src/registry.ts (a fixed file
name joined inside the home); test/journal.test.ts (fake timers, `EARLIER_BYTES`, ENOENT
tests); docs/RULINGS.md R-012, R-016, R-017, R-023, R-029, R-030, R-032, R-038, R-039;
the two fixtures under docs/probes/PB2/.

Final module, the whole file (after Biome):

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
      appendFileSync(
        join(home, EVENTS_FILE),
        `${JSON.stringify(event)}${LINE_END}`,
      );
    };

    export const readEvents = (home: string): readonly RecordedEvent[] =>
      readFileSync(join(home, EVENTS_FILE), 'utf8')
        .split(LINE_END)
        .filter((line) => line !== '')
        .map((line): RecordedEvent => JSON.parse(line));

Why each detail, so nobody "improves" it:

- `home: string | undefined`: the entry (part 2) hands `process.argv[2]` as is, and the
  entry holds no branch. So the check lives here, first line, where coverage and Stryker
  see it. It throws before the payload is parsed and before any write.
- `!home` refuses `undefined` (no argument) and `''` (an empty quoted argument) in one
  condition. Unchecked, `join('', 'events')` is `events`: a silent write in the hook's
  cwd. Not `home === undefined || home === ''` (more mutants, same check), not
  `isAbsolute(home)` (a relative home is out of scope). No default home, no environment
  read: the message names the argument, not a variable.
- The payload is parsed then re-serialised: one line per event whatever whitespace stdin
  carries, and `payload` reads back deep-equal.
- `at` is stamped by the writer (as the journal does); tests pin it with fake timers. No
  `kind`: `payload.hook_event_name` names the event.
- `appendFileSync` creates `events` on first call; no explicit file mode (the 0700 home
  protects it). A missing home throws ENOENT; stdin that is not JSON throws SyntaxError
  before any write. Nothing catches either.
- `readEvents` mirrors `readJournal`; its `JSON.parse` annotation is the accepted
  boundary (craftory alone writes `events`).

Final test file, the whole file (after Biome):

    import {
      lstatSync,
      mkdtempSync,
      readFileSync,
      rmSync,
      writeFileSync,
    } from 'node:fs';
    import { tmpdir } from 'node:os';
    import { join } from 'node:path';
    import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
    import { readEvents, recordEvent } from '../src/recorder.ts';

    const INSTANT = '2026-12-21T09:30:00.000Z';
    const EARLIER_BYTES = 'earlier bytes\n';
    const STOP_PAYLOAD = '{"session_id":"s-1","hook_event_name":"Stop"}';
    const SPREAD_STOP_PAYLOAD =
      '{\n  "session_id": "s-1",\n  "hook_event_name": "Stop"\n}';
    const STOP_LINE =
      '{"at":"2026-12-21T09:30:00.000Z","payload":{"session_id":"s-1","hook_event_name":"Stop"}}\n';
    const NOT_JSON = 'not json';
    const MISSING_HOME = 'the craftory home argument is missing';
    const FIXTURES_DIR = join(import.meta.dirname, '..', 'docs', 'probes', 'PB2');

    const fixturePayloads = (file: string): readonly unknown[] =>
      readFileSync(join(FIXTURES_DIR, file), 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line).payload);

    describe('recorder', () => {
      let home: string;
      let events: string;

      beforeEach(() => {
        home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
        events = join(home, 'events');
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(INSTANT);
      });

      afterEach(() => {
        vi.useRealTimers();
        rmSync(home, { recursive: true, force: true });
      });

      describe('recordEvent', () => {
        it('Given events with earlier bytes, When a payload is recorded, Then only its stamped line is added', () => {
          // Arrange
          const sut = recordEvent;
          writeFileSync(events, EARLIER_BYTES);

          // Act
          sut(home, STOP_PAYLOAD);

          // Assert
          expect(readFileSync(events, 'utf8')).toBe(EARLIER_BYTES + STOP_LINE);
        });

        it('Given a payload spread over several lines, When it is recorded, Then it is one line', () => {
          // Arrange
          const sut = recordEvent;

          // Act
          sut(home, SPREAD_STOP_PAYLOAD);

          // Assert
          expect(readFileSync(events, 'utf8')).toBe(STOP_LINE);
        });

        it.each([
          { name: 'no home', absentHome: undefined },
          { name: 'an empty home', absentHome: '' },
        ])(
          'Given $name, When stdin that is not JSON is recorded, Then it throws an error naming the home argument',
          ({ absentHome }) => {
            // Arrange
            const sut = recordEvent;

            // Act / Assert
            expect(() => sut(absentHome, NOT_JSON)).toThrow(
              new Error(MISSING_HOME),
            );
          },
        );

        it('Given a missing home, When a payload is recorded, Then it throws ENOENT', () => {
          // Arrange
          const sut = recordEvent;

          // Act / Assert
          expect(() => sut(join(home, 'missing'), STOP_PAYLOAD)).toThrow(
            expect.objectContaining({ code: 'ENOENT' }),
          );
        });

        it('Given a payload that is not JSON, When it is recorded, Then it throws and nothing is written', () => {
          // Arrange
          const sut = recordEvent;

          // Act / Assert
          expect(() => sut(home, NOT_JSON)).toThrow(SyntaxError);
          expect(lstatSync(events, { throwIfNoEntry: false })).toBeUndefined();
        });
      });

      describe('readEvents', () => {
        it.each([
          { file: 'events-manual.jsonl', count: 25 },
          { file: 'events-auto.jsonl', count: 23 },
        ])(
          'Given every payload of $file recorded in order, When the events are read, Then they hold each payload in order, stamped',
          ({ file, count }) => {
            // Arrange
            const sut = readEvents;
            const payloads = fixturePayloads(file);
            for (const payload of payloads)
              recordEvent(home, JSON.stringify(payload));

            // Act
            const result = sut(home);

            // Assert
            expect(result).toHaveLength(count);
            expect(result).toEqual(
              payloads.map((payload) => ({ at: INSTANT, payload })),
            );
          },
        );

        it('Given no recorded event, When the events are read, Then it throws ENOENT', () => {
          // Arrange
          const sut = readEvents;

          // Act / Assert
          expect(() => sut(home)).toThrow(
            expect.objectContaining({ code: 'ENOENT' }),
          );
        });
      });
    });

Pinned bytes this part reproduces: the recorded line
`{"at":"2026-12-21T09:30:00.000Z","payload":{"session_id":"s-1","hook_event_name":"Stop"}}`
followed by one `\n`; the error message `the craftory home argument is missing` (a plain
`Error`, not a subclass).

### TDD steps

1. **RED 1 — a stamped line is appended after earlier bytes.** Create
   test/recorder.test.ts with the imports, constants, `beforeEach`/`afterEach` and the
   test "Given events with earlier bytes, When a payload is recorded, Then only its
   stamped line is added". Import only `recordEvent` for now (`readEvents` joins the
   import in RED 3; leave `fixturePayloads`, `NOT_JSON`, `MISSING_HOME`, `FIXTURES_DIR` and
   the lstatSync import out until their tests arrive, or Biome flags them unused).
   Expected failure: src/recorder.ts does not exist — vitest cannot resolve
   '../src/recorder.ts'.
2. **GREEN 1.** Create src/recorder.ts with the two types, `EVENTS_FILE`, `LINE_END`, and
   `recordEvent(home: string, payload: string)` whose body is the `event` constant and the
   `appendFileSync` call (no check yet, `home` typed `string`).
3. **GUARD — several lines become one.** Add "Given a payload spread over several lines,
   When it is recorded, Then it is one line". Passes after GREEN 1: `JSON.parse` then
   `JSON.stringify` drops the whitespace.
4. **GUARD — missing home.** Add "Given a missing home, When a payload is recorded, Then it
   throws ENOENT". Passes after GREEN 1: `appendFileSync` throws ENOENT and nothing catches
   it.
5. **GUARD — not JSON writes nothing.** Add `NOT_JSON`, the lstatSync import and "Given a
   payload that is not JSON, When it is recorded, Then it throws and nothing is written".
   Passes after GREEN 1: `JSON.parse` runs before `appendFileSync`.
6. **RED 2 — an absent home is refused before parsing.** Add `MISSING_HOME` and the
   `it.each` table `{ name: 'no home', absentHome: undefined }`,
   `{ name: 'an empty home', absentHome: '' }` titled "Given $name, When stdin that is not
   JSON is recorded, Then it throws an error naming the home argument". The stdin is not
   JSON on purpose: without the check, `JSON.parse` throws first, so the test fails
   instead of writing `events` in the runner's cwd, and the order "check before parse" is
   proved. (tsc reports `undefined` not assignable to `string` until GREEN 2; vitest does
   not type-check, so the run shows the real reason.)
   Expected failure, both rows: "expected a thrown error to be Error: the craftory home
   argument is missing" — the code throws `SyntaxError` from `JSON.parse('not json')`.
7. **GREEN 2.** Widen the parameter to `home: string | undefined`, add `MISSING_HOME` and
   the first line `if (!home) throw new Error(MISSING_HOME);`, exactly as in Context.
8. **RED 3 — every fixture payload reads back in order.** Add `readEvents` to the import,
   `FIXTURES_DIR`, `fixturePayloads`, and the `it.each` table
   `{ file: 'events-manual.jsonl', count: 25 }`, `{ file: 'events-auto.jsonl', count: 23 }`
   titled "Given every payload of $file recorded in order, When the events are read, Then
   they hold each payload in order, stamped".
   Expected failure: `readEvents` is not exported by src/recorder.ts — the import binds
   `undefined` and calling `sut(home)` throws "sut is not a function" in both rows.
9. **GREEN 3.** Add `readEvents` exactly as in Context.
10. **GUARD — nothing recorded yet.** Add "Given no recorded event, When the events are
    read, Then it throws ENOENT". Passes after GREEN 3: `readFileSync` throws ENOENT.
11. **REFACTOR.** Nothing to extract. Check: both files match Context byte for byte after
    `npx biome check --write`; no try/catch; four exports, all listed in Shared
    constraints. Run the gate; Stryker is expected at 100 % (19 mutants, all killed; the
    empty-home row kills the `home === undefined` shape, the fixture rows kill the
    `line !== ''` and `LINE_END` mutants).

### Gate

    npx biome check --write src/recorder.ts test/recorder.test.ts
    npm test
    npx stryker run --mutate src/recorder.ts

`npm test` = tsc --noEmit + biome check + vitest run --coverage (80 % lines over
src/**/*.ts). The Stryker score must be at least 80 (break); expected 100. If the dry run
dies with "Worker exited unexpectedly", repeat the same run 2–3 times, keep the sandbox,
and read the owner's user-level stryker.md rule first. Never commit on a red gate.

### Commit

    feat: record hook payloads as stamped JSON lines in the craftory home

## Part 2 — build the inline session settings that run the recorder

### Context

Files this part CREATES:

- `src/session-settings.ts` — exports `type SessionSettings`,
  `sessionSettings(home: string, stateDir: string): SessionSettings`. Imports join from
  node:path. Pure: touches nothing, answers a value.
- `record-event.ts` (repo root, next to package.json, not in src/) — the hook entry. One
  statement, no branch. Imports readFileSync from node:fs and `recordEvent` from
  './src/recorder.ts'.
- `test/session-settings.test.ts` — two top-level blocks, `describe('sessionSettings')`
  (pure value tests) and `describe('the recorder command')` (spawned through `sh -c`).

Read-only references (plain text, do not edit): src/recorder.ts from part 1
(`recordEvent(home: string | undefined, payload: string): void` throws
`Error('the craftory home argument is missing')` on `undefined` or `''`;
`readEvents(home: string): readonly RecordedEvent[]`); docs/RULINGS.md R-031..R-037,
R-040, R-041; docs/DOCTRINE.md D-3, D-4; the fixture docs/probes/PB2/events-manual.jsonl
(lines 4 and 5).

Final module src/session-settings.ts, the whole file (after Biome):

    import { join } from 'node:path';

    const STATE_DIR_VARIABLE = 'CRAFTORY_STATE_DIR';
    const RECORDER_ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
    const RECORDER_TIMEOUT_SECONDS = 10;
    const RECORDED_EVENTS = [
      'InstructionsLoaded',
      'SessionStart',
      'UserPromptSubmit',
      'PreToolUse',
      'PermissionRequest',
      'Notification',
      'PostToolUse',
      'PostToolBatch',
      'Stop',
      'SubagentStop',
      'SessionEnd',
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

Final entry record-event.ts, the whole file:

    import { readFileSync } from 'node:fs';
    import { recordEvent } from './src/recorder.ts';

    const HOME_ARGUMENT = 2;
    const STDIN = 0;

    recordEvent(process.argv[HOME_ARGUMENT], readFileSync(STDIN, 'utf8'));

Why each detail, so nobody "improves" it:

- The home is the third word of a shell-form command, never an `env` entry and never the
  exec form with `args` (not pinned on the installed CLI). `process.argv` is
  `[<node-bin>, <entry>, <home>]`, so the home is index 2.
- Each word is POSIX single-quoted by `shellWord`: inside single quotes `sh` interprets
  nothing; a single quote inside a word becomes the four characters `'\''` (close the
  quote, an escaped quote, reopen). So `/it's h` becomes `'/it'\''s h'`. In TS source the
  test literal is `"'/it'\\''s h'"`. Unquoted, a home with a space split into two words
  and, when the shorter path existed, the hook exited 0 and wrote outside the home. Do not
  refuse homes with whitespace or metacharacters instead. The quoting targets POSIX `sh`
  only.
- `process.execPath` (the Node running craftory, with type stripping), never a bare
  `node` from the `PATH`.
- The command holds the home, so it is built per call by `recorderGroup(home)`, not a
  module constant. One read-only group object is shared by the 11 events of a call.
- The 11 events are exactly those listed; `WorktreeCreate` and `WorktreeRemove` are never
  registered (a hook there replaces the worktree a background session makes). No
  `matcher`, no `async`, `timeout: 10`.
- `env` holds exactly `CRAFTORY_STATE_DIR`; nothing reads it in this item.
- `sessionSettings` answers the object; the caller serialises it later. No JSON string.
- The entry has no branch and no logic: a missing argument, a missing home or bad stdin
  throws inside `recordEvent`; Node then exits 1 with the stack on stderr (a non-blocking
  error for Claude Code, never exit 2) and prints nothing on stdout.

Final test file test/session-settings.test.ts, the whole file (after Biome):

    import { spawnSync } from 'node:child_process';
    import {
      mkdirSync,
      mkdtempSync,
      readdirSync,
      readFileSync,
      rmSync,
    } from 'node:fs';
    import { tmpdir } from 'node:os';
    import { join } from 'node:path';
    import { afterEach, beforeEach, describe, expect, it } from 'vitest';
    import { readEvents } from '../src/recorder.ts';
    import {
      type SessionSettings,
      sessionSettings,
    } from '../src/session-settings.ts';

    const ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
    const EVENTS = [
      'InstructionsLoaded',
      'SessionStart',
      'UserPromptSubmit',
      'PreToolUse',
      'PermissionRequest',
      'Notification',
      'PostToolUse',
      'PostToolBatch',
      'Stop',
      'SubagentStop',
      'SessionEnd',
    ];
    const HOME = '/h';
    const STATE_DIR = '/h/run-a1';
    const STATE_DIR_NAME = 'run-a1';
    const DECOY_DIR = 'my';
    const SESSION_START_LINE = 4;
    const USER_PROMPT_SUBMIT_LINE = 5;
    const CRAFTORY_PREFIX = 'CRAFTORY_';
    const MISSING_HOME = 'Error: the craftory home argument is missing';
    const MANUAL_FIXTURE = join(
      import.meta.dirname,
      '..',
      'docs',
      'probes',
      'PB2',
      'events-manual.jsonl',
    );

    const manualPayload = (line: number): unknown =>
      JSON.parse(readFileSync(MANUAL_FIXTURE, 'utf8').split('\n')[line - 1] ?? '')
        .payload;

    const recorderCommand = (settings: SessionSettings): string =>
      settings.hooks.SessionStart?.[0]?.hooks[0]?.command ?? '';

    const runCommand = (
      command: string,
      input: string,
      env: Readonly<Record<string, string>>,
      cwd: string,
    ) =>
      spawnSync('sh', ['-c', command], {
        input,
        env: { ...env },
        cwd,
        encoding: 'utf8',
      });

    describe('sessionSettings', () => {
      it('Given a home and a state directory, When the settings are built, Then they register the recorder with the home on each recorded event', () => {
        // Arrange
        const sut = sessionSettings;

        // Act
        const result = sut(HOME, STATE_DIR);

        // Assert
        expect(result).toEqual({
          env: { CRAFTORY_STATE_DIR: STATE_DIR },
          hooks: Object.fromEntries(
            EVENTS.map((event) => [
              event,
              [
                {
                  hooks: [
                    {
                      type: 'command',
                      command: `'${process.execPath}' '${ENTRY}' '/h'`,
                      timeout: 10,
                    },
                  ],
                },
              ],
            ]),
          ),
        });
      });

      it.each([
        { name: 'a plain home', home: '/h', word: "'/h'" },
        {
          name: 'a home with a single quote',
          home: "/it's h",
          word: "'/it'\\''s h'",
        },
      ])(
        'Given $name, When the settings are built, Then the command holds each word in single quotes',
        ({ home, word }) => {
          // Arrange
          const sut = sessionSettings;

          // Act
          const result = sut(home, STATE_DIR);

          // Assert
          expect(result.hooks.Stop?.[0]?.hooks[0]?.command).toBe(
            `'${process.execPath}' '${ENTRY}' ${word}`,
          );
        },
      );

      it("Given a home and a state directory, When the settings are built, Then they hold craftory's additions only", () => {
        // Arrange
        const sut = sessionSettings;

        // Act
        const result = sut(HOME, STATE_DIR);

        // Assert
        expect(Object.keys(result)).toEqual(['env', 'hooks']);
        expect(
          Object.keys(result.env).every((name) => name.startsWith(CRAFTORY_PREFIX)),
        ).toBe(true);
        const commands = Object.values(result.hooks).flatMap((groups) =>
          groups.flatMap(({ hooks }) => hooks.map(({ command }) => command)),
        );
        expect(new Set(commands)).toEqual(new Set([recorderCommand(result)]));
      });

      it('Given the settings, When the worktree events are looked up, Then neither is registered', () => {
        // Arrange
        const sut = sessionSettings;

        // Act
        const result = sut(HOME, STATE_DIR);

        // Assert
        expect(Object.keys(result.hooks)).not.toContain('WorktreeCreate');
        expect(Object.keys(result.hooks)).not.toContain('WorktreeRemove');
      });
    });

    describe('the recorder command', () => {
      let root: string;

      beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'craftory-test-'));
      });

      afterEach(() => {
        rmSync(root, { recursive: true, force: true });
      });

      it.each([
        { name: 'SessionStart', line: SESSION_START_LINE },
        { name: 'UserPromptSubmit', line: USER_PROMPT_SUBMIT_LINE },
      ])(
        'Given the $name payload on stdin, When the recorder command runs, Then it exits 0, prints nothing and the payload is recorded',
        ({ line }) => {
          // Arrange
          const settings = sessionSettings(root, join(root, STATE_DIR_NAME));
          const sut = recorderCommand(settings);
          const payload = manualPayload(line);

          // Act
          const result = runCommand(
            sut,
            JSON.stringify(payload),
            settings.env,
            root,
          );

          // Assert
          expect(result).toMatchObject({ status: 0, stdout: '' });
          expect(readEvents(root).map((event) => event.payload)).toEqual([payload]);
        },
      );

      it.each([
        { name: 'a space', dir: 'my home' },
        { name: 'a single quote', dir: "my'home" },
      ])(
        'Given a home holding $name, When the recorder command runs, Then the payload lands in that home and nowhere else',
        ({ dir }) => {
          // Arrange
          const home = join(root, dir);
          const decoy = join(root, DECOY_DIR);
          mkdirSync(home);
          mkdirSync(decoy);
          const settings = sessionSettings(home, join(home, STATE_DIR_NAME));
          const sut = recorderCommand(settings);
          const payload = manualPayload(SESSION_START_LINE);

          // Act
          const result = runCommand(
            sut,
            JSON.stringify(payload),
            settings.env,
            root,
          );

          // Assert
          expect(result).toMatchObject({ status: 0, stdout: '' });
          expect(readEvents(home).map((event) => event.payload)).toEqual([payload]);
          expect(readdirSync(root).sort()).toEqual([DECOY_DIR, dir].sort());
          expect(readdirSync(decoy)).toEqual([]);
        },
      );

      it.each([
        { name: 'no home argument', suffix: '' },
        { name: 'an empty home argument', suffix: " ''" },
      ])(
        'Given a command with $name, When it runs, Then it exits 1, names the missing argument and writes nothing',
        ({ suffix }) => {
          // Arrange
          const sut = `'${process.execPath}' '${ENTRY}'${suffix}`;
          const payload = manualPayload(SESSION_START_LINE);

          // Act
          const result = runCommand(
            sut,
            JSON.stringify(payload),
            { CRAFTORY_STATE_DIR: join(root, STATE_DIR_NAME) },
            root,
          );

          // Assert
          expect(result).toMatchObject({ status: 1, stdout: '' });
          expect(result.stderr).toContain(MISSING_HOME);
          expect(readdirSync(root)).toEqual([]);
        },
      );
    });

Notes on the tests:

- In the spawn tests `sut` is the command string under test; `runCommand` runs it with
  `cwd: root` and the settings' `env` as the whole environment. The `cwd` makes "nothing
  written" checkable: a relative write (`events` from an empty home included) would land
  in `root`.
- The decoy `my` is the shorter path an unquoted space would have written to.
- `status: 1`, never `2` (exit 2 would block the session on events that can block).
- Six spawns at about 50 ms each; the whole suite ran in about half a second.
- `ENTRY` and the expected commands are computed in the test from `import.meta.dirname`
  and `process.execPath`, never imported from src/.

Pinned bytes this part reproduces: the command
`'<node-bin>' '<worktree>/record-event.ts' '<home>'` (three single-quoted words, one space
between each); the home word `'/it'\''s h'` for the home `/it's h`; stderr containing
`Error: the craftory home argument is missing` with exit 1 for no or an empty home
argument.

### TDD steps

1. **RED 1 — the settings register the recorder on the 11 events.** Create
   test/session-settings.test.ts with the vitest and node:path imports, the import of `sessionSettings` alone (the
   `SessionSettings` type joins in the additions-only GUARD), `ENTRY`, `EVENTS`, `HOME`, `STATE_DIR`
   and the first `describe('sessionSettings')` test "Given a home and a state directory,
   When the settings are built, Then they register the recorder with the home on each
   recorded event".
   Expected failure: src/session-settings.ts does not exist — vitest cannot resolve
   '../src/session-settings.ts'.
2. **GREEN 1.** Create src/session-settings.ts as in Context except the escape: no
   `ESCAPED_QUOTE` constant, and `shellWord` returns the word between two `QUOTE`s with no
   `replaceAll`.
3. **RED 2 — a single quote in the home is escaped.** Add the `it.each` table
   `{ name: 'a plain home', home: '/h', word: "'/h'" }`,
   `{ name: 'a home with a single quote', home: "/it's h", word: "'/it'\\''s h'" }` titled
   "Given $name, When the settings are built, Then the command holds each word in single
   quotes". The plain row passes already.
   Expected failure, quote row only: received `… '/it's h'`, expected `… '/it'\''s h'` —
   the quote inside the word is not escaped.
4. **GREEN 2.** Add `ESCAPED_QUOTE` and `word.replaceAll(QUOTE, ESCAPED_QUOTE)` in
   `shellWord`, exactly as in Context.
5. **GUARD — additions only.** Add `CRAFTORY_PREFIX`, the `SessionSettings` type import,
   `recorderCommand`, and "Given a home and a state directory, When the settings are
   built, Then they hold craftory's additions only". Passes after GREEN 2: the value has
   keys `env` and `hooks` only, one `CRAFTORY_` variable, one command everywhere.
6. **GUARD — no worktree hook.** Add "Given the settings, When the worktree events are
   looked up, Then neither is registered". Passes after GREEN 1: the event list omits
   both.
7. **RED 3 — the command runs the recorder.** Add `STATE_DIR_NAME`,
   `SESSION_START_LINE`, `USER_PROMPT_SUBMIT_LINE`, `MANUAL_FIXTURE`, `manualPayload`,
   `runCommand`, the `readEvents` import, the `describe('the recorder command')` block
   with its `beforeEach`/`afterEach`, and the `it.each` table of the two payload lines
   titled "Given the $name payload on stdin, When the recorder command runs, Then it exits
   0, prints nothing and the payload is recorded".
   Expected failure, both rows: "expected { status: 1, … } to match object { status: 0,
   stdout: '' }" — record-event.ts does not exist, so Node exits 1 with "Cannot find
   module".
8. **GREEN 3.** Create record-event.ts at the repo root exactly as in Context.
9. **GUARD — odd homes.** Add `DECOY_DIR` and the table `{ name: 'a space', dir: 'my home' }`,
   `{ name: 'a single quote', dir: "my'home" }` titled "Given a home holding $name, When the
   recorder command runs, Then the payload lands in that home and nowhere else". Passes
   after GREEN 3: each word is single-quoted, so the home arrives whole as `argv[2]`.
10. **GUARD — absent home argument.** Add `MISSING_HOME` and the table
    `{ name: 'no home argument', suffix: '' }`, `{ name: 'an empty home argument', suffix:
    " ''" }` titled "Given a command with $name, When it runs, Then it exits 1, names the
    missing argument and writes nothing". Passes after GREEN 3: part 1's `!home` check
    throws inside `recordEvent` and Node exits 1 with the stack on stderr.
11. **REFACTOR.** Nothing to extract. Check: the three files match Context byte for byte
    after `npx biome check --write`; record-event.ts is one call statement with no
    branch; no try/catch; the exports are exactly those listed in Shared constraints. Run
    the gate; Stryker is expected at 100 % (32 mutants, all killed: event names, timeout,
    `QUOTE`, `ESCAPED_QUOTE`, `WORD_SEPARATOR`, the entry path and the home word).

### Gate

    npx biome check --write record-event.ts src/session-settings.ts test/session-settings.test.ts
    npm test
    npx stryker run --mutate src/session-settings.ts

`npm test` = tsc --noEmit + biome check + vitest run --coverage (80 % lines over
src/**/*.ts; record-event.ts is absent from the report by design). The Stryker score must
be at least 80 (break); expected 100. If the dry run dies with "Worker exited
unexpectedly", repeat the same run 2–3 times, keep the sandbox, and read the owner's
user-level stryker.md rule first. Never commit on a red gate.

### Commit

    feat: build the inline session settings that run the event recorder
