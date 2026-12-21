# Plan — journal-events-state-rebuild

> Source: design doc `docs/design/journal-events-state-rebuild.md` · Rulings `R-010, R-011, R-012, R-013, R-014, R-015, R-016`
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

One part. The module is two functions of one or two statements each, two RED→GREEN
cycles and two files. Splitting appendEvent from readJournal would give two agent
lifecycles for about thirty lines of code, and the readJournal rows are the only test
that proves an append round-trips.

## Shared constraints (every part)

- **Repo state.** src/ holds status.ts and state-dir.ts. This plan adds src/journal.ts
  next to them. It imports neither and neither imports it. Do not touch them.
- **Doctrine.** docs/DOCTRINE.md D-1: the smallest code that makes the evidence pass. A
  case that has not happened waits. Write the module exactly as in the Context block;
  add no option, guard, catch or helper beyond it.
- **Runtime.** Node type stripping, no build step. tsconfig.json sets
  erasableSyntaxOnly, verbatimModuleSyntax, exactOptionalPropertyTypes,
  noUncheckedIndexedAccess, allowImportingTsExtensions. So: no enum, no namespace, no
  parameter properties; relative imports end in .ts (`import { appendEvent, readJournal }
  from '../src/journal.ts';`); a type-only import uses `import type`.
- **Layout (R-002).** Flat: one file per concept directly under src/. No port, no
  folder, no barrel/index file.
- **Public surface decision.** The four new exports (`Transition`, `JournalEvent`,
  `appendEvent`, `readJournal`) are module exports, public to the rest of the package.
  The package is private: no bin, no barrel, no API report, no README API section, no
  registry. The only downstream surface gates are tsc, Biome, vitest coverage (80 %
  lines over src/) and the CI Stryker job (.github/workflows/ci.yml runs
  `npm run mutation`, i.e. `stryker run` over src/**/*.ts; stryker.config.json breaks
  under 80). Nothing else to pre-pay.
- **Test style.** Model: test/state-dir.test.ts. `describe`/`it`/`it.each` from vitest;
  titles "Given …, When …, Then …"; bodies `// Arrange`, `// Act`, `// Assert`
  (`// Act / Assert` for a throw); the function under test bound to `const sut`;
  expected values as named constants. A real temp dir per test, never the repo. No
  test doubles: the module has no collaborator to swap; time is pinned with vitest
  fake timers (R-012).
- **Mutation.** Assert with exact equality (`toBe` on the whole file content, `toEqual`
  on the whole event list). The design spike scored 100 % (13 mutants killed, none
  survived) with exactly the tests below. If `npx stryker run` dies with "Worker exited
  unexpectedly", read the owner's user-level Stryker rule (stryker.md under the user's
  Claude rules folder) before theorising.
- **Hygiene.** No suppression comments of any flavour, no try/catch anywhere in
  journal.ts (R5: errors propagate), no provenance refs (rule, design or backlog ids)
  in source or test. Functions under 20 lines, nesting 0 or 1, named constants instead
  of magic literals.
- **Formatting.** Biome: single quotes, space indent. Run
  `npx biome check --write src/journal.ts test/journal.test.ts` before the gate.
- **Commits.** One conventional commit, one line, no body, no AI trace. Commit only
  src/journal.ts and test/journal.test.ts.

## Decision candidates

None open. R-010..R-016 settle all seven design candidates (1A–7A), and planning
surfaced no new load-bearing choice. The gate runs Stryker on the touched file in-part,
as the previous plan's P1-A did and as the invocation names.

## Part 1 — append launch events and read them back

### Context

Files this part CREATES:

- `src/journal.ts` — exports `type Transition`, `type JournalEvent`, `appendEvent`,
  `readJournal`. Imports appendFileSync and readFileSync from node:fs.
- `test/journal.test.ts` — `describe('journal')` with nested `describe('appendEvent')`
  and `describe('readJournal')`.

Read-only references (plain text, do not edit): design doc
docs/design/journal-events-state-rebuild.md sections "src/journal.ts", "Edge
behaviour", "Pinned Node behaviour", "Test strategy"; test/state-dir.test.ts for the
fixture and style; docs/RULINGS.md R-010..R-016.

Final module, the whole file (R-010 no fold, R-011 JSON lines, R-012 journal stamps
`at`, R-013 `kind`, R-014 flags/approvals shape, R-015 caller gives the file path,
R-016 the parse annotation is the trusted boundary):

    import { appendFileSync, readFileSync } from 'node:fs';

    export type Transition = {
      readonly kind: 'launch';
      readonly prompt: string;
      readonly flags: readonly string[];
      readonly approvals: Readonly<Record<string, string>>;
    };

    export type JournalEvent = Transition & { readonly at: string };

    const LINE_END = '\n';

    export const appendEvent = (journal: string, transition: Transition): void => {
      const event: JournalEvent = { ...transition, at: new Date().toISOString() };
      appendFileSync(journal, `${JSON.stringify(event)}${LINE_END}`);
    };

    export const readJournal = (journal: string): readonly JournalEvent[] =>
      readFileSync(journal, 'utf8')
        .split(LINE_END)
        .filter((line) => line !== '')
        .map((line): JournalEvent => JSON.parse(line));

Why each detail, so nobody "improves" it:

- `at` is spread LAST: an object with an extra `at` (allowed on a non-literal) cannot
  override the stamp. It also fixes the key order of the written line:
  kind, prompt, flags, approvals, at.
- `appendFileSync` without options already uses flag `'a'` (O_APPEND) and creates a
  missing file. Adding `{ flag: 'a' }` only adds a mutant.
- `filter` (not `slice(0, -1)`) drops the empty string after the last newline and
  makes an empty file read as `[]`; a torn last line still reaches `JSON.parse` and
  throws SyntaxError instead of vanishing. The torn-line case gets no test (D-1).
- `JSON.stringify` escapes `\n`, `\t` and lone surrogates, so a multi-line prompt
  stays on one line. U+2028 stays raw; safe, since the split is on `\n` only.

Pinned Node v22 behaviour the tests rely on: appendFileSync on a missing file creates
it; on a missing directory throws ENOENT; readFileSync on a missing file throws
ENOENT. `vi.useFakeTimers({ toFake: ['Date'] })` plus `vi.setSystemTime(instant)` pins
`new Date()` in vitest 5.1.2.

Test fixture (extends the state-dir.test.ts pattern with fake timers):

    let dir: string;
    let journal: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'craftory-test-'));
      journal = join(dir, 'journal');
      vi.useFakeTimers({ toFake: ['Date'] });
    });

    afterEach(() => {
      vi.useRealTimers();
      rmSync(dir, { recursive: true, force: true });
    });

Test constants (top of the file; declare the launch keys in this order, the line
constant depends on it):

    const FIRST_INSTANT = '2026-12-21T09:30:00.000Z';
    const SECOND_INSTANT = '2026-12-21T09:31:05.250Z';
    const CRAFT_LAUNCH: Transition = {
      kind: 'launch',
      prompt: '/craft:run --policy push=always --policy integrate=never F-013',
      flags: ['--policy', 'push=always', '--policy', 'integrate=never'],
      approvals: { push: 'always', integrate: 'never' },
    };
    const PLAIN_LAUNCH: Transition = {
      kind: 'launch',
      prompt: 'Brief: é 😀\n\nProtocol:\n\treport when done\u2028',
      flags: [],
      approvals: {},
    };
    const EARLIER_BYTES = 'earlier bytes\n';
    const CRAFT_LAUNCH_LINE =
      '{"kind":"launch","prompt":"/craft:run --policy push=always --policy integrate=never F-013","flags":["--policy","push=always","--policy","integrate=never"],"approvals":{"push":"always","integrate":"never"},"at":"2026-12-21T09:30:00.000Z"}\n';

Test imports: `import { appendEvent, readJournal, type Transition } from '../src/journal.ts';`
(inline `type`, required by verbatimModuleSyntax), plus mkdtempSync, readFileSync,
rmSync, writeFileSync from node:fs, tmpdir from node:os, join from node:path, and
afterEach, beforeEach, describe, expect, it, vi from vitest.

Write `\u2028` as the escape sequence in source, never the raw character (Biome's
noIrregularWhitespace). Throw assertions follow state-dir.test.ts:
`expect(() => sut(x)).toThrow(expect.objectContaining({ code: 'ENOENT' }))`. The
missing directory is `join(dir, 'missing', 'journal')`.

### TDD steps

1. **RED 1 — appendEvent.** Add `describe('appendEvent')`:
   - Given a journal holding `EARLIER_BYTES` and the time set to `FIRST_INSTANT`, When
     `CRAFT_LAUNCH` is appended, Then the file content (`readFileSync(journal, 'utf8')`)
     is exactly `EARLIER_BYTES + CRAFT_LAUNCH_LINE`. Arrange with `writeFileSync`
     and `vi.setSystemTime(FIRST_INSTANT)`. Proves: only appended, one line per
     transition, the on-disk format, `at` in UTC, and kills the LINE_END, template and
     object-literal mutants.
   - Given a missing journal directory, When `CRAFT_LAUNCH` is appended, Then it throws
     with code ENOENT (no swallow).

   Expected failure: the import fails — src/journal.ts does not exist, so vitest
   reports it cannot resolve '../src/journal.ts' and tsc reports the missing module.
2. **GREEN 1.** Create src/journal.ts with the import of appendFileSync only, both
   types, LINE_END and appendEvent, exactly as in Context.
3. **RED 2 — readJournal.** Add `describe('readJournal')`:
   - `it.each` over rows `{ name, appends }`, where `appends` is a list of
     `{ at, transition }`:
     - `a craft launch`: `[{ at: FIRST_INSTANT, transition: CRAFT_LAUNCH }]`
     - `a plain launch with a multi-line non-ASCII prompt`:
       `[{ at: FIRST_INSTANT, transition: PLAIN_LAUNCH }]`
     - `two launches`: `[{ at: FIRST_INSTANT, transition: CRAFT_LAUNCH },
       { at: SECOND_INSTANT, transition: PLAIN_LAUNCH }]`

     Title: `'Given $name appended, When the journal is read, Then it returns the
     events in append order'`. Arrange: for each append, `vi.setSystemTime(at)` then
     `appendEvent(journal, transition)`; expected =
     `appends.map(({ at, transition }) => ({ ...transition, at }))`. Assert
     `expect(sut(journal)).toEqual(expected)`. Each row starts with no journal file, so
     the rows also prove the first append creates it. The two-launch row kills the
     `filter` mutants.
   - Given a missing journal, When read, Then it throws with code ENOENT.

   Expected failure: readJournal is not exported yet — tsc reports the missing export
   and every new test fails with "sut is not a function" (the named import is
   undefined); the ENOENT test gets that TypeError instead of an ENOENT error.
4. **GREEN 2.** Add readFileSync to the import and readJournal exactly as in Context.
5. **REFACTOR.** Nothing to extract. Check: no try/catch, no export beyond the four,
   LINE_END is the only literal constant, file matches Context byte for byte after
   Biome formatting. Run `npx stryker run --mutate src/journal.ts`; expect 100 %, no
   survivor. A survivor means a missing row or a loose assertion: fix the test, do not
   change the code.

### Gate

    npm run typecheck && npx biome check src/journal.ts test/journal.test.ts && npx vitest run test/journal.test.ts
    npx stryker run --mutate src/journal.ts

Then the phase gate `npm test` (tsc --noEmit + biome check + vitest run --coverage,
80 % lines) must be green, and the Stryker score must be at least 80 (break); the spike
scored 100. Never commit on a red gate.

### Commit

    feat: append launch events to a JSON lines journal and read them back
