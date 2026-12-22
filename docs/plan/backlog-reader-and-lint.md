# Plan — backlog-reader-and-lint

> Source: design doc `docs/design/backlog-reader-and-lint.md` · Rulings `R-074, R-075, R-076, R-077, R-078, R-079, R-080`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, in order, in one working tree. Each part leaves `npm test` green.

```
Part 1  text → items, text → faults; BACKLOG.md states its syntax   3 files   168 tests
Part 2  fetch the remote's default branch, read a file of it        3 files   172 tests
Part 3  craftory backlog lint                                       2 files   177 tests

~/toy $ craftory backlog lint
  src/cli.ts                project registered at ~/toy → path, backlog      Part 3
    src/default-branch.ts   origin's HEAD ──► refs/craftory/default ──► text  Part 2
    src/backlog.ts          text ──► [{ line: 2, reason: 'unknown size: XL' }]  Part 1
  stdout                    BACKLOG.md:2: unknown size: XL                   Part 3
  exit                      1
```

Every block below was applied step by step in a throwaway copy (macOS, Node 22, git 2.56.1). Line
and branch coverage is 100 % after each part. Each RED reason is the one observed. A mutation run on
the end state leaves no survivor in the two new files.

Rules for every part:

- Do the steps in order. Run the test command at each RED and see the stated failure before you
  write the GREEN.
- Copy the code as written. A `ts` block is a whole new file. A `diff` block is against the tree as
  the previous step left it; `git apply` takes it as it is.
- At a RED the type check can fail too: a module or a member does not exist yet. The gate runs only
  at the end of the part.
- No backlog, ruling or probe number in code, comments or test titles. The ids in the fixtures
  (`F-1`, `T-001`) are made up.
- Test titles are Given/When/Then, bodies are Arrange/Act/Assert, the subject is `sut`.
- No suppression comment. Biome formats: 2 spaces, single quotes, 80 columns.
- Tests use real git on repositories in a temp directory. No network, no real `claude`, no real
  home. Do not run `craftory.ts` by hand: it would use your real home.
- In git commands, write literal paths, never shell variables: a hook refuses them. Stage the
  part's files by name. The commit is one line, with no body and no trailer.
- The package is private, with no barrel, no API report and no README. Every new export is
  internal: no surface gate to pay, save the usage text in Part 3.

## Decision candidates

| # | Choice | Options | Recommendation | Why |
|---|---|---|---|---|
| P1 | What `readItems` gives for an item line whose id an earlier line holds | (a) Both items · (b) The first only | (a), built below | The design says two things: R1, each item line gives an item; and "`readItems` leaves out a faulty item line", while a duplicate is in its fault table. (a) is less code, and `findFaults` names the duplicate. No test holds it, so (b) stays a small change |

## Part 1 — The backlog reader and its faults

### Context

Three files:

- `src/backlog.ts` (new). Exports the types `Item` and `Fault`, and two pure queries on the text:
  `readItems(text: string): readonly Item[]` and `findFaults(text: string): readonly Fault[]`.
  Neither throws. All internal. `findFaults` is used by Part 3. `readItems` has only its tests as
  users for now: the next items need it. No tool here refuses an unused export.
- `test/backlog.test.ts` (new). Its helper `textOf(...lines)` joins lines with a line end.
- `BACKLOG.md`: only the section "How to read this file". No item line changes; do not tick one.

What the code must hold:

- An item line is `- [ ] **<id>** <title>`, `[x]` when done. An id starts with a letter, a digit or
  `_`, then holds letters, digits, `_`, `-`.
- The title is the rest of the line. craft's suffix stays in it, in its two shapes:
  ` — [design](…)` and ` ([design](…))`.
- A field is an indented `- <name>: <value>` line, for `size`, `deps`, `engine` and `Evidence`
  (`doneCheck`). It belongs to the nearest checkbox line above, faulty or not. The last one counts.
- `deps` absent and `deps: none` both give `[]`.
- Five faults, in line order: `not an item line: <the line>`, `duplicate id: <id>`,
  `unknown dependency: <id>`, `unknown size: <value>`, `unknown engine: <value>`. `line` counts
  from 1. Fields under a faulty item line are checked too.
- Every other line is prose. A misspelt field name is prose.

Two details of the code. The open and the ticked checkbox have the same length, so one prefix cuts
the title for both. The four field patterns come from one function, where the design shows one
pattern with four names: same lines read, and no capture group to check for `undefined`.

### TDD steps

Test command for this part: `npx vitest run test/backlog.test.ts`.

**RED 1 — item lines.** New file `test/backlog.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { readItems } from '../src/backlog.ts';

const textOf = (...lines: readonly string[]): string => lines.join('\n');

describe('readItems', () => {
  it('Given an open item among prose, When the backlog is read, Then its id and title are given and it is not done', () => {
    // Arrange
    const sut = readItems;
    const text = textOf('# Backlog', '', '- [ ] **F-7** Count the words');

    // Act
    const items = sut(text);

    // Assert
    expect(items).toMatchObject([
      { id: 'F-7', done: false, title: 'Count the words' },
    ]);
  });

  it.each(['Reverse — [design](docs/x.md)', 'Reverse ([design](docs/x.md))'])(
    'Given a ticked item titled %s, When the backlog is read, Then it is done and its title is whole',
    (title) => {
      // Arrange
      const sut = readItems;

      // Act
      const items = sut(textOf(`- [x] **T-001** ${title}`));

      // Assert
      expect(items).toMatchObject([{ id: 'T-001', done: true, title }]);
    },
  );
});
```

The file fails to load: `Cannot find module '../src/backlog.ts'`.

**GREEN 1.** New file `src/backlog.ts`. 3 passed.

```ts
export type Item = {
  readonly id: string;
  readonly done: boolean;
  readonly title: string;
};

const LINE_END = '\n';
const TICKED = '- [x]';
const ITEM = /^- \[[ x]\] \*\*(\w[\w-]*)\*\* .+$/;

const idOf = (line: string): string | undefined => ITEM.exec(line)?.[1];

const itemFrom = (id: string, line: string): Item => ({
  id,
  done: line.startsWith(TICKED),
  title: line.slice(`${TICKED} **${id}** `.length),
});

export const readItems = (text: string): readonly Item[] =>
  text.split(LINE_END).flatMap((line) => {
    const id = idOf(line);
    return id === undefined ? [] : [itemFrom(id, line)];
  });
```

**RED 2 — fields.**

```diff
diff --git a/test/backlog.test.ts b/test/backlog.test.ts
index 8ec098d..b3f5230 100644
--- a/test/backlog.test.ts
+++ b/test/backlog.test.ts
@@ -31,4 +31,71 @@ describe('readItems', () => {
       expect(items).toMatchObject([{ id: 'T-001', done: true, title }]);
     },
   );
+
+  it('Given an item with every field and one with none, When the backlog is read, Then each has its own', () => {
+    // Arrange
+    const sut = readItems;
+    const text = textOf(
+      '- [ ] **F-1** All',
+      '  - covers: BKL-1',
+      '  - size: M',
+      '  - deps: F-2',
+      '  - engine: craft',
+      '  - Evidence: tests: each one passes',
+      '- [ ] **F-2** None',
+      '',
+      '- [ ] **F-3** Another',
+      '  - size: S',
+    );
+
+    // Act
+    const [all, none] = sut(text);
+
+    // Assert
+    expect(all).toEqual({
+      id: 'F-1',
+      done: false,
+      title: 'All',
+      deps: ['F-2'],
+      size: 'M',
+      engine: 'craft',
+      doneCheck: 'tests: each one passes',
+    });
+    expect(none).toEqual({ id: 'F-2', done: false, title: 'None', deps: [] });
+  });
+
+  it.each([
+    ['none', []],
+    ['F-2, F-3', ['F-2', 'F-3']],
+  ])(
+    'Given the dependencies %s, When the backlog is read, Then they are %j',
+    (value, deps) => {
+      // Arrange
+      const sut = readItems;
+
+      // Act
+      const [item] = sut(textOf('- [ ] **F-1** First', `  - deps: ${value}`));
+
+      // Assert
+      expect(item?.deps).toEqual(deps);
+    },
+  );
+
+  it('Given fields written twice, When the backlog is read, Then the last ones count', () => {
+    // Arrange
+    const sut = readItems;
+    const text = textOf(
+      '- [ ] **F-1** First',
+      '  - size: S',
+      '  - deps: F-2',
+      '  - size: L',
+      '  - deps: F-3',
+    );
+
+    // Act
+    const items = sut(text);
+
+    // Assert
+    expect(items).toMatchObject([{ size: 'L', deps: ['F-3'] }]);
+  });
 });
```

Four tests fail, 3 pass. `readItems` gives no field yet:

- "Given an item with every field and one with none, …": `expected { Object (id, done, ...) } to
  deeply equal { id: 'F-1', done: false, …(5) }`.
- "Given the dependencies none, …" and "Given the dependencies F-2, F-3, …": `expected undefined to
  deeply equal …`.
- "Given fields written twice, …": the item has neither `size` nor `deps`.

**GREEN 2.** 7 passed. The fields of an item stop at the next item line.

```diff
diff --git a/src/backlog.ts b/src/backlog.ts
index 3284d69..d03c5a9 100644
--- a/src/backlog.ts
+++ b/src/backlog.ts
@@ -2,22 +2,66 @@ export type Item = {
   readonly id: string;
   readonly done: boolean;
   readonly title: string;
+  readonly deps: readonly string[];
+  readonly size?: string | undefined;
+  readonly engine?: string | undefined;
+  readonly doneCheck?: string | undefined;
 };
 
 const LINE_END = '\n';
 const TICKED = '- [x]';
 const ITEM = /^- \[[ x]\] \*\*(\w[\w-]*)\*\* .+$/;
 
+const fieldNamed = (name: string): RegExp =>
+  new RegExp(`^\\s+- ${name}:\\s*(.*)`);
+
+const SIZE = fieldNamed('size');
+const DEPS = fieldNamed('deps');
+const ENGINE = fieldNamed('engine');
+const DONE_CHECK = fieldNamed('Evidence');
+const NO_DEPENDENCY = 'none';
+const DEPENDENCY_SEPARATOR = ',';
+
 const idOf = (line: string): string | undefined => ITEM.exec(line)?.[1];
 
-const itemFrom = (id: string, line: string): Item => ({
+const valuesOf = (field: RegExp, lines: readonly string[]): readonly string[] =>
+  lines
+    .map((line) => field.exec(line)?.[1])
+    .filter((value) => value !== undefined);
+
+const dependenciesIn = (value: string): readonly string[] =>
+  value === NO_DEPENDENCY
+    ? []
+    : value.split(DEPENDENCY_SEPARATOR).map((id) => id.trim());
+
+const itemFrom = (
+  id: string,
+  line: string,
+  fields: readonly string[],
+): Item => ({
   id,
   done: line.startsWith(TICKED),
   title: line.slice(`${TICKED} **${id}** `.length),
+  deps: valuesOf(DEPS, fields).slice(-1).flatMap(dependenciesIn),
+  size: valuesOf(SIZE, fields).at(-1),
+  engine: valuesOf(ENGINE, fields).at(-1),
+  doneCheck: valuesOf(DONE_CHECK, fields).at(-1),
 });
 
-export const readItems = (text: string): readonly Item[] =>
-  text.split(LINE_END).flatMap((line) => {
+const fieldsUnder = (
+  lines: readonly string[],
+  index: number,
+): readonly string[] => {
+  const below = lines.slice(index + 1);
+  const next = below.findIndex((line) => ITEM.test(line));
+  return next === -1 ? below : below.slice(0, next);
+};
+
+export const readItems = (text: string): readonly Item[] => {
+  const lines = text.split(LINE_END);
+  return lines.flatMap((line, index) => {
     const id = idOf(line);
-    return id === undefined ? [] : [itemFrom(id, line)];
+    if (id === undefined) return [];
+    return [itemFrom(id, line, fieldsUnder(lines, index))];
   });
+};
```

**RED 3 — a faulty item line keeps its own fields.**

```diff
diff --git a/test/backlog.test.ts b/test/backlog.test.ts
index b3f5230..940be8b 100644
--- a/test/backlog.test.ts
+++ b/test/backlog.test.ts
@@ -98,4 +98,21 @@ describe('readItems', () => {
     // Assert
     expect(items).toMatchObject([{ size: 'L', deps: ['F-3'] }]);
   });
+
+  it('Given a faulty item line with fields, When the backlog is read, Then they do not reach the item before it', () => {
+    // Arrange
+    const sut = readItems;
+    const text = textOf(
+      '- [ ] **F-1** First',
+      '  - size: S',
+      '- [ ] F-2 No bold id',
+      '  - size: L',
+    );
+
+    // Act
+    const items = sut(text);
+
+    // Assert
+    expect(items).toMatchObject([{ id: 'F-1', size: 'S' }]);
+  });
 });
```

One test fails, 7 pass: "Given a faulty item line with fields, …". The faulty line does not stop the
search, so F-1 gets the size `L` instead of `S`.

**GREEN 3.** 8 passed. Any checkbox line stops the search.

```diff
diff --git a/src/backlog.ts b/src/backlog.ts
index d03c5a9..6fa00a4 100644
--- a/src/backlog.ts
+++ b/src/backlog.ts
@@ -10,6 +10,7 @@ export type Item = {
 
 const LINE_END = '\n';
 const TICKED = '- [x]';
+const CHECKBOX = /^\s*- \[.?\]/;
 const ITEM = /^- \[[ x]\] \*\*(\w[\w-]*)\*\* .+$/;
 
 const fieldNamed = (name: string): RegExp =>
@@ -53,7 +54,7 @@ const fieldsUnder = (
   index: number,
 ): readonly string[] => {
   const below = lines.slice(index + 1);
-  const next = below.findIndex((line) => ITEM.test(line));
+  const next = below.findIndex((line) => CHECKBOX.test(line));
   return next === -1 ? below : below.slice(0, next);
 };
 
```

**RED 4 — the faults.** One fixture, whole list asserted: a sound line that is named fails too.

```diff
diff --git a/test/backlog.test.ts b/test/backlog.test.ts
index 940be8b..c2a3000 100644
--- a/test/backlog.test.ts
+++ b/test/backlog.test.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from 'vitest';
-import { readItems } from '../src/backlog.ts';
+import { findFaults, readItems } from '../src/backlog.ts';
 
 const textOf = (...lines: readonly string[]): string => lines.join('\n');
 
@@ -116,3 +116,69 @@ describe('readItems', () => {
     expect(items).toMatchObject([{ id: 'F-1', size: 'S' }]);
   });
 });
+
+describe('findFaults', () => {
+  it('Given faulty lines among sound ones, When the faults are sought, Then each faulty line is named and no other', () => {
+    // Arrange
+    const sut = findFaults;
+    const text = textOf(
+      '# Backlog',
+      '- An item is one line: `- [ ] **<id>** <title>`',
+      '- [link](docs/x.md)',
+      '- [ ] **F-1** Sound',
+      '  - covers: anything',
+      '  - size: S',
+      '  - deps: none',
+      '  - engine: craft',
+      '  - Not here: - size: XL - deps: F-98 - engine: Craft',
+      '- [x] **F-2** Sound too ([design](docs/x.md))',
+      '  - size: M',
+      '  - deps: F-1, F-20',
+      '  - engine: plain',
+      '- [ ] F-3 No bold id',
+      '- [ ] **F-4**',
+      '- [X] **F-5** Capital',
+      '- [~] **F-6** Tilde',
+      '- [] **F-7** Empty',
+      '  - [ ] **F-8** Indented',
+      '- [ ] **F 9** Space in the id',
+      '- [ ] **-10** Dash first',
+      '- [ ] **F-11** Windows line end\r',
+      '- [ ] **F-1** Again',
+      '  - size: XL',
+      '  - deps: F-98, F-1, F-99',
+      '  - engine: Craft',
+      '- [ ] **F-20** Lower in the file',
+      '  - size: L',
+      '  - deps: F-1 F-2',
+      '- [ ] **F-21** Empty dependencies',
+      '  - deps:',
+    );
+
+    // Act
+    const faults = sut(text);
+
+    // Assert
+    expect(faults).toEqual([
+      { line: 14, reason: 'not an item line: - [ ] F-3 No bold id' },
+      { line: 15, reason: 'not an item line: - [ ] **F-4**' },
+      { line: 16, reason: 'not an item line: - [X] **F-5** Capital' },
+      { line: 17, reason: 'not an item line: - [~] **F-6** Tilde' },
+      { line: 18, reason: 'not an item line: - [] **F-7** Empty' },
+      { line: 19, reason: 'not an item line:   - [ ] **F-8** Indented' },
+      { line: 20, reason: 'not an item line: - [ ] **F 9** Space in the id' },
+      { line: 21, reason: 'not an item line: - [ ] **-10** Dash first' },
+      {
+        line: 22,
+        reason: 'not an item line: - [ ] **F-11** Windows line end\r',
+      },
+      { line: 23, reason: 'duplicate id: F-1' },
+      { line: 24, reason: 'unknown size: XL' },
+      { line: 25, reason: 'unknown dependency: F-98' },
+      { line: 25, reason: 'unknown dependency: F-99' },
+      { line: 26, reason: 'unknown engine: Craft' },
+      { line: 29, reason: 'unknown dependency: F-1 F-2' },
+      { line: 31, reason: 'unknown dependency: ' },
+    ]);
+  });
+});
```

One test fails, 8 pass: `TypeError: sut is not a function`. `findFaults` does not exist.

**GREEN 4.** 9 passed.

```diff
diff --git a/src/backlog.ts b/src/backlog.ts
index 6fa00a4..d23ab5e 100644
--- a/src/backlog.ts
+++ b/src/backlog.ts
@@ -8,6 +8,8 @@ export type Item = {
   readonly doneCheck?: string | undefined;
 };
 
+export type Fault = { readonly line: number; readonly reason: string };
+
 const LINE_END = '\n';
 const TICKED = '- [x]';
 const CHECKBOX = /^\s*- \[.?\]/;
@@ -22,6 +24,8 @@ const ENGINE = fieldNamed('engine');
 const DONE_CHECK = fieldNamed('Evidence');
 const NO_DEPENDENCY = 'none';
 const DEPENDENCY_SEPARATOR = ',';
+const SIZES = ['S', 'M', 'L'];
+const ENGINES = ['craft', 'plain'];
 
 const idOf = (line: string): string | undefined => ITEM.exec(line)?.[1];
 
@@ -66,3 +70,41 @@ export const readItems = (text: string): readonly Item[] => {
     return [itemFrom(id, line, fieldsUnder(lines, index))];
   });
 };
+
+const lineReasons = (
+  line: string,
+  earlier: readonly (string | undefined)[],
+): readonly string[] => {
+  const id = idOf(line);
+  if (id !== undefined)
+    return earlier.includes(id) ? [`duplicate id: ${id}`] : [];
+  return CHECKBOX.test(line) ? [`not an item line: ${line}`] : [];
+};
+
+const unknown = (
+  kind: string,
+  values: readonly string[],
+  known: readonly (string | undefined)[],
+): readonly string[] =>
+  values
+    .filter((value) => !known.includes(value))
+    .map((value) => `unknown ${kind}: ${value}`);
+
+const fieldReasons = (
+  line: string,
+  ids: readonly (string | undefined)[],
+): readonly string[] => [
+  ...unknown('dependency', valuesOf(DEPS, [line]).flatMap(dependenciesIn), ids),
+  ...unknown('size', valuesOf(SIZE, [line]), SIZES),
+  ...unknown('engine', valuesOf(ENGINE, [line]), ENGINES),
+];
+
+export const findFaults = (text: string): readonly Fault[] => {
+  const lines = text.split(LINE_END);
+  const ids = lines.map(idOf);
+  return lines.flatMap((line, index) =>
+    [...lineReasons(line, ids.slice(0, index)), ...fieldReasons(line, ids)].map(
+      (reason) => ({ line: index + 1, reason }),
+    ),
+  );
+};
```

**GUARD 5 — this repository's backlog.** It passes at once: the file already follows the syntax.
The same diff writes that syntax in `BACKLOG.md`, and the test then guards the new text too.

```diff
diff --git a/BACKLOG.md b/BACKLOG.md
index 271737b..abfaf11 100644
--- a/BACKLOG.md
+++ b/BACKLOG.md
@@ -30,7 +30,9 @@
 ## How to read this file
 
 - An item is one line: `- [ ] **<id>** <title>`. craft ticks that line and nothing else.
-- Under it: `covers` (PRD requirement ids and hand-off rows), `size` (S, M or L), `deps`, `engine` (craft or plain), then the brief: what is delivered, the evidence that shows it done, and what is left to a later item.
+- Every list line that opens with a checkbox is read as an item, M5 to M12 included. An id holds letters, digits, `_` and `-`, does not start with `-`, and is used once.
+- Under it, one indented line each: `covers` (PRD requirement ids and hand-off rows), `size` (`S`, `M` or `L`), `deps` (`none`, or the ids of items of this file, separated by commas), `engine` (`craft` or `plain`), then the brief: what is delivered, the evidence that shows it done, and what is left to a later item.
+- `craftory backlog lint` reads the id, the checkbox, the title, `size`, `deps`, `engine` and `Evidence`, which is the done-check. Each field may be left out. Every other line is prose.
 - `F-nnn` is an item: one run, one PR. `PBn` is a probe of PRD §12: plain work, its record lands by PR. `Mn` is a parked milestone.
 - A probe heads its milestone. An item that needs its result names it in `deps`. An item with no probe in its `deps` can start before the probe ends: F-001 is the first craft run.
 - A clause that needs a later milestone lands with that one (PRD §13). Until then craftory journals the event and prints it on the CLI. The brief names it under "Not here".
diff --git a/test/backlog.test.ts b/test/backlog.test.ts
index c2a3000..5052f74 100644
--- a/test/backlog.test.ts
+++ b/test/backlog.test.ts
@@ -1,6 +1,10 @@
+import { readFileSync } from 'node:fs';
+import { join } from 'node:path';
 import { describe, expect, it } from 'vitest';
 import { findFaults, readItems } from '../src/backlog.ts';
 
+const OWN_BACKLOG = join(import.meta.dirname, '..', 'BACKLOG.md');
+
 const textOf = (...lines: readonly string[]): string => lines.join('\n');
 
 describe('readItems', () => {
@@ -181,4 +185,17 @@ describe('findFaults', () => {
       { line: 31, reason: 'unknown dependency: ' },
     ]);
   });
+
+  it('Given the backlog of this repository, When the faults are sought, Then it has items and no fault', () => {
+    // Arrange
+    const sut = findFaults;
+    const text = readFileSync(OWN_BACKLOG, 'utf8');
+
+    // Act
+    const faults = sut(text);
+
+    // Assert
+    expect(faults).toEqual([]);
+    expect(readItems(text)).not.toEqual([]);
+  });
 });
```

10 passed.

**REFACTOR.** None.

### Gate

`npm test` (168 tests).

### Commit

`feat: read the items of a backlog and name its faulty lines`

## Part 2 — A file of the remote's default branch

### Context

Three files:

- `src/default-branch.ts` (new). Two internal exports, used by Part 3: the command
  `fetchDefaultBranch(checkout: string): void` and the query
  `readFromDefaultBranch(checkout: string, file: string): string`.
- `test/git.ts` (new), a helper shared with Part 3, beside the existing helpers test/claude.ts and
  test/session.ts. It holds no test: vitest runs `*.test.ts` only.
  - `git(directory, ...args): string` runs git with its own `user.name`, `user.email` and
    `commit.gpgsign=false`. CI has no identity, and a developer's settings must not matter. It pipes
    stderr, so the tests stay quiet.
  - `remoteIn(root): string` is the path of the bare remote, `<root>/remote.git`.
  - `createAuthor(root, branch): string` makes that bare remote, with `branch` as its default
    branch, and a repository `<root>/author` that pushes to it. It returns the author's path.
  - `commitFile(directory, file, text): void` writes and commits.
  - `publish(author, file, text): void` does the same, then pushes the current branch.
- `test/default-branch.test.ts` (new).

```
<root>/author ──push──► <root>/remote.git ──clone──► <root>/toy   the checkout under test
                          trunk  'first'   default     unpushed commit, dirty file
                          main   'side'    not default
```

What the code must hold:

- It runs `git` from the PATH, in the checkout, with `execFileSync`. The remote is `origin`.
- The fetch is `git fetch --quiet --no-tags --no-write-fetch-head origin
  +HEAD:refs/craftory/default`. The read is `git cat-file blob refs/craftory/default:<file>`.
- It moves no file, no index, no branch, no remote-tracking branch, no tag and no `FETCH_HEAD`.
- git's own error is thrown as is. After a failed fetch the ref still holds the older text, so the
  throw is what stops a stale read. Catch nothing.

### TDD steps

Test command for this part: `npx vitest run test/default-branch.test.ts`.

**RED 1 — the pushed text is read.** New file `test/git.ts`:

```ts
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OWN_SETTINGS = [
  ...['-c', 'user.name=Test', '-c', 'user.email=test@example.com'],
  ...['-c', 'commit.gpgsign=false'],
];

export const git = (directory: string, ...args: readonly string[]): string =>
  execFileSync('git', [...OWN_SETTINGS, ...args], {
    cwd: directory,
    encoding: 'utf8',
    stdio: 'pipe',
  });

export const remoteIn = (root: string): string => join(root, 'remote.git');

export const createAuthor = (root: string, branch: string): string => {
  const author = join(root, 'author');
  const initialBranch = `--initial-branch=${branch}`;
  git(root, 'init', '--bare', initialBranch, remoteIn(root));
  git(root, 'init', initialBranch, author);
  git(author, 'remote', 'add', 'origin', remoteIn(root));
  return author;
};

export const commitFile = (
  directory: string,
  file: string,
  text: string,
): void => {
  writeFileSync(join(directory, file), text);
  git(directory, 'add', file);
  git(directory, 'commit', '--message', `write ${file}`);
};

export const publish = (author: string, file: string, text: string): void => {
  commitFile(author, file, text);
  git(author, 'push', 'origin', 'HEAD');
};
```

New file `test/default-branch.test.ts`. The remote's default branch is `trunk`, and its `main` holds
another text: a reader that assumes `main` fails.

```ts
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  fetchDefaultBranch,
  readFromDefaultBranch,
} from '../src/default-branch.ts';
import { commitFile, createAuthor, git, publish, remoteIn } from './git.ts';

const FILE = 'BACKLOG.md';

describe('the default branch of the remote', () => {
  let root: string;
  let author: string;
  let checkout: string;

  const fetchAndRead = (): string => {
    fetchDefaultBranch(checkout);
    return readFromDefaultBranch(checkout, FILE);
  };

  const diverge = (): void => {
    commitFile(checkout, FILE, 'unpushed\n');
    writeFileSync(join(checkout, FILE), 'dirty\n');
    publish(author, FILE, 'pushed\n');
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    author = createAuthor(root, 'trunk');
    commitFile(author, FILE, 'side\n');
    git(author, 'push', 'origin', 'HEAD:refs/heads/main');
    publish(author, FILE, 'first\n');
    checkout = join(root, 'toy');
    git(root, 'clone', remoteIn(root), checkout);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('Given a stale checkout with an unpushed commit and a dirty file, When the default branch is fetched, Then the pushed text is read', () => {
    // Arrange
    const sut = fetchAndRead;
    diverge();

    // Act
    const text = sut();

    // Assert
    expect(text).toBe('pushed\n');
  });
});
```

The file fails to load: `Cannot find module '../src/default-branch.ts'`.

**GREEN 1.** New file `src/default-branch.ts`. 1 passed.

```ts
import { execFileSync } from 'node:child_process';

const DEFAULT_BRANCH = 'refs/craftory/default';

const git = (checkout: string, args: readonly string[]): string =>
  execFileSync('git', args, { cwd: checkout, encoding: 'utf8' });

export const fetchDefaultBranch = (checkout: string): void => {
  git(checkout, ['fetch', '--quiet', 'origin', `HEAD:${DEFAULT_BRANCH}`]);
};

export const readFromDefaultBranch = (checkout: string, file: string): string =>
  git(checkout, ['cat-file', 'blob', `${DEFAULT_BRANCH}:${file}`]);
```

**RED 2 — the checkout is left as it is.**

```diff
diff --git a/test/default-branch.test.ts b/test/default-branch.test.ts
index 619200e..f61ffe1 100644
--- a/test/default-branch.test.ts
+++ b/test/default-branch.test.ts
@@ -1,4 +1,11 @@
-import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
+import {
+  existsSync,
+  mkdtempSync,
+  readFileSync,
+  realpathSync,
+  rmSync,
+  writeFileSync,
+} from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it } from 'vitest';
@@ -20,6 +27,9 @@ describe('the default branch of the remote', () => {
     return readFromDefaultBranch(checkout, FILE);
   };
 
+  const refs = (): string =>
+    git(checkout, 'for-each-ref', 'refs/heads', 'refs/remotes', 'refs/tags');
+
   const diverge = (): void => {
     commitFile(checkout, FILE, 'unpushed\n');
     writeFileSync(join(checkout, FILE), 'dirty\n');
@@ -51,4 +61,23 @@ describe('the default branch of the remote', () => {
     // Assert
     expect(text).toBe('pushed\n');
   });
+
+  it('Given a dirty checkout and a new tag on the remote, When the default branch is fetched, Then the checkout keeps its refs, its index and its files', () => {
+    // Arrange
+    const sut = fetchDefaultBranch;
+    diverge();
+    git(author, 'tag', 'v1');
+    git(author, 'push', 'origin', 'v1');
+    const refsBefore = refs();
+    const statusBefore = git(checkout, 'status', '--porcelain');
+
+    // Act
+    sut(checkout);
+
+    // Assert
+    expect(refs()).toBe(refsBefore);
+    expect(git(checkout, 'status', '--porcelain')).toBe(statusBefore);
+    expect(readFileSync(join(checkout, FILE), 'utf8')).toBe('dirty\n');
+    expect(existsSync(join(checkout, '.git', 'FETCH_HEAD'))).toBe(false);
+  });
 });
```

One test fails, 1 passes: "Given a dirty checkout and a new tag on the remote, …". The refs after the
fetch hold one more line, `refs/tags/v1`: git follows tags by default. The `FETCH_HEAD` line would
fail next.

**GREEN 2.** 2 passed.

```diff
diff --git a/src/default-branch.ts b/src/default-branch.ts
index 33b541a..12204a2 100644
--- a/src/default-branch.ts
+++ b/src/default-branch.ts
@@ -6,7 +6,14 @@ const git = (checkout: string, args: readonly string[]): string =>
   execFileSync('git', args, { cwd: checkout, encoding: 'utf8' });
 
 export const fetchDefaultBranch = (checkout: string): void => {
-  git(checkout, ['fetch', '--quiet', 'origin', `HEAD:${DEFAULT_BRANCH}`]);
+  git(checkout, [
+    'fetch',
+    '--quiet',
+    '--no-tags',
+    '--no-write-fetch-head',
+    'origin',
+    `HEAD:${DEFAULT_BRANCH}`,
+  ]);
 };
 
 export const readFromDefaultBranch = (checkout: string, file: string): string =>
```

**RED 3 — a force-push.**

```diff
diff --git a/test/default-branch.test.ts b/test/default-branch.test.ts
index f61ffe1..a308991 100644
--- a/test/default-branch.test.ts
+++ b/test/default-branch.test.ts
@@ -80,4 +80,19 @@ describe('the default branch of the remote', () => {
     expect(readFileSync(join(checkout, FILE), 'utf8')).toBe('dirty\n');
     expect(existsSync(join(checkout, '.git', 'FETCH_HEAD'))).toBe(false);
   });
+
+  it('Given a pushed commit replaced by a force-push, When the default branch is fetched again, Then the new text is read', () => {
+    // Arrange
+    const sut = fetchAndRead;
+    sut();
+    git(author, 'reset', '--hard', 'HEAD~1');
+    commitFile(author, FILE, 'replaced\n');
+    git(author, 'push', '--force', 'origin', 'HEAD');
+
+    // Act
+    const text = sut();
+
+    // Assert
+    expect(text).toBe('replaced\n');
+  });
 });
```

One test fails, 2 pass: "Given a pushed commit replaced by a force-push, …". The error is
`Command failed: git fetch … HEAD:refs/craftory/default`: git refuses a move that is not a
fast-forward.

**GREEN 3.** 3 passed.

```diff
diff --git a/src/default-branch.ts b/src/default-branch.ts
index 12204a2..1b395a2 100644
--- a/src/default-branch.ts
+++ b/src/default-branch.ts
@@ -12,7 +12,7 @@ export const fetchDefaultBranch = (checkout: string): void => {
     '--no-tags',
     '--no-write-fetch-head',
     'origin',
-    `HEAD:${DEFAULT_BRANCH}`,
+    `+HEAD:${DEFAULT_BRANCH}`,
   ]);
 };
 
```

**GUARD 4 — a failed fetch throws.** It passes at once: `execFileSync` throws when git exits with
another code than 0. git prints its `fatal:` lines in the test output; that is expected.

```diff
diff --git a/test/default-branch.test.ts b/test/default-branch.test.ts
index a308991..fc05226 100644
--- a/test/default-branch.test.ts
+++ b/test/default-branch.test.ts
@@ -95,4 +95,14 @@ describe('the default branch of the remote', () => {
     // Assert
     expect(text).toBe('replaced\n');
   });
+
+  it('Given a remote that is gone after a first fetch, When the default branch is fetched again, Then it throws', () => {
+    // Arrange
+    const sut = fetchDefaultBranch;
+    sut(checkout);
+    rmSync(remoteIn(root), { recursive: true });
+
+    // Act / Assert
+    expect(() => sut(checkout)).toThrow('Command failed: git fetch');
+  });
 });
```

4 passed.

**REFACTOR.** None.

### Gate

`npm test` (172 tests).

### Commit

`feat: read a file from the default branch of the remote`

## Part 3 — `craftory backlog lint`

### Context

Two files:

- `src/cli.ts`: the private command `lintBacklog({ path, backlog }: Project): void`, one more branch
  in `craftory(invocation: Invocation): Promise<void>`, one more line in `USAGE`. The existing
  private `projectAt(home, directory): Project` gives the project registered at the current
  directory, or throws `no project is registered at <directory>`.
- `test/cli.test.ts`: a new `describe('backlog lint')` between `describe('start')` and the
  `it.each` on the usage; three more rows and a stricter match in that `it.each`.

Already there, to use as they are:

- From src/backlog.ts: `findFaults(text): readonly { line, reason }[]`.
- From src/default-branch.ts: `fetchDefaultBranch(checkout)`, `readFromDefaultBranch(checkout, file)`.
- From test/git.ts: `createAuthor`, `git`, `publish`, `remoteIn`.
- In `test/cli.test.ts`: `invoke(...args)` runs `craftory` in `checkout` with the home under `root`;
  `print` is the spy on `console.log`. `init` prints too, so the tests clear the spy after it.

What the code must hold:

- The file's path is the `backlog` of the registered project, not a constant and not the manifest.
- One line per fault on stdout, `<file>:<line>: <reason>`, then a thrown error. The existing test
  "Given a directory that is not registered, When the entry starts an item, Then the command exits
  1" holds that a thrown error makes the command exit 1.
- With no fault nothing is printed and the promise resolves.
- `backlog` with anything but the one word `lint` throws the usage.

The usage text is the only surface to update. `craftory.ts` and `package.json` do not change.

### TDD steps

Test command for this part: `npx vitest run test/cli.test.ts`.

**RED 1 — the lint of the remote's file.** The checkout holds a sound file that is not pushed.

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index e155d06..ff00cb0 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -5,6 +5,7 @@ import {
   readdirSync,
   realpathSync,
   rmSync,
+  writeFileSync,
 } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
@@ -13,6 +14,7 @@ import { craftory } from '../src/cli.ts';
 import { readJournal } from '../src/journal.ts';
 import { readProjects } from '../src/registry.ts';
 import { calls, stubClaude } from './claude.ts';
+import { createAuthor, git, publish, remoteIn } from './git.ts';
 
 const ENTRY = join(import.meta.dirname, '..', 'craftory.ts');
 const ENTRY_TIMEOUT_MS = 4000;
@@ -166,6 +168,49 @@ describe('craftory', () => {
     });
   });
 
+  describe('backlog lint', () => {
+    const publishBacklog = (file: string, text: string): void => {
+      publish(createAuthor(root, 'main'), file, text);
+      git(checkout, 'init');
+      git(checkout, 'remote', 'add', 'origin', remoteIn(root));
+    };
+
+    it('Given a faulty backlog on the remote and a sound one in the checkout, When it is linted, Then each faulty line is printed and it throws', async () => {
+      // Arrange
+      const sut = invoke;
+      publishBacklog(
+        'TODO.md',
+        '- [ ] No id\n- [ ] **F-1** One\n  - size: XL\n',
+      );
+      writeFileSync(join(checkout, 'TODO.md'), '- [ ] **F-1** One\n');
+      await sut('init', '--backlog', 'TODO.md');
+      print.mockClear();
+
+      // Act / Assert
+      await expect(sut('backlog', 'lint')).rejects.toThrow(
+        'TODO.md has faulty lines',
+      );
+      expect(print.mock.calls).toEqual([
+        ['TODO.md:1: not an item line: - [ ] No id'],
+        ['TODO.md:3: unknown size: XL'],
+      ]);
+    });
+
+    it('Given a sound backlog on the remote, When it is linted, Then nothing is printed', async () => {
+      // Arrange
+      const sut = invoke;
+      publishBacklog('BACKLOG.md', '- [ ] **F-1** One\n');
+      await sut('init');
+      print.mockClear();
+
+      // Act
+      await sut('backlog', 'lint');
+
+      // Assert
+      expect(print).not.toHaveBeenCalled();
+    });
+  });
+
   it.each([
     [[]],
     [['begin', 'T-001']],
```

Two tests fail, 15 pass. Both get the usage error: `craftory` knows no `backlog` command.

**GREEN 1.** 17 passed.

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 7bb01ef..2477d29 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -1,5 +1,7 @@
 import { basename, join, resolve } from 'node:path';
 import { parseArgs } from 'node:util';
+import { findFaults } from './backlog.ts';
+import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { init, linesToCommit } from './init.ts';
 import { type Project, readProjects } from './registry.ts';
 import { start } from './start.ts';
@@ -12,6 +14,8 @@ export type Invocation = {
 };
 
 const HOME_DIRECTORY = '.craftory';
+const BACKLOG_LINT = 'backlog lint';
+const WORD_SEPARATOR = ' ';
 const LINE_END = '\n';
 const USAGE = [
   'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
@@ -73,6 +77,14 @@ const runInit = (home: string, project: Project): void => {
   for (const line of linesToCommit(project)) console.log(line);
 };
 
+const lintBacklog = ({ path, backlog }: Project): void => {
+  fetchDefaultBranch(path);
+  const faults = findFaults(readFromDefaultBranch(path, backlog));
+  for (const { line, reason } of faults)
+    console.log(`${backlog}:${line}: ${reason}`);
+  if (faults.length > 0) throw new Error(`${backlog} has faulty lines`);
+};
+
 export const craftory = async (invocation: Invocation): Promise<void> => {
   const { claude, directory, userHome } = invocation;
   const home = join(userHome, HOME_DIRECTORY);
@@ -82,5 +94,7 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
     const item = itemFrom(args);
     return start({ claude, home, project: projectAt(home, directory), item });
   }
+  if (invocation.args.join(WORD_SEPARATOR) === BACKLOG_LINT)
+    return lintBacklog(projectAt(home, directory));
   throw new Error(USAGE);
 };
```

**RED 2 — the usage names the command.**

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index ff00cb0..93d0ccc 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -216,6 +216,9 @@ describe('craftory', () => {
     [['begin', 'T-001']],
     [['start']],
     [['start', 'toy', 'T-001']],
+    [['backlog']],
+    [['backlog', 'show']],
+    [['backlog', 'lint', 'extra']],
   ])(
     'Given the arguments %j, When craftory runs, Then it throws its usage',
     async (args) => {
@@ -223,7 +226,9 @@ describe('craftory', () => {
       const sut = invoke;
 
       // Act / Assert
-      await expect(sut(...args)).rejects.toThrow('usage: craftory init');
+      await expect(sut(...args)).rejects.toThrow(
+        /^usage: craftory init [\s\S]+\n {7}craftory backlog lint$/,
+      );
     },
   );
 
```

The seven rows fail, 13 tests pass: the usage thrown does not end with `craftory backlog lint`. The
three new rows already throw the usage; it is the text that is missing.

**GREEN 2.** 20 passed.

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 2477d29..b666014 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -22,6 +22,7 @@ const USAGE = [
   '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
   '                     [--policy <action>=<verdict>]...',
   '       craftory start <item>',
+  '       craftory backlog lint',
 ].join(LINE_END);
 const PROJECT_OPTIONS = {
   name: { type: 'string' },
```

**REFACTOR.** None.

### Gate

`npm test` (177 tests).

### Commit

`feat: add craftory backlog lint`
