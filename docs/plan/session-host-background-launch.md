# Plan — session-host-background-launch

> Source: design doc `docs/design/session-host-background-launch.md` · Rulings `R-042, R-043, R-044, R-045, R-046, R-047, R-048, R-049, R-050, R-051, R-052`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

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

One part, as the design suggests. It has two RED→GREEN cycles and four GUARDs, and four
backticked files. A split has nothing to gate: the type widening alone adds no runtime
code, and the stub alone has no caller (a stub-only part would be test infra with no
test that runs it).

```
Part 1  src/journal.ts           Transition += kind 'session'        (type only)
        src/session-host.ts      Launch, launchSession               <- journal.ts, registry.ts (type),
                                                                        session-settings.ts (type)
        test/claude-stub.ts      the stub claude (a test double)     <- nothing
        test/session-host.test.ts  nine tests                        <- the three src files, the stub
```

End state, one example:

```
launchSession({ claude: '<root>/claude', home: '<root>/home',
                project: { name: 'toy', path: '<root>/checkout', … },
                purpose: 'F-005', prompt: '/craft:run F-005',
                settings: sessionSettings('<root>/home', '<root>/home/run-a1') })

  stub call 1  args ['--bg','--name','toy-F-005-1','--settings','{"env":…,"hooks":…}','/craft:run F-005']
               cwd  <root>/checkout
               out  Starting background service…\nbackgrounded · 12c837a3 · toy-F-005-1\n…
  stub call 2  args ['agents','--json','--all']   cwd <root>/checkout
               out  [ {decoy 0badc0de…}, {id:'12c837a3', sessionId:'12c837a3-f304-4644-9e1c-05cca156f1da', …} ]

  <root>/home/journal (created) +=
  {"kind":"session","name":"toy-F-005-1","shortId":"12c837a3","fullId":"12c837a3-f304-4644-9e1c-05cca156f1da","at":"2026-12-21T09:30:00.000Z"}\n
```

Every code block below was run during planning in a throwaway copy of the repo (macOS,
Node v22.22.3), never the worktree: `npm test` green, 112 tests (9 in
test/session-host.test.ts), 100 % statements, branches, functions and lines;
`npx stryker run --mutate src/session-host.ts` 97.92 % (47 killed, 1 survived: the
`encoding: ""` mutant on the `encoding: 'utf8'` line, equivalent). Each RED's failure
reason below was observed in that copy.

## Shared constraints (every part)

- **Repo state.** src/ holds status.ts, state-dir.ts, journal.ts, home.ts, registry.ts,
  init.ts, recorder.ts, session-settings.ts; the hook entry record-event.ts is at the
  root; test/ holds one `*.test.ts` per src file plus package-manifest.test.ts. This plan
  edits src/journal.ts (type only) and creates src/session-host.ts, test/claude-stub.ts
  and test/session-host.test.ts. Touch nothing else: no other src or test file, no
  package.json (no `bin`, no dependency), no config (tsconfig.json, vitest.config.ts,
  stryker.config.json, biome.json stay as they are). Why no config change is needed:
  tsconfig.json `include` is `["src", "test", "*.ts"]`, so the stub is type-checked;
  biome.json `files.includes` is `["**", "!**/*.md"]`, so it is linted; vitest.config.ts
  collects `test/**/*.test.ts` only, so the stub is not run as a test file; coverage
  `include` and stryker.config.json `mutate` are `src/**/*.ts`, so the stub is counted
  by neither.
- **Doctrine** (docs/DOCTRINE.md). D-1: the smallest code that passes the evidence; no
  `env` option, no `stdio` option, no retry, no `--model`, no `--permission-mode`, no
  trust check, no catch (R-048, R-050). D-2: `launchSession` is a command, it returns
  `void`; the ids go to the journal (R-051). D-3: the `claude` path is a field of the
  launch (R-043); the stub learns its record path, its mode and the full id from its
  arguments, never its environment. D-4 with its counter-case R-047: the stub is a test
  double, so its branches are allowed; the tests assert what it decides. Write each
  file exactly as its Context block gives it; add no option, guard, catch, helper,
  export or field beyond it.
- **Runtime.** Node type stripping, no build step. tsconfig.json sets
  `erasableSyntaxOnly`, `verbatimModuleSyntax`, `exactOptionalPropertyTypes`,
  `noUncheckedIndexedAccess`, `allowImportingTsExtensions`, target es2024. So: no enum,
  no namespace, no parameter properties; relative imports end in `.ts`; a type-only
  import is `import type { … }` or an inline `type` (`import { type Launch, launchSession }
  from '../src/session-host.ts';`). Under `noUncheckedIndexedAccess` a regex group
  `exec(…)?.[1]` and `args[2]` are `string | undefined`: that is why `shortIdOf` checks
  for `undefined` and the stub writes `args[2] ?? ''`.
- **Biome.** Run `npx biome check --write src/journal.ts src/session-host.ts
  test/claude-stub.ts test/session-host.test.ts` before the gate. The blocks below are
  already in Biome's form (the `name` array over five lines, the stub's listing entry
  over eight, the long `it.each` rows over five). `useLiteralKeys` forbids
  `obj['key']`; none is used.
- **Paths from the module.** `import.meta.dirname` gives the directory of the current
  file under vitest and in Stryker's sandbox (pinned): the test finds the stub with
  `join(import.meta.dirname, 'claude-stub.ts')`.
- **Layout (R-002).** Flat: one file per concept directly under src/. No port, no
  `SessionHost` type, no in-memory fake, no folder, no barrel (R-042).
- **Public surface decision.** Public module exports, decided here, no later revisit:
  `type Launch` and `launchSession` (src/session-host.ts), and the existing export
  `type Transition` widened in place (src/journal.ts). Internal (not exported):
  `ListedSession`, `JOURNAL_FILE`, `FIRST_SEQUENCE`, `NAME_SEPARATOR`, `BACKGROUNDED`,
  `LISTING`, `nextSequence`, `runClaude`, `shortIdOf`, `fullIdOf`. The stub exports
  nothing. The package is private: no bin, no barrel, no facade, no generated API
  report, no README API section, no command registry, no exhaustiveness switch over
  `Transition['kind']` anywhere in src or test (checked: nothing narrows on `kind` except
  the new `nextSequence` filter). The only downstream surface gate is `npm test` (tsc,
  Biome, vitest coverage at 80 % lines over src/) plus the CI Stryker job (`npm run
  mutation`, break 80). Nothing else to pre-pay.
- **Test style.** Copy test/recorder.test.ts and test/session-settings.test.ts: real
  mkdtemp dirs created in `beforeEach` and removed in `afterEach` with
  `rmSync(dir, { recursive: true, force: true })`; `vi.useFakeTimers({ toFake: ['Date']
  })` with `vi.setSystemTime(INSTANT)`, then `vi.useRealTimers()`; `it.each` tables with
  `$name` in the title; Given/When/Then titles; `// Arrange`, `// Act`, `// Assert` (one
  `// Act / Assert` for a throw); a `sut` variable; ENOENT asserted with
  `toThrow(expect.objectContaining({ code: 'ENOENT' }))`. Expected values are named
  constants at the top of the file, written as independent literals: never import a
  constant from src/ into a test, so Stryker's literal mutants die. No mock of
  node:fs or node:child_process: the one double is the stub, a real process.
- **The test root.** `root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')))`.
  On macOS `tmpdir()` is under `/var`, which resolves to `/private/var`; the stub records
  `process.cwd()`, which is the resolved path, so a root from `mkdtempSync` alone fails
  the cwd assertion (pinned). Keep the `realpathSync`.
- **Never the real CLI, never the real home.** Every `claude` a test runs is the stub's
  `sh` wrapper in `root` (or a missing path in `root`). No test calls `homedir()` or
  names `claude` on the `PATH`. The environment is inherited unchanged (R-048): no test
  sets or reads `process.env`.
- **Workers.** Stryker runs vitest in worker threads: never call `process.umask()` or
  `process.chdir()` in a test. The launch's cwd is the `cwd` option of
  `execFileSync`, never a `chdir`.
- **Mutation.** A spawned child is not mutated: the stub runs outside the worker. Every
  mutant of src/session-host.ts changes what reaches the stub (argv, cwd) or what is read
  back from it, and an in-process assertion of test/session-host.test.ts sees it. A
  survivor other than `encoding: ""` means a missing row or a loose assertion: fix the
  test, not the code. If `npx stryker run` dies with "Worker exited unexpectedly": stop,
  repeat the same unchanged run 2–3 times before concluding anything, keep the sandbox
  the failed run leaves, read the owner's user-level stryker.md rule (under the user's
  Claude rules folder) and report; do not theorise.
- **Hygiene.** No suppression comment of any flavour, no try/catch anywhere (errors
  propagate), no provenance ref (ruling, doctrine, design, PRD, backlog, probe or
  requirement id) in a name, comment or test title. The strings `'F-005'`,
  `'/craft:run F-005'`, `'toy-F-005-1'`, `'other-F-001-1'` and `'/craft:run F-004'` are
  test DATA (a purpose and a prompt as a caller would pass them), not provenance; keep
  them as written. Functions under 20 lines, nesting 0 or 1, early return, named
  constants, no boolean parameter, no comment that says what (the one comment is the
  `encoding` why-comment, copied from src/registry.ts). The `any` boundaries are the
  typed `JSON.parse` annotations below (`ListedSession[]` in src, `Call` in the test).
- **Commits.** One conventional commit for the part, one line, no body, no AI trace (no
  trailer, no session link, no agent name). Commit only the four files, with
  `git commit -m "<message>"`. Never change the branch, the index beyond your files, the
  working tree of other files, or the stash. Never commit on a red gate.

## Decision candidates

None open. R-042..R-052 settle the design's eleven candidates (port, `claude` path, id
sources, name and sequence, journal event, stub, cwd and environment, sync, trust
refusal, return value, settings input); the design names every export, constant and
test. Planning surfaced no new load-bearing choice. Readings made explicit so the part
does not re-open them:

- The TDD order lands the code in two steps: GREEN 1 builds the whole module with the
  sequence fixed at `FIRST_SEQUENCE` (no `nextSequence`, no `lstatSync`, no
  `readJournal` import); GREEN 2 adds `nextSequence`. `shortIdOf`'s and `fullIdOf`'s
  throws land in GREEN 1 because `noUncheckedIndexedAccess` and `find` type their
  values `string | undefined`: a `!` or a `?? ''` would be an escape or a swallow. So
  the failure rows are GUARDs, not REDs. The end state is the design's sketch as Biome
  formats it (the `name` array and the stub's listing entry are wrapped; no token
  differs).
- Test-only details the design leaves open, fixed here: the earlier-journal fixtures are
  `LAUNCH` (`kind: 'launch'`, prompt `'/craft:run F-004'`, empty flags and approvals) and
  `SESSION` (`kind: 'session'`, name `'other-F-001-1'`, PB2's second ids `'544e751c'` /
  `'544e751c-0357-4aa0-aa41-db1a822f8ee5'`); the middle row's `$name` is
  `'a session of another project, a launch'` (the design's wording is 41 characters and
  vitest truncates it in the title); the record line type is a local `Call`; the argv
  test names its launch `given` to compare the `--settings` element with
  `JSON.stringify(given.settings)`.

## Part 1 — launch one background session and journal its name and ids

### Context

Files this part EDITS:

- `src/journal.ts` — `type Transition` (lines 3–8) is today one object type
  `{ readonly kind: 'launch'; readonly prompt: string; readonly flags: readonly
  string[]; readonly approvals: Readonly<Record<string, string>> }`. It becomes the
  union below. Nothing else in the file changes: `JournalEvent = Transition & { readonly
  at: string }` distributes over the union; `appendEvent(journal: string, transition:
  Transition): void` and `readJournal(journal: string): readonly JournalEvent[]` keep
  their bodies; test/journal.test.ts stays green untouched (its `Transition` constants
  are `kind: 'launch'` literals, still assignable). No runtime code, so no new mutant.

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


Files this part CREATES:

- `src/session-host.ts` — exports `type Launch` and
  `launchSession(launch: Launch): void`. Final module, the whole file (after Biome):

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

    const nextSequence = (journal: string): number => {
      if (lstatSync(journal, { throwIfNoEntry: false }) === undefined)
        return FIRST_SEQUENCE;
      return (
        readJournal(journal).filter(({ kind }) => kind === 'session').length +
        FIRST_SEQUENCE
      );
    };

    const runClaude = (launch: Launch, args: readonly string[]): string =>
      execFileSync(launch.claude, args, {
        cwd: launch.project.path,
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
      const name = [
        launch.project.name,
        launch.purpose,
        nextSequence(journal),
      ].join(NAME_SEPARATOR);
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

- `test/claude-stub.ts` — the stub `claude`, a Node file run by a `sh` wrapper the test
  writes. Final file, whole (after Biome):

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

    appendFileSync(record, `${JSON.stringify({ args, cwd: process.cwd() })}\n`);

    const listing = (): string =>
      JSON.stringify([
        DECOY,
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
    if (args[0] === 'agents') process.stdout.write(listing());
    else if (mode !== 'silent') process.stdout.write(launched(args[2] ?? ''));

- `test/session-host.test.ts` — one `describe('launchSession')`, nine tests (two plain,
  a three-row table, a three-row table, one plain). Final file, whole (after Biome):

    import {
      lstatSync,
      mkdirSync,
      mkdtempSync,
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
    import { type Launch, launchSession } from '../src/session-host.ts';
    import { sessionSettings } from '../src/session-settings.ts';

    const STUB = join(import.meta.dirname, 'claude-stub.ts');
    const INSTANT = '2026-12-21T09:30:00.000Z';
    const SHORT_ID = '12c837a3';
    const FULL_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
    const PURPOSE = 'F-005';
    const PROMPT = '/craft:run F-005';
    const FIRST_NAME = 'toy-F-005-1';
    const LISTING_ARGS = ['agents', '--json', '--all'];
    const LAUNCH: Transition = {
      kind: 'launch',
      prompt: '/craft:run F-004',
      flags: [],
      approvals: {},
    };
    const SESSION: Transition = {
      kind: 'session',
      name: 'other-F-001-1',
      shortId: '544e751c',
      fullId: '544e751c-0357-4aa0-aa41-db1a822f8ee5',
    };
    const EARLIER_JOURNALS = [
      { name: 'a launch event only', earlier: [LAUNCH], expected: 'toy-F-005-1' },
      {
        name: 'a session of another project, a launch',
        earlier: [SESSION, LAUNCH],
        expected: 'toy-F-005-2',
      },
      {
        name: 'two sessions',
        earlier: [SESSION, SESSION],
        expected: 'toy-F-005-3',
      },
    ];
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

    type Call = { readonly args: readonly string[]; readonly cwd: string };

    describe('launchSession', () => {
      let root: string;
      let home: string;
      let checkout: string;
      let record: string;
      let project: Project;

      const stub = (mode: string): string => {
        const claude = join(root, 'claude');
        writeFileSync(
          claude,
          `#!/bin/sh\nexec '${process.execPath}' '${STUB}' '${record}' '${mode}' '${FULL_ID}' "$@"\n`,
          { mode: 0o755 },
        );
        return claude;
      };

      const calls = (): readonly Call[] =>
        readFileSync(record, 'utf8')
          .split('\n')
          .filter((line) => line !== '')
          .map((line): Call => JSON.parse(line));

      const launch = (claude: string): Launch => ({
        claude,
        home,
        project,
        purpose: PURPOSE,
        prompt: PROMPT,
        settings: sessionSettings(home, join(home, 'run-a1')),
      });

      beforeEach(() => {
        root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
        home = join(root, 'home');
        checkout = join(root, 'checkout');
        record = join(root, 'calls');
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

      it('Given a project and a home with no journal, When a session is launched, Then the journal holds its name, its short id and its full id', () => {
        // Arrange
        const sut = launchSession;

        // Act
        sut(launch(stub('ok')));

        // Assert
        expect(readJournal(join(home, 'journal'))).toEqual([
          {
            kind: 'session',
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
        const given = launch(stub('ok'));

        // Act
        sut(given);

        // Assert
        expect(calls()).toEqual([
          {
            args: [
              '--bg',
              '--name',
              FIRST_NAME,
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
        'Given a journal holding $name, When a session is launched, Then its name is $expected',
        ({ earlier, expected }) => {
          // Arrange
          const sut = launchSession;
          const journal = join(home, 'journal');
          for (const transition of earlier) appendEvent(journal, transition);

          // Act
          sut(launch(stub('ok')));

          // Assert
          expect(readJournal(journal).at(-1)).toMatchObject({ name: expected });
        },
      );

      it.each(FAILED_LAUNCHES)(
        'Given $name, When a session is launched, Then it throws and the journal stays absent',
        ({ mode, message }) => {
          // Arrange
          const sut = launchSession;

          // Act / Assert
          expect(() => sut(launch(stub(mode)))).toThrow(message);
          expect(
            lstatSync(join(home, 'journal'), { throwIfNoEntry: false }),
          ).toBeUndefined();
        },
      );

      it('Given a missing claude, When a session is launched, Then it throws ENOENT', () => {
        // Arrange
        const sut = launchSession;

        // Act / Assert
        expect(() => sut(launch(join(root, 'missing')))).toThrow(
          expect.objectContaining({ code: 'ENOENT' }),
        );
      });
    });

Read-only references (plain text, do not edit): src/registry.ts `readRegistry` (line 23:
the absent-file check `lstatSync(file, { throwIfNoEntry: false }) === undefined`; line
24: the why-comment on the equivalent `'utf8'` mutant, copied word for word into
`runClaude` with "read" changed to "output"); src/registry.ts `type Project` (`name`,
`path`, `backlog`, `prd?`, `engine`, `config?`, `channel`, `policy`; under
`exactOptionalPropertyTypes` the test's project leaves `prd` and `config` out rather
than setting them to `undefined`); src/session-settings.ts `type SessionSettings`
(`env`, `hooks`) and `sessionSettings(home: string, stateDir: string): SessionSettings`;
src/recorder.ts (joins a fixed file name inside the home, as `launchSession` joins
`journal`); test/journal.test.ts (fake timers, `Transition` constants);
test/recorder.test.ts and test/session-settings.test.ts (style); docs/RULINGS.md
R-042..R-052; the design's sections "`src/session-host.ts`", "`test/claude-stub.ts`",
"Edge behaviour" and "Pinned behaviour".

Why each detail, so nobody "improves" it:

- **argv, no shell** (R-049). `execFileSync(file, args, options)` runs the file with an
  argv array; the settings JSON, which holds single quotes inside the hook command,
  reaches the stub as one element byte for byte (the argv test proves it). Never
  `execSync` with a string, never `shell: true`.
- **No `env`, no `stdio` option.** `execFileSync` inherits the parent's environment by
  default (R-048) and pipes stdin and stdout by default (so the CLI sees no TTY and
  refuses an untrusted dir instead of prompting). An explicit `stdio: 'pipe'` is an
  equivalent mutant: leave it out. stderr is echoed to the test output and also carried
  in Node's thrown error message: the untrusted row prints the trust text to the test
  log; that is expected noise.
- **`encoding: 'utf8'`** types the output as `string`. Its `""` mutant survives (a
  Buffer gives the same regex match and the same `JSON.parse` value); the why-comment
  stays.
- **Order.** The journal is read first (the sequence), written once, last: any throw
  before the `appendEvent` leaves the journal as it was (absent, in the failure rows).
- **`BACKGROUNDED = /backgrounded · (\S+)/`**: the `·` is U+00B7 MIDDLE DOT between two
  ASCII spaces, in the regex and in the stub. No `^`, no `m` flag: the optional
  `Starting background service…` line above is skipped because the pattern matches
  anywhere; `\S+` stops at the space before the name.
- **The full id** is the `sessionId` of the listing entry whose `id` equals the short id.
  The stub lists a decoy first, so "take the first entry" fails. Match by `id`, never by
  `cwd` (macOS resolves `/var`) or `name`.
- **`ListedSession` fields are optional**: the real listing's interactive entries have
  no `id`; only `sessionId` of the match is read, and it is checked for `undefined`.
- **The sequence** counts `kind === 'session'` events of every project; `launch` events
  do not count; an absent journal gives 1 (R-045). The absent check is
  `lstatSync(…, { throwIfNoEntry: false }) === undefined`, as `readRegistry`, because
  `readJournal` throws ENOENT on an absent file.
- **Stub argument layout.** `argv[2]` record file, `argv[3]` mode, `argv[4]` full id,
  then the real CLI arguments. The short id is the full id's first 8 characters (as in
  every listed background entry, pinned). Modes: `ok`, `untrusted` (trust text on
  stderr, exit 1, before any stdout), `silent` (exit 0, no stdout on the launch),
  `unlisted` (listing holds the decoy only). Every call, the failing ones included, is
  recorded first. The wrapper the test writes:

      #!/bin/sh
      exec '<node-bin>' '<worktree>/test/claude-stub.ts' '<root>/calls' 'ok' '12c837a3-f304-4644-9e1c-05cca156f1da' "$@"

  with `<node-bin>` = `process.execPath` (never a bare `node`), written with
  `writeFileSync(…, { mode: 0o755 })`. Each `stub(mode)` call rewrites `<root>/claude`.

Pinned bytes this part reproduces: the journal line
`{"kind":"session","name":"toy-F-005-1","shortId":"12c837a3","fullId":"12c837a3-f304-4644-9e1c-05cca156f1da","at":"2026-12-21T09:30:00.000Z"}`
followed by one `\n`; the messages `no short id in the launch output: <stdout>` and
`no listed session has the short id 12c837a3` (plain `Error`); Node's untrusted error
message contains `Workspace not trusted.`; a missing executable throws with
`code: 'ENOENT'`.

### TDD steps

1. **RED 1 — one launch journals its name, short id and full id.** Create
   test/claude-stub.ts whole, as in Context (it has no caller yet; it is test
   scaffolding, not a test). Create test/session-host.test.ts with the imports, the
   constants `STUB`, `INSTANT`, `SHORT_ID`, `FULL_ID`, `PURPOSE`, `PROMPT`, `FIRST_NAME`,
   the `describe('launchSession')` block with its `let`s, the `stub` and `launch`
   helpers, `beforeEach`/`afterEach`, and only the test "Given a project and a home with
   no journal, When a session is launched, Then the journal holds its name, its short id
   and its full id". Leave `calls`, `Call`, `LISTING_ARGS`, `LAUNCH`, `SESSION`, the two
   tables and the `appendEvent`, `type Transition`, `lstatSync` and `readFileSync`
   imports out until their tests arrive, or Biome flags them unused.
   Expected failure: `Error: Cannot find module '../src/session-host.ts' imported from
   …/test/session-host.test.ts` — the module does not exist, no test runs.
2. **GREEN 1.** Widen `Transition` in src/journal.ts exactly as in Context (tsc needs it
   for `appendEvent(journal, { kind: 'session', … })`). Create src/session-host.ts as in
   Context with two differences: no `nextSequence` (and so no `lstatSync` import, and
   `readJournal` not imported), and the name built from `FIRST_SEQUENCE` in place of
   `nextSequence(journal)` (Biome wraps that shorter array as `[…].join(` with
   `NAME_SEPARATOR,` on its own line; `--write` settles it). The test passes;
   `npx tsc --noEmit` and `npx biome check` pass.
3. **GUARD — one background launch in the checkout, then one listing.** Add `Call`,
   `LISTING_ARGS`, the `readFileSync` import, the `calls` helper and "Given a project,
   When a session is launched, Then claude starts one background session in the
   checkout, then lists the sessions". Passes after GREEN 1: `runClaude` already sends
   that argv with `cwd: launch.project.path`, and the record holds exactly two calls.
4. **RED 2 — the sequence counts every earlier session.** Add the `appendEvent` and
   `type Transition` imports, `LAUNCH`, `SESSION`, `EARLIER_JOURNALS` and the `it.each`
   "Given a journal holding $name, When a session is launched, Then its name is
   $expected".
   Expected failure, rows 2 and 3: `AssertionError: expected { kind: 'session', …(4) }
   to match object { name: 'toy-F-005-2' }` (and `'toy-F-005-3'`) — the code names every
   session `toy-F-005-1`. Row 1 (a launch event only) already passes: a `launch` event
   does not move the number, and the fixed sequence is 1.
5. **GREEN 2.** Add `nextSequence` exactly as in Context, the `lstatSync` import, the
   `readJournal` import, and call `nextSequence(journal)` in the name. All three rows
   pass; RED 1's test still passes (absent journal → 1).
6. **GUARD — a failed launch throws and appends nothing.** Add `lstatSync` to the test's
   node:fs import,
   `FAILED_LAUNCHES` and the `it.each` "Given $name, When a session is launched, Then it
   throws and the journal stays absent". Passes after GREEN 1: exit 1 makes
   `execFileSync` throw Node's error carrying the stub's stderr; `silent` stdout has no
   match and `shortIdOf` throws; `unlisted` has no matching entry and `fullIdOf` throws;
   `appendEvent` is last, so the journal is never created.
7. **GUARD — a missing claude throws ENOENT.** Add "Given a missing claude, When a
   session is launched, Then it throws ENOENT". Passes after GREEN 1: `execFileSync` of
   a missing file throws `code: 'ENOENT'`, nothing catches it.
8. **REFACTOR.** Nothing to extract. Check: the four files match Context byte for byte
   after `npx biome check --write …`; no try/catch; exports are exactly `Launch` and
   `launchSession` (plus the widened `Transition`); every function under 20 lines,
   nesting at most 1. Run the gate.

### Gate

```bash
npm test
npx stryker run --mutate src/session-host.ts
```

Expected: `npm test` green, 112 tests, 100 % lines/branches/functions/statements;
Stryker 97.92 % (47 killed, 1 survived: `encoding: ""` on the `encoding: 'utf8'` line,
equivalent), above the break of 80. The file runs in about 2 s (fourteen stub calls).
If the Stryker dry run dies with "Worker exited unexpectedly", stop and report it (see
Shared constraints, Mutation).

### Commit

`feat: launch a background claude session and journal its name and ids`
