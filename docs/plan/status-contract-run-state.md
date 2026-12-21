# Plan — status-contract-run-state

> Source: design doc `docs/design/status-contract-run-state.md` · Rulings `R-002, R-003, R-004, R-005, R-006, R-007, R-008, R-009`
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

## Shared constraints (every part)

These bind both parts. A part agent reads this section and its own part, nothing else.

- **Repo state.** No src/ exists yet. Part 1 creates the first file under it. The two
  parts are independent modules; Part 2 does not import Part 1. Sequential parts share
  one working tree.
- **Runtime.** Node type stripping, no build step. tsconfig.json sets
  erasableSyntaxOnly, verbatimModuleSyntax, exactOptionalPropertyTypes,
  noUncheckedIndexedAccess, allowImportingTsExtensions. So: no enum, no namespace, no
  parameter properties; relative imports end in .ts (example: `import { parseStatus }
  from '../src/status.ts';`); type-only imports use `import type`.
- **Layout (R-002).** Flat: one file per concept directly under src/. No ports, no
  folders, no barrel/index file.
- **Types (R-003).** Every field and path is a plain string. No branded types.
- **Public surface decision.** Every exported symbol in this plan (Status, parseStatus,
  createStateDir, holdsStatus) is a module export, public to the rest of the package.
  The package is private, has no bin, no barrel, no API report, no README API section
  and no registry. So the only downstream surface gates are: tsc, Biome, vitest coverage
  (80 % lines over src/), and the CI Stryker job (.github/workflows/ci.yml runs
  `npm run mutation` as soon as any src/ TypeScript file exists; stryker.config.json
  breaks under 80). Nothing else to pre-pay.
- **Test style.** Read test/package-manifest.test.ts as the model: `describe`/`it`
  (and `it.each`) imported from vitest; title in the form "Given …, When …, Then …";
  body in AAA order separated by blank lines; the function under test bound to a
  `sut` const; expected values as named constants or table columns. Tests live in
  test/ and match test/**/*.test.ts. No test doubles: neither module has a
  collaborator to swap.
- **Mutation.** Assert with exact equality (`toEqual` on whole result objects,
  `toBe` on booleans). The design spike reached 100 % (86 mutants killed) with the
  tables below; keep every row. If `npx stryker run` dies with "Worker exited
  unexpectedly", read the owner's user-level Stryker rule (stryker.md under the
  user's Claude rules folder) before theorising; the fix there is to narrow the vitest
  corpus per mutated file.
- **Hygiene.** No suppression comments of any flavour, no try/catch that swallows, no
  provenance refs (rule or backlog ids) in source or test. Functions under 20 lines,
  nesting of 1 or less, named constants instead of magic literals.
- **Formatting.** Biome uses single quotes and space indent; run
  `npx biome check --write <touched files>` before the gate to apply its formatting.
- **Commits.** One atomic conventional commit per part, one line, no body, no AI trace.
  Commit only the part's own files.

## Decision candidates

All load-bearing design choices are settled by R-002..R-009, and the plan follows each
one as ruled. One plan-level choice remains open:

| # | Choice | Alternatives | Recommendation | Why |
|---|---|---|---|---|
| P1 | Where mutation score is checked before the CI job | **A** each part's gate also runs `npx stryker run --mutate <its src file>` and requires a score of 100 (spike result). **B** part gate as probed (tsc + Biome + vitest); Stryker runs only in CI. | **A** | Part 1 is the first src/ file, so CI turns the Stryker job on with that commit. A survivor found in CI costs a fix round after the push. The run takes seconds on two small modules. |

The gates below are written for P1-A. Under P1-B, drop the second command of each gate.

## Part 1 — status parser

### Context

Files this part CREATES:

- `src/status.ts` — exports `type Status` and `parseStatus`. Pure: no import at all.
- `test/status.test.ts` — `describe('parseStatus')` with the tables of the TDD steps.

Read-only references (plain text, do not edit): design doc docs/design/status-contract-run-state.md
sections "Parser flow", "src/status.ts", "Pinned external behaviour" and "Test
strategy"; test/package-manifest.test.ts for style.

Public surface (exported, final shape, write it whole in GREEN 1 since a type has no
mutants):

    export type Status =
      | { readonly kind: 'finished'; readonly url: string }
      | { readonly kind: 'blocked'; readonly phase: string; readonly reason: string }
      | { readonly kind: 'yielded'; readonly runId: string; readonly phase: string }
      | { readonly kind: 'unknown'; readonly line: string }
      | { readonly kind: 'malformed'; readonly content: string };

    export const parseStatus = (content: string): Status => …

Private parts of the module (not exported):

- Constants: LINE_END = '\n', SPACE = ' ', REASON_SEPARATOR = ': '.
- Regexes, byte-for-byte the craft writer's (its driver-state.js lines 13-15):

      const URL_PATTERN = /^https?:\/\/[\x21-\x7e]+$/;
      const PHASE_PATTERN = /^[a-z][a-z0-9-]*$/;
      const RUN_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

  The design calls them URL, PHASE, RUN_ID; the _PATTERN suffix keeps the module from
  shadowing the global URL class.

- splitOnce(text, separator): readonly [string, string] — splits on the FIRST
  occurrence; when the separator is missing it returns [text, ''] (never undefined;
  the spike shows an undefined branch leaves a surviving mutant).
- parseVerb(verb, rest, line): Status | undefined — a `switch` on verb (never a lookup
  object: a verb such as "constructor" would hit Object.prototype). Cases FINISHED,
  BLOCKED, YIELDED call parseFinished(rest), parseBlocked(rest), parseYielded(rest),
  each returning Status | undefined. The default branch returns
  { kind: 'unknown', line }. parseStatus maps undefined to { kind: 'malformed', content }.

Behaviour (R-004, R-005, R-006):

- Framing: content must end with '\n' and hold no other '\n'; otherwise malformed with
  the raw content. '' is malformed. A '\r' before the '\n' stays in the line.
- The line (content without its final '\n') splits on the first ' ' into verb and rest.
  Verbs are case-sensitive.
- FINISHED: rest must match URL. BLOCKED: rest splits on the first ': ' into phase and
  reason; phase must match PHASE and reason must be non-empty; the reason is kept as
  written (no trim, no length cap, whitespace-only accepted). YIELDED: rest splits on
  the first ' ' into runId and phase; both must match their regex.
- Never throws, no I/O.

### TDD steps

Test file skeleton (vitest `it.each` over object rows; `$input` in titles is fine):

    import { describe, expect, it } from 'vitest';
    import { parseStatus } from '../src/status.ts';

    describe('parseStatus', () => {
      it.each([
        { input: 'FINISHED http://x.test/a\n', expected: { kind: 'finished', url: 'http://x.test/a' } },
      ])('Given status content $input, When parsed, Then it reads as finished', ({ input, expected }) => {
        const sut = parseStatus;

        const result = sut(input);

        expect(result).toEqual(expected);
      });
    });

Unknown rows assert `{ kind: 'unknown', line: input.slice(0, -1) }`; malformed rows
assert `{ kind: 'malformed', content: input }`. Compute those expected objects in the
test from the input, as shown, so each row is a single string.

1. **RED 1 — framing, FINISHED, unknown.** Add these `it.each` groups:
   - finished: `FINISHED https://example.test/org/repo/pull/70\n` → url
     `https://example.test/org/repo/pull/70`; `FINISHED http://x.test/a\n` → url
     `http://x.test/a`; `FINISHED https://x.test/~!\n` → url `https://x.test/~!`
     (class bounds \x21 and \x7e).
   - unknown: `DONE https://x.test/a\n`, `finished https://x.test/a\n` (case-sensitive
     verb), `DONE\n`, `\n` (empty verb, line '').
   - malformed framing: `''`, `FINISHED https://x.test/a` (no final newline),
     `FINISHED https://x.test/a\nBLOCKED build: x\n` (two lines),
     `FINISHED https://x.test/a\n\n` (extra newline).
   - malformed FINISHED: `FINISHED\n`, `FINISHED \n`, `FINISHED https://\n`,
     `FINISHED ftp://x.test/a\n`, `FINISHED xhttps://x.test/a\n` (URL ^),
     `FINISHED https://x.test/a b\n` (URL $), `FINISHED https://x.test/é\n`,
     `FINISHED https://x.test/a\r\n`.

   Expected failure: the import fails — src/status.ts does not exist, so vitest reports
   "Failed to resolve import" / cannot find module for the whole file.
2. **GREEN 1.** Create src/status.ts with the full Status type, LINE_END, SPACE, URL_PATTERN,
   splitOnce, parseFinished, parseVerb (FINISHED case + default unknown) and
   parseStatus. Shape:

       export const parseStatus = (content: string): Status => {
         if (!isOneLine(content)) return { kind: 'malformed', content };
         const line = content.slice(0, -LINE_END.length);
         const [verb, rest] = splitOnce(line, SPACE);
         return parseVerb(verb, rest, line) ?? { kind: 'malformed', content };
       };

   isOneLine must reject '' explicitly: `content.endsWith(LINE_END) &&
   content.indexOf(LINE_END) === content.length - LINE_END.length` (the indexOf check
   alone returns true for '', since -1 === -1).
3. **RED 2 — BLOCKED.** Add:
   - blocked: `BLOCKED integrate: not merged feat/x\n` → phase `integrate`, reason
     `not merged feat/x`; `BLOCKED build-2: a: b\n` → phase `build-2`, reason `a: b`
     (only the first ': ' splits; '-' and digit in PHASE); `BLOCKED build: ` +
     `'😀'.repeat(241)` + `\n` → reason exactly the 241 emoji (no length cap);
     `BLOCKED build:  \n` → phase `build`, reason `' '` (whitespace-only reason is
     kept as written).
   - malformed BLOCKED: `BLOCKED\n`, `BLOCKED build\n`, `BLOCKED build:x\n`,
     `BLOCKED build: \n` (empty reason), `BLOCKED Build: x\n`, `BLOCKED 1build: x\n`,
     `BLOCKED bu_ild: x\n`, `BLOCKED xbuild_: x\n` (PHASE $), `BLOCKED : x\n`.

   Expected failure: every new row gets `{ kind: 'unknown', line: … }` — parseVerb has
   no BLOCKED case yet, so the default branch answers.
4. **GREEN 2.** Add REASON_SEPARATOR, PHASE_PATTERN, parseBlocked (splitOnce on ': ', return
   undefined unless PHASE_PATTERN matches and reason !== '') and the BLOCKED case.
5. **RED 3 — YIELDED.** Add:
   - yielded: `YIELDED r-1 build\n` → runId `r-1`, phase `build`;
     `YIELDED 0abc ship\n` → runId `0abc`, phase `ship` (RUN_ID may start with a digit).
   - malformed YIELDED: `YIELDED\n`, `YIELDED r-1\n`, `YIELDED r-1 \n`,
     `YIELDED r-1  build\n`, `YIELDED r-1 build x\n`, `YIELDED -r1 build\n`,
     `YIELDED R1 build\n`, `YIELDED r_1 build\n`, `YIELDED r1_ build\n` (RUN_ID $),
     `YIELDED r-1 1build\n`, `YIELDED r-1 build_\n`.

   Expected failure: every new row gets `{ kind: 'unknown', line: … }` — no YIELDED case.
6. **GREEN 3.** Add RUN_ID_PATTERN, parseYielded (splitOnce on ' ', both regexes) and the
   YIELDED case.
7. **REFACTOR.** Every function under 20 lines, nesting ≤ 1, no magic literal outside
   the named constants, no export beyond Status and parseStatus. Run
   `npx stryker run --mutate src/status.ts`; expect 100 % with no survivor. A survivor
   means a row is missing or an assertion is loose: add the row, do not weaken code.

### Gate

    npm run typecheck && npx biome check src/status.ts test/status.test.ts && npx vitest run test/status.test.ts
    npx stryker run --mutate src/status.ts

Then the phase gate `npm test` must be green too (coverage now applies to src/status.ts).

### Commit

    feat(status): parse craft's one-line status file

## Part 2 — run state dir

### Context

Files this part CREATES:

- `src/state-dir.ts` — exports `createStateDir` and `holdsStatus`. Imports
  lstatSync and mkdtempSync from node:fs, join from node:path.
- `test/state-dir.test.ts` — `describe('state dir')`.

Read-only references (plain text, do not edit): design doc docs/design/status-contract-run-state.md
sections "src/state-dir.ts", "Node behaviour" table, "Test strategy"; test/package-manifest.test.ts
for style. Part 1's files are unrelated; do not touch them.

Final module (R-007, R-008, R-009), the whole file:

    import { lstatSync, mkdtempSync } from 'node:fs';
    import { join } from 'node:path';

    const RUN_DIR_PREFIX = 'run-';
    const STATUS_FILE = 'status';

    export const createStateDir = (parent: string): string =>
      mkdtempSync(join(parent, RUN_DIR_PREFIX));

    export const holdsStatus = (stateDir: string): boolean =>
      lstatSync(join(stateDir, STATUS_FILE), { throwIfNoEntry: false }) !== undefined;

Pinned Node behaviour (v22): mkdtempSync gives `run-` plus 6 random characters, a new
empty directory, mode 0700; a missing parent throws ENOENT. lstatSync with
throwIfNoEntry false returns undefined when the entry or the directory is missing,
throws ENOTDIR when the directory path is a file, and returns a Stats for a dangling
symlink (statSync/existsSync would report it absent — that is why lstat). Nothing is
caught (R7 of the design: errors other than "no such entry" propagate).

Test fixture: a real temp parent per test, never the repo.

    let parent: string;
    beforeEach(() => { parent = mkdtempSync(join(tmpdir(), 'craftory-test-')); });
    afterEach(() => { rmSync(parent, { recursive: true, force: true }); });

Throw assertions: `expect(() => sut(x)).toThrow(expect.objectContaining({ code: 'ENOENT' }))`.

### TDD steps

1. **RED 1 — createStateDir.** Add:
   - Given a parent, When two runs each get a state dir, Then the paths differ, both
     have `dirname(path) === parent`, and `readdirSync(path)` of each is `[]`.
   - Given a parent, When one run gets a state dir, Then `basename(path)` matches
     `/^run-.{6}$/` (kills the prefix literal mutant).
   - Given a parent, When one run gets a state dir, Then `statSync(path).mode & 0o777`
     is `0o700` (name the mode constant, e.g. OWNER_ONLY_MODE).
   - Given a missing parent (`join(parent, 'missing')`), When a run gets a state dir,
     Then it throws with code ENOENT.

   Expected failure: the import fails — src/state-dir.ts does not exist.
2. **GREEN 1.** Create src/state-dir.ts with the imports used so far, RUN_DIR_PREFIX
   and createStateDir.
3. **RED 2 — holdsStatus.** Add:
   - Given a new state dir, When checked, Then `false`.
   - Given a state dir holding a `status` file (writeFileSync, any content), When
     checked, Then `true`.
   - Given a state dir whose `status` is a dangling symlink
     (`symlinkSync(join(dir, 'nowhere'), join(dir, 'status'))`), When checked, Then
     `true`.
   - Given a missing state dir (`join(parent, 'missing')`), When checked, Then `false`.
   - Given a path that is a file (writeFileSync under parent), When checked, Then it
     throws with code ENOTDIR (proves nothing is swallowed).

   Expected failure: holdsStatus is not exported yet — tsc reports the missing export
   and vitest fails each row with "sut is not a function" (the named import is
   undefined).
4. **GREEN 2.** Add STATUS_FILE, the lstatSync import and holdsStatus exactly as in
   Context.
5. **REFACTOR.** Nothing to extract; check named constants and that no try/catch
   exists. Run `npx stryker run --mutate src/state-dir.ts`; expect 100 %, no survivor.

### Gate

    npm run typecheck && npx biome check src/state-dir.ts test/state-dir.test.ts && npx vitest run test/state-dir.test.ts
    npx stryker run --mutate src/state-dir.ts

Then the phase gate `npm test` must be green, and a full `npx stryker run` (what CI
runs) must score at least 80; the spike scored 100.

### Commit

    feat(state-dir): create a run state dir and report a held status
