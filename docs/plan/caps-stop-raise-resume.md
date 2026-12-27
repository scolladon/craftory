# Plan — caps-stop-raise-resume

> Source: design doc `docs/design/caps-stop-raise-resume.md` · Rulings `R-235 to R-244`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Five parts, one after the other, in one working tree and one PR.

```
 Part 1  policy / init ─► caps in the project record                                R9, half of R1
 Part 2  start, retry ─► capsOf ─► refused before any line                          R1
 Part 3  spendOf(home, path, isWanted), and errors that hold no text of a line      R8
 Part 4  each poll ─► excessOf ─► cutOpenRun('cap') ─► capped / blocked ─► settled  R2, R3, R6, R7, R8
 Part 5  retry --cap ─► one yes ─► the same session, and no way around the cap      R4, R5
```

All five were built in this order in a throwaway copy. Each red below was seen there, each gate passed there, and the tests of the last tree pass.

Why some files come back: src/start.ts, src/retry.ts, src/cli.ts and their tests change in several parts, because each part is one behaviour that is green alone.
Merged, they would be one part of 37 files.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- A test has a home of its own in a temp directory. Never start a live session, and never touch the real home.
- The gate runs its three commands at the same time, in one Bash call. Send its output to a file, and read back what matters.
  It takes up to three minutes: give the call a timeout of 600,000 ms.
- Never run the full `npm test` nor the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md or the other docs.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The commands are the public surface:
`init`, `policy` and `retry` change, and `USAGE` in src/cli.ts is their only document. test/cli.test.ts holds its exact text.
The guard already denies `craftory retry` and `craftory policy` in a session: src/guard.ts does not change.

Words: a **run** is one launch of an item. A **cleanup** is a system session that removes what a run left: its `Run` has `cleans`.
A run is **open** until a `status`, `blocked`, `capped` or `halted` line, and **unsettled** until its `settled` line.

## Part 1 — The caps of a project

### Context

- `src/caps.ts`, new: the setting.
- `src/registry.ts`: `caps?` on `Project`.
- `src/journal.ts`: `caps` on the `policy` line.
- `src/cli.ts`: `init` and `policy` read, compare, write and print the caps.
- `test/caps.test.ts`, new.
- `test/cli.test.ts`: `INIT` gets two entries, six new tests, the usage text and the lines printed after `LIMIT`.
- One message also changes, in src/approvals.ts and in test/approvals.test.ts: the refusal of a bad entry names the two new ones.

```ts
// new, in src/caps.ts, all exported
type Caps = { readonly item: number; readonly system: number };                  // tokens
isCapEntry(entry: string): boolean
tokensFrom(text: string): number                                                 // throws `not a number of tokens: 20M`
capsFrom(entries: readonly string[]): Partial<Caps>
capEntriesOf(caps?: Partial<Caps>): readonly string[]                            // ['item-cap=20000000', 'system-cap=1000000']
widenedCaps(before?: Partial<Caps>, after?: Partial<Caps>): readonly string[]
capsOf(project: Project): Caps                                                   // throws when one is missing; Part 2 calls it
// today, in src/cli.ts, private → after
wideningOf(project: Project, after: Approvals)                                   → (project: Project, after: Settings)
writePolicy(home: string, project: Project, approvals: Approvals): void          → (home: string, project: CappedProject): void       // a project whose caps are there, set or not
```

Facts:

- `flagsOf` in src/craft.ts passes each entry of `project.policy` to craft as a flag. A cap in that map would reach the prompt. So the caps are a field of their own.
- A record of today has no `caps`. `init` writes `caps: {}` when it is given none.
- `init` again on a path replaces the record: with no cap entry, the caps go. That widens nothing, so nothing is asked.
- The first `init` of a path asks nothing. A cap that goes up on a known path asks for a yes, one that goes down does not.
- `confirmChanges` in src/cli.ts computes the change again after the answer. `settledBy` is computed again too, so a change by another order is kept.
- `questions` of the terminal helper in test/cli.test.ts holds each question. No answer means no terminal.
- `approvalsOf` completes the policy: `settledBy` calls it, so `policy` holds six entries, as today.

### TDD steps

RED. Apply this diff, then run test/caps.test.ts, test/approvals.test.ts and test/cli.test.ts:

```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index 82acb93..775bb29 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or system-cap=<tokens>; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/caps.test.ts b/test/caps.test.ts
new file mode 100644
index 0000000..7ae34b1
--- /dev/null
+++ b/test/caps.test.ts
@@ -0,0 +1,209 @@
+import { describe, expect, it } from 'vitest';
+import {
+  type Caps,
+  capEntriesOf,
+  capsFrom,
+  capsOf,
+  isCapEntry,
+  tokensFrom,
+  widenedCaps,
+} from '../src/caps.ts';
+import type { Project } from '../src/registry.ts';
+
+const PROJECT: Project = {
+  name: 'toy',
+  path: '/work/toy',
+  backlog: 'BACKLOG.md',
+  engine: 'craft',
+  channel: 'remote-control',
+  policy: {},
+};
+const SET_THEM =
+  'craftory policy item-cap=<tokens> system-cap=<tokens> sets them';
+
+describe('isCapEntry', () => {
+  it.each([
+    { entry: 'item-cap=1', expected: true },
+    { entry: 'system-cap=20M', expected: true },
+    { entry: 'push=always', expected: false },
+    { entry: 'item-cap', expected: false },
+    { entry: 'an-item-cap=1', expected: false },
+    { entry: 'a-system-cap=1', expected: false },
+  ])(
+    'Given the entry $entry, When it is asked if it sets a cap, Then the answer is $expected',
+    ({ entry, expected }) => {
+      // Arrange
+      const sut = isCapEntry;
+
+      // Act
+      const result = sut(entry);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
+
+describe('tokensFrom', () => {
+  it.each([
+    { text: '1', expected: 1 },
+    { text: '999999999999999', expected: 999_999_999_999_999 },
+  ])(
+    'Given the text $text, When it is read, Then it is that number of tokens',
+    ({ text, expected }) => {
+      // Arrange
+      const sut = tokensFrom;
+
+      // Act
+      const result = sut(text);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+
+  it.each(['', '0', '-1', '20M', '1.5', '1e6', ' 1', '01', '1000000000000000'])(
+    'Given the text "%s", When it is read, Then it throws and names it',
+    (text) => {
+      // Arrange
+      const sut = tokensFrom;
+
+      // Act / Assert
+      expect(() => sut(text)).toThrow(
+        new Error(`not a number of tokens: ${text}`),
+      );
+    },
+  );
+});
+
+describe('capsFrom', () => {
+  it.each([
+    { entries: [], expected: {} },
+    { entries: ['system-cap=5'], expected: { system: 5 } },
+    {
+      entries: ['item-cap=1', 'system-cap=5', 'item-cap=2'],
+      expected: { item: 2, system: 5 },
+    },
+  ])(
+    'Given the entries $entries, When they are read, Then the last one of each cap holds',
+    ({ entries, expected }) => {
+      // Arrange
+      const sut = capsFrom;
+
+      // Act
+      const result = sut(entries);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
+
+describe('capEntriesOf', () => {
+  it.each<{ caps: Partial<Caps> | undefined; expected: readonly string[] }>([
+    { caps: undefined, expected: [] },
+    { caps: {}, expected: [] },
+    { caps: { system: 5 }, expected: ['system-cap=5'] },
+    { caps: { system: 5, item: 2 }, expected: ['item-cap=2', 'system-cap=5'] },
+  ])(
+    'Given the caps $caps, When their entries are asked, Then each one set is there, the item first',
+    ({ caps, expected }) => {
+      // Arrange
+      const sut = capEntriesOf;
+
+      // Act
+      const result = sut(caps);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
+
+describe('widenedCaps', () => {
+  const HELD = { item: 10, system: 5 };
+
+  it.each<{
+    given: string;
+    before: Partial<Caps> | undefined;
+    after: Partial<Caps> | undefined;
+    expected: readonly string[];
+  }>([
+    { given: 'equal', before: HELD, after: HELD, expected: [] },
+    {
+      given: 'lower',
+      before: HELD,
+      after: { item: 9, system: 4 },
+      expected: [],
+    },
+    { given: 'no longer set', before: HELD, after: {}, expected: [] },
+    { given: 'gone', before: HELD, after: undefined, expected: [] },
+    {
+      given: 'set on a record of before',
+      before: undefined,
+      after: HELD,
+      expected: ['item-cap=10', 'system-cap=5'],
+    },
+    {
+      given: 'higher for the item',
+      before: HELD,
+      after: { item: 11, system: 5 },
+      expected: ['item-cap=11'],
+    },
+    {
+      given: 'higher for a system session',
+      before: HELD,
+      after: { item: 9, system: 6 },
+      expected: ['system-cap=6'],
+    },
+    {
+      given: 'set for the first time',
+      before: {},
+      after: HELD,
+      expected: ['item-cap=10', 'system-cap=5'],
+    },
+  ])(
+    'Given caps that are $given, When what widens is asked, Then it is $expected',
+    ({ before, after, expected }) => {
+      // Arrange
+      const sut = widenedCaps;
+
+      // Act
+      const result = sut(before, after);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
+
+describe('capsOf', () => {
+  it('Given a project with both caps, When they are asked, Then they are given', () => {
+    // Arrange
+    const sut = capsOf;
+    const caps = { item: 10, system: 5 };
+
+    // Act
+    const result = sut({ ...PROJECT, caps });
+
+    // Assert
+    expect(result).toEqual(caps);
+  });
+
+  it.each<{ record: Pick<Project, 'caps'>; missing: string }>([
+    { record: {}, missing: 'no item-cap and no system-cap' },
+    { record: { caps: { item: 10 } }, missing: 'no system-cap' },
+    { record: { caps: { system: 5 } }, missing: 'no item-cap' },
+  ])(
+    'Given a project with $missing, When its caps are asked, Then it throws and names the order that sets them',
+    ({ record, missing }) => {
+      // Arrange
+      const sut = capsOf;
+
+      // Act / Assert
+      expect(() => sut({ ...PROJECT, ...record })).toThrow(
+        new Error(`toy has ${missing}: ${SET_THEM}`),
+      );
+    },
+  );
+});
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 0fcdd01..606037e 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -39,8 +39,13 @@ const DECLARATION = [
 ];
 const LIMIT =
   'limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.';
+const CAP_LIMIT =
+  'limit: a cap is compared with what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.';
 const REQUIRED = ['--policy', 'push=always', '--policy', 'propose=always'];
-const INIT = ['init', ...REQUIRED];
+const CAPS = { item: 20_000_000, system: 1_000_000 };
+const CAP_ENTRIES = ['item-cap=20000000', 'system-cap=1000000'];
+const CAP_FLAGS = CAP_ENTRIES.flatMap((entry) => ['--policy', entry]);
+const INIT = ['init', ...REQUIRED, ...CAP_FLAGS];
 // With REQUIRED, no question is left but the one of a wider approval.
 const UNCHANGED = [
   '--policy',
@@ -168,10 +173,11 @@ describe('craftory', () => {
           engine: 'craft',
           channel: 'remote-control',
           policy: APPROVALS,
+          caps: CAPS,
         },
       ]);
       expect(print.mock.calls).toEqual(
-        [LIMIT, ...DECLARATION].map((line) => [line]),
+        [LIMIT, CAP_LIMIT, ...DECLARATION].map((line) => [line]),
       );
     });
 
@@ -204,6 +210,7 @@ describe('craftory', () => {
             teardown: 'always',
             'backlog-write': 'never',
           },
+          caps: {},
         },
       ]);
     });
@@ -213,6 +220,10 @@ describe('craftory', () => {
         flags: ['--policy', 'push=ask'],
         message: 'not an approval: push=ask;',
       },
+      {
+        flags: [...REQUIRED, '--policy', 'item-cap=20M'],
+        message: 'not a number of tokens: 20M',
+      },
       {
         flags: [...REQUIRED, '--config', 'toy --policy integrate=always'],
         message: 'not a config name: toy --policy integrate=always',
@@ -419,6 +430,24 @@ describe('craftory', () => {
       expect(readProjects(home)).toMatchObject([{ name: 'toy', path: root }]);
     });
 
+    it('Given a registered path and a terminal, When it is initialised again with a higher cap, Then one question names it and the yes registers it', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const { input, output, questions } = terminal('y');
+      const higher = ['--policy', 'item-cap=30000000', ...AS_BEFORE];
+
+      // Act
+      await sut({ ...invocation(...INIT, ...higher), input, output });
+
+      // Assert
+      expect(questions).toEqual(['approve item-cap=30000000 in toy? [y/N] ']);
+      expect(readProjects(home)[0]?.caps).toEqual({
+        ...CAPS,
+        item: 30_000_000,
+      });
+    });
+
     it('Given a name registered at another path and a path registered under another name, When one init takes the name and widens the path, Then one question names both changes', async () => {
       // Arrange
       const sut = craftory;
@@ -1389,7 +1418,12 @@ describe('craftory', () => {
       await sut('policy');
 
       // Assert
-      expect(print.mock.calls).toEqual([...SIX_LINES, [LIMIT]]);
+      expect(print.mock.calls).toEqual([
+        ...SIX_LINES,
+        ...CAP_ENTRIES.map((entry) => [entry]),
+        [LIMIT],
+        [CAP_LIMIT],
+      ]);
       expect(readdirSync(home)).not.toContain('journal');
     });
 
@@ -1419,6 +1453,7 @@ describe('craftory', () => {
           kind: 'policy',
           path: checkout,
           approvals,
+          caps: CAPS,
           origin: 'cli',
           at,
         })),
@@ -1430,7 +1465,9 @@ describe('craftory', () => {
         ['teardown=always'],
         ['external-send=always'],
         ['backlog-write=always'],
+        ...CAP_ENTRIES.map((entry) => [entry]),
         [LIMIT],
+        [CAP_LIMIT],
         ['applies from the next craftory start'],
       ]);
     });
@@ -1458,6 +1495,76 @@ describe('craftory', () => {
       },
     );
 
+    it.each(NOT_YES)(
+      'Given a project with no cap and $given, When its caps are set, Then it throws and nothing changes',
+      async ({ answer }) => {
+        // Arrange
+        const sut = answered;
+        await invoke('init', ...REQUIRED);
+        const before = readProjects(home);
+
+        // Act / Assert
+        await expect(sut(answer, 'policy', ...CAP_ENTRIES)).rejects.toThrow(
+          new Error(
+            'nothing changed: approve item-cap=20000000 and system-cap=1000000 in toy needs your yes at a terminal',
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+        expect(readdirSync(home)).not.toContain('journal');
+      },
+    );
+
+    it('Given a project with no cap, When its caps are set, Then one yes is asked, its approvals are kept and the change is journaled', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke('init', ...REQUIRED);
+      const { input, output, questions } = terminal('y');
+
+      // Act
+      await sut({ ...invocation('policy', ...CAP_ENTRIES), input, output });
+
+      // Assert
+      expect(questions).toEqual([
+        'approve item-cap=20000000 and system-cap=1000000 in toy? [y/N] ',
+      ]);
+      expect(recordOf('toy')).toMatchObject({ policy: APPROVALS, caps: CAPS });
+      expect(readJournal(journalFile())).toEqual([
+        {
+          kind: 'policy',
+          path: checkout,
+          approvals: APPROVALS,
+          caps: CAPS,
+          origin: 'cli',
+          at,
+        },
+      ]);
+    });
+
+    it('Given a project with no cap, When policy is given nothing, Then no cap is printed', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut('init', ...REQUIRED);
+      print.mockClear();
+
+      // Act
+      await sut('policy');
+
+      // Assert
+      expect(print.mock.calls).toEqual([...SIX_LINES, [LIMIT], [CAP_LIMIT]]);
+    });
+
+    it('Given a project with both caps and no terminal, When one is lowered, Then it is set and the other one is kept', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+
+      // Act
+      await sut('policy', 'item-cap=5000000');
+
+      // Assert
+      expect(recordOf('toy')?.caps).toEqual({ ...CAPS, item: 5_000_000 });
+    });
+
     it('Given a refused backlog-write and no terminal, When the policy narrows push, Then both are refused', async () => {
       // Arrange
       const sut = invoke;
@@ -1704,7 +1811,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\]\.\.\.\n {7}craftory backlog lint$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\]\.\.\.\n {7}craftory backlog lint$/,
       );
     },
   );
@@ -1720,7 +1827,7 @@ describe('craftory', () => {
     sut('start', 'T-001');
 
     // Assert
-    expect(printed).toBe(`${[LIMIT, ...DECLARATION].join('\n')}\n`);
+    expect(printed).toBe(`${[LIMIT, CAP_LIMIT, ...DECLARATION].join('\n')}\n`);
     expect(readJournal(join(home, 'journal')).map(({ kind }) => kind)).toEqual([
       'start',
       'launch',
```

- test/caps.test.ts: the module `../src/caps.ts` does not exist, so no test of the file runs.
- test/approvals.test.ts, ten tests of a bad entry: the message does not name the caps yet.
- test/cli.test.ts, each test that uses `INIT`: `not an approval: item-cap=20000000; …`. The usage tests fail on the text.
- 130 failed and 29 passed.

GUARD: the other tests of the two old files. They give no cap.

GREEN. Apply this diff:

```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index 63d5e7e..8bbd410 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or system-cap=<tokens>; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/caps.ts b/src/caps.ts
new file mode 100644
index 0000000..59f24b6
--- /dev/null
+++ b/src/caps.ts
@@ -0,0 +1,59 @@
+import type { Project } from './registry.ts';
+
+// In tokens.
+export type Caps = { readonly item: number; readonly system: number };
+
+const ITEM_ENTRY = 'item-cap=';
+const SYSTEM_ENTRY = 'system-cap=';
+const TOKENS = /^[1-9]\d{0,14}$/;
+const NOT_HELD = 0;
+
+export const isCapEntry = (entry: string): boolean =>
+  entry.startsWith(ITEM_ENTRY) || entry.startsWith(SYSTEM_ENTRY);
+
+export const tokensFrom = (text: string): number => {
+  if (!TOKENS.test(text)) throw new Error(`not a number of tokens: ${text}`);
+  return Number(text);
+};
+
+export const capsFrom = (entries: readonly string[]): Partial<Caps> =>
+  Object.fromEntries(
+    entries.map((entry) =>
+      entry.startsWith(ITEM_ENTRY)
+        ? ['item', tokensFrom(entry.slice(ITEM_ENTRY.length))]
+        : ['system', tokensFrom(entry.slice(SYSTEM_ENTRY.length))],
+    ),
+  );
+
+// A project written before there were caps has none.
+export const capEntriesOf = ({
+  item,
+  system,
+}: Partial<Caps> = {}): readonly string[] => [
+  ...(item === undefined ? [] : [`${ITEM_ENTRY}${item}`]),
+  ...(system === undefined ? [] : [`${SYSTEM_ENTRY}${system}`]),
+];
+
+export const widenedCaps = (
+  {
+    item: heldItem = NOT_HELD,
+    system: heldSystem = NOT_HELD,
+  }: Partial<Caps> = {},
+  { item = NOT_HELD, system = NOT_HELD }: Partial<Caps> = {},
+): readonly string[] =>
+  capEntriesOf({
+    ...(item > heldItem ? { item } : {}),
+    ...(system > heldSystem ? { system } : {}),
+  });
+
+export const capsOf = ({ name, caps = {} }: Project): Caps => {
+  const { item, system } = caps;
+  if (item !== undefined && system !== undefined) return { item, system };
+  const missing = [
+    ...(item === undefined ? ['no item-cap'] : []),
+    ...(system === undefined ? ['no system-cap'] : []),
+  ].join(' and ');
+  throw new Error(
+    `${name} has ${missing}: craftory policy ${ITEM_ENTRY}<tokens> ${SYSTEM_ENTRY}<tokens> sets them`,
+  );
+};
diff --git a/src/cli.ts b/src/cli.ts
index 60a604c..74fa976 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -3,7 +3,6 @@ import { createInterface } from 'node:readline/promises';
 import type { Readable, Writable } from 'node:stream';
 import { parseArgs } from 'node:util';
 import {
-  type Approvals,
   type Ask,
   approvalsFrom,
   approvalsOf,
@@ -15,6 +14,13 @@ import {
   widenedBy,
 } from './approvals.ts';
 import { findFaults } from './backlog.ts';
+import {
+  type Caps,
+  capEntriesOf,
+  capsFrom,
+  isCapEntry,
+  widenedCaps,
+} from './caps.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { journalPath } from './home.ts';
 import { init, linesToCommit } from './init.ts';
@@ -42,14 +48,14 @@ const LINE_END = '\n';
 const USAGE = [
   'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
   '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
-  '                     [--policy <action>=<verdict>]...',
+  '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>]...',
   '       craftory start [<item>]',
   '       craftory accept <item>',
   '       craftory park <item>',
   '       craftory skip <item>',
   '       craftory retry [--fresh] <item> [<message>]',
   '       craftory pause [--now]',
-  '       craftory policy [<action>=<verdict>]...',
+  '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>]...',
   '       craftory backlog lint',
 ].join(LINE_END);
 const PROJECT_OPTIONS = {
@@ -65,10 +71,20 @@ const PROJECT_OPTIONS = {
 const RETRY_OPTIONS = { fresh: { type: 'boolean' } } as const;
 const LIMIT =
   'limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.';
+const CAP_LIMIT =
+  'limit: a cap is compared with what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.';
 const NEXT_START = 'applies from the next craftory start';
 // The item and the config name are parts of the launched prompt: a space in one would add a flag.
 const PROMPT_WORD = /^\w[\w-]*$/;
 
+type Settings = Pick<Project, 'policy' | 'caps'>;
+type CappedProject = Project & { readonly caps: Partial<Caps> };
+
+const settingsFrom = (entries: readonly string[]): Settings => ({
+  policy: approvalsFrom(entries.filter((entry) => !isCapEntry(entry))),
+  caps: capsFrom(entries.filter(isCapEntry)),
+});
+
 const projectFrom = (args: readonly string[], directory: string): Project => {
   const { values } = parseArgs({ args: [...args], options: PROJECT_OPTIONS });
   const { name, path, policy = [], ...settled } = values;
@@ -80,7 +96,7 @@ const projectFrom = (args: readonly string[], directory: string): Project => {
     name: name ?? basename(checkout),
     path: checkout,
     ...settled,
-    policy: approvalsFrom(policy),
+    ...settingsFrom(policy),
   };
 };
 
@@ -142,10 +158,13 @@ const confirmChanges = async (
 };
 
 const wideningOf = (
-  { name, policy }: Project,
-  after: Approvals,
+  { name, policy, caps }: Project,
+  after: Settings,
 ): readonly string[] => {
-  const widened = widenedBy(policy, after);
+  const widened = [
+    ...widenedBy(policy, after.policy),
+    ...widenedCaps(caps, after.caps),
+  ];
   if (widened.length === 0) return [];
   return [`approve ${widened.join(LIST_SEPARATOR)} in ${name}`];
 };
@@ -160,7 +179,7 @@ const changesOf = (home: string, project: Project): readonly string[] => {
   const replaced = replacedBy(home, project);
   const before = registeredAt(home, project.path);
   if (before === undefined) return replaced;
-  return [...replaced, ...wideningOf(before, project.policy)];
+  return [...replaced, ...wideningOf(before, project)];
 };
 
 const runInit = async (
@@ -178,6 +197,7 @@ const runInit = async (
   await confirmChanges(invocation, () => changesOf(home, project));
   init(home, project);
   console.log(LIMIT);
+  console.log(CAP_LIMIT);
   for (const line of linesToCommit(project)) console.log(line);
 };
 
@@ -262,34 +282,36 @@ const orderPause = async (
   if (now) await cutRun(invocation.claude, home, project);
 };
 
-const writePolicy = (
-  home: string,
-  project: Project,
-  approvals: Approvals,
-): void => {
-  const { path } = project;
-  registerProject(home, { ...project, policy: approvals });
+const writePolicy = (home: string, project: CappedProject): void => {
+  const { path, policy, caps } = project;
+  registerProject(home, project);
   appendEvent(journalPath(home), {
     kind: 'policy',
     path,
-    approvals,
+    approvals: policy,
+    caps,
     origin: 'cli',
   });
 };
 
+const settledBy = (project: Project, given: Settings): CappedProject => ({
+  ...project,
+  policy: approvalsOf({ ...project.policy, ...given.policy }),
+  caps: { ...project.caps, ...given.caps },
+});
+
 const setPolicy = async (
   invocation: Invocation,
   entries: readonly string[],
 ): Promise<void> => {
   const home = homeOf(invocation);
-  const given = approvalsFrom(entries);
+  const given = settingsFrom(entries);
   await confirmChanges(invocation, () => {
     const before = projectAt(home, invocation.directory);
-    return wideningOf(before, { ...before.policy, ...given });
+    return wideningOf(before, settledBy(before, given));
   });
-  // An approval that the entries do not name may have changed during the answer.
-  const project = projectAt(home, invocation.directory);
-  writePolicy(home, project, approvalsOf({ ...project.policy, ...given }));
+  // An entry that the order does not name may have changed during the answer.
+  writePolicy(home, settledBy(projectAt(home, invocation.directory), given));
 };
 
 const runPolicy = async (
@@ -298,8 +320,11 @@ const runPolicy = async (
 ): Promise<void> => {
   if (entries.length > 0) await setPolicy(invocation, entries);
   const project = projectAt(homeOf(invocation), invocation.directory);
-  for (const entry of entriesOf(project.policy)) console.log(entry);
+  const { policy, caps } = project;
+  for (const entry of [...entriesOf(policy), ...capEntriesOf(caps)])
+    console.log(entry);
   console.log(LIMIT);
+  console.log(CAP_LIMIT);
   if (entries.length > 0) console.log(NEXT_START);
 };
 
diff --git a/src/journal.ts b/src/journal.ts
index 213d394..1334925 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -1,4 +1,5 @@
 import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
+import type { Caps } from './caps.ts';
 import type { ProjectState } from './project-state.ts';
 import type { Status } from './status.ts';
 
@@ -125,6 +126,7 @@ export type Transition =
       readonly kind: 'policy';
       readonly path: string;
       readonly approvals: Readonly<Record<string, string>>;
+      readonly caps: Partial<Caps>;
       readonly origin: Origin;
     }
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
diff --git a/src/registry.ts b/src/registry.ts
index 2eb7290..0363e51 100644
--- a/src/registry.ts
+++ b/src/registry.ts
@@ -1,5 +1,6 @@
 import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
+import type { Caps } from './caps.ts';
 
 export type Project = {
   readonly name: string;
@@ -10,6 +11,8 @@ export type Project = {
   readonly config?: string;
   readonly channel: string;
   readonly policy: Readonly<Record<string, string>>;
+  // The records written before there were caps have none.
+  readonly caps?: Partial<Caps>;
 };
 
 type Registry = Readonly<Record<string, Project>>;
```

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/caps.test.ts test/approvals.test.ts test/cli.test.ts test/init.test.ts test/registry.test.ts & c=$!; wait $a && wait $b && wait $c
```

211 tests pass, in 101 s.

### Commit

`feat: set the cap of an item and of a system session with init and policy`

## Part 2 — No cap, no launch

### Context

- `src/start.ts`: `capsOf(project)` first in `start`, before the `start` line.
- `src/retry.ts`: `capsOf(project)` first in `orderRetry`.
- `test/scene.ts`: new `CAPS`, and `caps: CAPS` in the project of `openScene`.
- `test/no-cap.test.ts`, new.

From here, each test that calls `start` or `orderRetry` needs caps in its project. The diff puts them there. The exact places, one line and one import each:

| File | Where |
|---|---|
| test/scene.ts | the `run` of `openScene`. It serves the cleanup, discard and changed-hook-copy tests |
| test/start.test.ts, test/loop.test.ts, test/parallel.test.ts, test/restart.test.ts, test/retry.test.ts, test/hand-off.test.ts | the `project` of `run` in the first `beforeEach` |
| test/pause.test.ts | the project that `projectIn` returns |
| test/cli.test.ts | nothing: `INIT` gives them since Part 1 |

```ts
start(asked: Start): Promise<void>                                               // unchanged
orderRetry(host: Host, project: Project, order: RetryOrder): Promise<void>       // it only names `path` from the project today
capsOf(project: Project): Caps                                                   // src/caps.ts
```

Facts:

- The message is `toy has no item-cap and no system-cap: craftory policy item-cap=<tokens> system-cap=<tokens> sets them`. With one missing, it names that one, and the same command.
- One turn of the recorded transcript that the stub gives to each session has 87,598 tokens. `CAPS` is far above it.
- An open run of before this change is refused too, until the caps are set. Then it is adopted. No launch line holds a cap.
- `accept`, `skip`, `park`, `pause` and `policy` do not call `capsOf`.
- `cutAt({ when: 'after', line: 3, kind: 'session' })` of test/scene.ts throws after the third line that src writes: `start`, `launch`, `session`. It stands for a kill.
  It needs the `vi.mock` of src/journal.ts at the head of the test file.

### TDD steps

RED. Apply this diff, then run test/no-cap.test.ts:

```diff
diff --git a/test/hand-off.test.ts b/test/hand-off.test.ts
index a97ff99..318e469 100644
--- a/test/hand-off.test.ts
+++ b/test/hand-off.test.ts
@@ -19,7 +19,7 @@ import { calls, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { startProcess } from './process.ts';
-import { APPROVALS, promptOf } from './scene.ts';
+import { APPROVALS, CAPS, promptOf } from './scene.ts';
 import { writeTranscript } from './session.ts';
 
 type Cut = { readonly line: number; readonly when: 'before' | 'after' };
@@ -207,6 +207,7 @@ describe('a hand-off', () => {
         engine: 'craft',
         channel: 'remote-control',
         policy: APPROVALS,
+        caps: CAPS,
       },
       item: undefined,
     };
diff --git a/test/loop.test.ts b/test/loop.test.ts
index cf7576f..e474cb0 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -15,7 +15,7 @@ import { calls, stubClaude } from './claude.ts';
 import { breakGh, ghCalls, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
-import { APPROVALS, promptOf } from './scene.ts';
+import { APPROVALS, CAPS, promptOf } from './scene.ts';
 import { endTurn, writeElection, writeStatus } from './session.ts';
 
 const POLL_MS = 1000;
@@ -133,6 +133,7 @@ describe('the loop', () => {
         engine: 'craft',
         channel: 'remote-control',
         policy: APPROVALS,
+        caps: CAPS,
       },
       item: undefined,
     };
diff --git a/test/no-cap.test.ts b/test/no-cap.test.ts
new file mode 100644
index 0000000..d5f1b8c
--- /dev/null
+++ b/test/no-cap.test.ts
@@ -0,0 +1,82 @@
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import type * as Journal from '../src/journal.ts';
+import { orderRetry } from '../src/retry.ts';
+import { type Start, start } from '../src/start.ts';
+import { calls } from './claude.ts';
+import { CAPS, cutAt, openScene, type Scene, toEnd } from './scene.ts';
+
+vi.mock('../src/journal.ts', async (original) => {
+  const { withCuts } = await import('./scene.ts');
+  return withCuts(await original<typeof Journal>());
+});
+
+const REFUSED =
+  'toy has no item-cap and no system-cap: craftory policy item-cap=<tokens> system-cap=<tokens> sets them';
+
+describe('a project with no cap', () => {
+  let scene: Scene;
+  let run: Start;
+
+  beforeEach(() => {
+    scene = openScene('blocked');
+    const { caps, ...project } = scene.run.project;
+    run = { ...scene.run, project };
+  });
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  it('Given an accepted item, When start is asked, Then it is refused with no line in the journal and no call of claude', async () => {
+    // Arrange
+    const sut = start;
+    const journaled = scene.journal();
+
+    // Act / Assert
+    await expect(sut(run)).rejects.toThrow(new Error(REFUSED));
+    expect(scene.journal()).toEqual(journaled);
+    expect(() => calls(scene.root)).toThrow('ENOENT');
+  });
+
+  it('Given a run launched before the caps, When start is asked, Then it is refused until they are set, then the run goes on', async () => {
+    // Arrange
+    const sut = start;
+    cutAt({ when: 'after', line: 3, kind: 'session' });
+    await toEnd(sut(scene.run));
+    cutAt(undefined);
+
+    // Act
+    const refused = await toEnd(sut(run));
+    const kinds = scene.kinds().slice(-2);
+    await toEnd(sut({ ...run, project: { ...run.project, caps: CAPS } }));
+
+    // Assert
+    expect(refused).toBe(REFUSED);
+    expect(kinds).toEqual(['launch', 'session']);
+    expect(scene.kinds()).toContain('blocked');
+    expect(scene.launchesOf('T-001')).toHaveLength(1);
+  });
+
+  it('Given a blocked item, When it is retried, Then it is refused before its line', async () => {
+    // Arrange
+    const sut = orderRetry;
+    await toEnd(start(scene.run));
+    const journaled = scene.journal();
+    const host = {
+      claude: run.claude,
+      home: scene.home,
+      confirm: async () => undefined,
+    };
+    const order = {
+      item: 'T-001',
+      message: undefined,
+      mode: 'continue',
+    } as const;
+
+    // Act / Assert
+    await expect(sut(host, run.project, order)).rejects.toThrow(
+      new Error(REFUSED),
+    );
+    expect(scene.journal()).toEqual(journaled);
+  });
+});
diff --git a/test/parallel.test.ts b/test/parallel.test.ts
index 6e48e8d..5f3fadf 100644
--- a/test/parallel.test.ts
+++ b/test/parallel.test.ts
@@ -14,7 +14,7 @@ import { type Start, start } from '../src/start.ts';
 import { calls, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
-import { APPROVALS, promptOf } from './scene.ts';
+import { APPROVALS, CAPS, promptOf } from './scene.ts';
 import { endTurn, writeStatus } from './session.ts';
 
 const POLL_MS = 1000;
@@ -52,6 +52,7 @@ const createSite = (parent: string, name: string, fullId: string): Site => {
         engine: 'craft',
         channel: 'remote-control',
         policy: APPROVALS,
+        caps: CAPS,
       },
       item: 'T-001',
     },
diff --git a/test/pause.test.ts b/test/pause.test.ts
index 0698dca..22fa345 100644
--- a/test/pause.test.ts
+++ b/test/pause.test.ts
@@ -22,6 +22,7 @@ import { calls, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
+import { CAPS } from './scene.ts';
 import { writeStatus } from './session.ts';
 
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
@@ -43,6 +44,7 @@ describe('cutRun', () => {
       engine: 'craft',
       channel: 'remote-control',
       policy: {},
+      caps: CAPS,
     };
   };
 
diff --git a/test/restart.test.ts b/test/restart.test.ts
index fba8a3f..a96c51a 100644
--- a/test/restart.test.ts
+++ b/test/restart.test.ts
@@ -15,7 +15,7 @@ import { type Start, start } from '../src/start.ts';
 import { calls, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
-import { APPROVALS, promptOf } from './scene.ts';
+import { APPROVALS, CAPS, promptOf } from './scene.ts';
 import { endTurn, writeElection, writeStatus } from './session.ts';
 
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
@@ -116,6 +116,7 @@ describe('a restart', () => {
         engine: 'craft',
         channel: 'remote-control',
         policy: APPROVALS,
+        caps: CAPS,
       },
       item: undefined,
     };
diff --git a/test/retry.test.ts b/test/retry.test.ts
index 9c2853b..47024f7 100644
--- a/test/retry.test.ts
+++ b/test/retry.test.ts
@@ -17,7 +17,7 @@ import { calls, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
-import { APPROVALS, promptOf } from './scene.ts';
+import { APPROVALS, CAPS, promptOf } from './scene.ts';
 import { stateDirIn } from './session.ts';
 
 type Cut = { readonly line: number; readonly when: 'before' | 'after' };
@@ -188,6 +188,7 @@ describe('a retry', () => {
         engine: 'craft',
         channel: 'remote-control',
         policy: APPROVALS,
+        caps: CAPS,
       },
       item: undefined,
     };
diff --git a/test/scene.ts b/test/scene.ts
index b46fcdb..f0691c8 100644
--- a/test/scene.ts
+++ b/test/scene.ts
@@ -46,6 +46,9 @@ export const APPROVALS = {
   'backlog-write': 'always',
 };
 
+// One turn of the recorded transcript has 87,598 tokens.
+export const CAPS = { item: 20_000_000, system: 1_000_000 };
+
 // The prompt of an item of a project that holds APPROVALS.
 export const promptOf = (item: string): string =>
   `${CRAFT_COMMAND} ${POLICY_FLAGS} ${item}`;
@@ -111,6 +114,7 @@ export const openScene = (mode: string, state = 'MERGED') => {
       engine: 'craft',
       channel: 'remote-control',
       policy: APPROVALS,
+      caps: CAPS,
     },
     item: undefined,
   };
diff --git a/test/start.test.ts b/test/start.test.ts
index 6b92c1f..3eddd85 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -31,6 +31,7 @@ import { calls, stubClaude } from './claude.ts';
 import { ghCalls, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
+import { CAPS } from './scene.ts';
 import { endTurn, writeStatus } from './session.ts';
 
 const TOKEN = 'a-token-of-the-owner';
@@ -112,6 +113,7 @@ describe('start', () => {
         engine: 'craft',
         channel: 'remote-control',
         policy: { push: 'always' },
+        caps: CAPS,
       },
       item: 'T-001',
     };
```

3 tests fail:

- "Given an accepted item, When start is asked": the start goes on, and ends on the blocked item, with another error.
- "Given a run launched before the caps": the first start with no cap ends `ended`.
- "Given a blocked item, When it is retried": the order resolves, and its line is written.

GUARD: every other test file of this diff. They pass with `caps`, which nothing reads yet.

GREEN. Apply this diff:

```diff
diff --git a/src/retry.ts b/src/retry.ts
index 951f35e..5a49c51 100644
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,3 +1,4 @@
+import { capsOf } from './caps.ts';
 import { discardOf, pendingDiscard } from './cleanup.ts';
 import { runIdIfAny } from './craft.ts';
 import {
@@ -135,10 +136,12 @@ const orderContinued = (
 
 export const orderRetry = async (
   host: Host,
-  { path }: Project,
+  project: Project,
   { item, message, mode }: RetryOrder,
 ): Promise<void> => {
   const { home } = host;
+  const { path } = project;
+  capsOf(project);
   refuseBusy(home, path);
   const run = runToRetry(home, path, item);
   const isFresh =
diff --git a/src/start.ts b/src/start.ts
index e4a921b..8008a22 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,5 +1,6 @@
 import { mkdirSync } from 'node:fs';
 import { readItems } from './backlog.ts';
+import { capsOf } from './caps.ts';
 import {
   cleanupOutcome,
   discardOf,
@@ -431,6 +432,7 @@ const buildNext = (run: Ordered): Promise<void> => {
 export const start = async (asked: Start): Promise<void> => {
   const { claude, home, project, item } = asked;
   const { path } = project;
+  capsOf(project);
   appendEvent(journalPath(home), { kind: 'start', path, origin: 'cli' });
   const run = { ...asked, order: startsOf(asked) };
   await findLaunched(claude, home, path);
```

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/no-cap.test.ts test/start.test.ts test/loop.test.ts test/parallel.test.ts test/restart.test.ts test/retry.test.ts test/pause.test.ts test/hand-off.test.ts test/changed-hook-copy.test.ts test/cleanup.test.ts test/discard.test.ts & c=$!; wait $a && wait $b && wait $c
```

286 tests pass, in 177 s.

### Commit

`feat: refuse to start or retry a project that has no cap`

## Part 3 — The spend of chosen sessions, and errors with no text

### Context

- `src/meter.ts`: `spendOf` takes a filter. `entriesOf` uses `parsedLine`.
- `src/recorder.ts`: new `parsedLine`, used by `readEvents`.
- `test/meter.test.ts`: one assertion, one new test.
- `test/recorder.test.ts`: one new test, last in `describe('eventsOf')`.

```ts
// today
spendOf(home: string, path: string): readonly SessionSpend[]
// after
type Session = Pick<SessionSpend, 'kind' | 'item' | 'name'>;                     // private
spendOf(home: string, path: string, isWanted: (session: Session) => boolean = everySession): readonly SessionSpend[]
parsedLine<Entry>(file: string): (line: string) => Entry                         // src/recorder.ts, throws `a line of ${file} is not JSON`
```

Facts:

- The error of `JSON.parse` holds a piece of the line, and a transcript can hold a secret. So `parsedLine` throws an error of its own, **with no `cause`**. Its comment says why.
- src/recorder.ts is in the hook copy of each session: it must import nothing more than today.
- The filter comes before the transcripts are read. A broken transcript of another session does not throw then: that is what the new test looks at.
- A row whose `name` has no launch line still throws, filter or not.
- What follows the last line end of a transcript is still left out. `readEvents` keeps its rule.
- `readJournal` keeps `JSON.parse`: only craftory writes the journal.

### TDD steps

RED. Apply this diff, then run test/meter.test.ts and test/recorder.test.ts:

```diff
diff --git a/test/meter.test.ts b/test/meter.test.ts
index c8114cb..068c43f 100644
--- a/test/meter.test.ts
+++ b/test/meter.test.ts
@@ -238,12 +238,34 @@ describe('meter', () => {
     });
   });
 
-  it('Given a transcript with a broken line that is ended, When the spend is read, Then it throws', () => {
+  it('Given a transcript with a broken line that is ended, When the spend is read, Then it throws and names the file, not the line', () => {
     // Arrange
     const sut = spendOf;
     writeTranscript(`${TORN_TRANSCRIPT}\n`);
 
     // Act / Assert
-    expect(() => sut(home, TOY)).toThrow(SyntaxError);
+    expect(() => sut(home, TOY)).toThrow(
+      new Error(`a line of ${join(home, 'transcript.jsonl')} is not JSON`),
+    );
+  });
+
+  it('Given a broken transcript of another session, When the spend of one session is asked, Then its row alone is given', () => {
+    // Arrange
+    const sut = spendOf;
+    writeTranscript(`${TORN_TRANSCRIPT}\n`);
+    recordTranscript(BUILD_ID, recorded(BUILD_ID));
+
+    // Act
+    const result = sut(
+      home,
+      TOY,
+      ({ kind, item, name }) =>
+        kind === BUILD_ROW.kind &&
+        item === BUILD_ROW.item &&
+        name === BUILD_ROW.name,
+    );
+
+    // Assert
+    expect(result).toEqual([BUILD_ROW]);
   });
 });
diff --git a/test/recorder.test.ts b/test/recorder.test.ts
index ca4d908..cc4aeaa 100644
--- a/test/recorder.test.ts
+++ b/test/recorder.test.ts
@@ -214,6 +214,17 @@ describe('recorder', () => {
       // Assert
       expect(result).toEqual([]);
     });
+
+    it('Given a line that is not JSON, When the events of a session are read, Then it throws and names the file, not the line', () => {
+      // Arrange
+      const sut = eventsOf;
+      writeFileSync(events, '{"said": SECRET}\n');
+
+      // Act / Assert
+      expect(() => sut(home, 's-1')).toThrow(
+        new Error(`a line of ${events} is not JSON`),
+      );
+    });
   });
 
   describe('transcriptOf', () => {
```

3 tests fail:

- "Given a transcript with a broken line that is ended": a `SyntaxError` with a piece of the line, not the message that names the file.
- "Given a broken transcript of another session": `SyntaxError: Unterminated string in JSON`. The third argument is ignored.
- "Given a line that is not JSON, When the events of a session are read": the message of `JSON.parse`.

GUARD: the 26 other tests of the two files. With no filter, every row is given.

GREEN. Apply this diff:

```diff
diff --git a/src/meter.ts b/src/meter.ts
index 21c0559..1457418 100644
--- a/src/meter.ts
+++ b/src/meter.ts
@@ -1,7 +1,7 @@
 import { existsSync, globSync, readFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { isOpening, linesOf } from './hand-off.ts';
-import { transcriptOf } from './recorder.ts';
+import { parsedLine, transcriptOf } from './recorder.ts';
 
 type Usage = {
   readonly input_tokens: number;
@@ -30,10 +30,14 @@ export type SessionSpend = {
   readonly tokens: number | undefined;
 };
 
+type Session = Pick<SessionSpend, 'kind' | 'item' | 'name'>;
+
 const LINE_END = '\n';
 const TRANSCRIPT_END = '.jsonl';
 const SUB_AGENT_FILES = 'subagents/**/*.jsonl*';
 
+const everySession = (): boolean => true;
+
 const tokensIn = (usage: Usage): number =>
   usage.input_tokens +
   usage.output_tokens +
@@ -45,7 +49,7 @@ const entriesOf = (file: string): readonly Entry[] =>
   readFileSync(file, 'utf8')
     .split(LINE_END)
     .slice(0, -1)
-    .map((line): Entry => JSON.parse(line));
+    .map(parsedLine<Entry>(file));
 
 const callOf = ({ requestId, message, attachment }: Entry): Billed =>
   attachment?.came ?? { requestId, usage: message?.usage };
@@ -80,6 +84,7 @@ const tokensIfAny = (transcript: string | undefined): number | undefined =>
 export const spendOf = (
   home: string,
   path: string,
+  isWanted: (session: Session) => boolean = everySession,
 ): readonly SessionSpend[] => {
   const lines = linesOf(home, path);
   const openings = lines.filter(isOpening);
@@ -88,7 +93,11 @@ export const spendOf = (
     .map(({ name, fullId }) => {
       const opening = openings.find((line) => line.name === name);
       if (opening === undefined) throw new Error(`no launch line for ${name}`);
+      return { kind: opening.kind, item: opening.item, name, fullId };
+    })
+    .filter(isWanted)
+    .map(({ fullId, ...session }) => {
       const tokens = tokensIfAny(transcriptOf(home, fullId));
-      return { kind: opening.kind, item: opening.item, name, tokens };
+      return { ...session, tokens };
     });
 };
diff --git a/src/recorder.ts b/src/recorder.ts
index 7a1c487..2f59878 100644
--- a/src/recorder.ts
+++ b/src/recorder.ts
@@ -30,11 +30,24 @@ export const recordEvent = (
   );
 };
 
-export const readEvents = (home: string): readonly RecordedEvent[] =>
-  readFileSync(join(home, EVENTS_FILE), 'utf8')
+// The error of `JSON.parse` holds a piece of the line: a transcript can hold a secret.
+export const parsedLine =
+  <Entry>(file: string) =>
+  (line: string): Entry => {
+    try {
+      return JSON.parse(line);
+    } catch {
+      throw new Error(`a line of ${file} is not JSON`);
+    }
+  };
+
+export const readEvents = (home: string): readonly RecordedEvent[] => {
+  const events = join(home, EVENTS_FILE);
+  return readFileSync(events, 'utf8')
     .split(LINE_END)
     .filter((line) => line !== '')
-    .map((line): RecordedEvent => JSON.parse(line));
+    .map(parsedLine<RecordedEvent>(events));
+};
 
 export const eventsOf = (
   home: string,
```

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/recorder.test.ts test/meter.test.ts test/hook-copy.test.ts test/craft.test.ts test/silence.test.ts & c=$!; wait $a && wait $b && wait $c
```

96 tests pass, in 4 s.

### Commit

`feat: read the spend of chosen sessions, with no text of a broken line in the error`

## Part 4 — The stop at the cap

### Context

- `src/budget.ts`, new: the spend against the cap.
- `src/pause.ts`: `cutOpenRun`, shared by `cutRun` and the cap.
- `src/start.ts`: `stopAtCap` on each poll, and `capped` in `OUTCOMES`, `stopCauseOf` and `refuseStopped`.
- `src/cleanup.ts`: `leftoversOf` sees a cleanup stopped at its cap as over.
- `test/item-cap.test.ts`, new: an item.
- `test/cleanup-cap.test.ts`, new: a cleanup.

Small edits, all in the diffs:

| File | Change |
|---|---|
| src/journal.ts | the `capped` line; `cap?` on `retry` and `discard`; the stop cause `cap` |
| src/hand-off.ts | `openRun` closes on `capped`; `isCutCleanup` takes the stop cause `cap` too |
| src/scope.ts, src/project-state.ts | the standing `capped`; `blockedReasons` gives it as a blocked item |
| test/budget.test.ts, new | what `itemBudget` adds, with no session |
| test/spend.ts, new | `recordSpend` and `recordTranscript`: the transcript of a session, and the event that names it |
| test/scene.ts | `sessionIdOf(1)`: the full id the stub gives to the first launch; `scene.meanwhile(command, ...lines)` |
| test/scope.test.ts, test/project-state.test.ts, test/hand-off.test.ts | one or two cases each for `capped` |

```ts
// src/budget.ts, new
type Budget = { readonly spent: number; readonly cap: number };
type Excess = { readonly tokens?: number; readonly reason: string };             // no tokens: the spend cannot be read
itemBudget(home: string, project: Project, item: string): Budget
excessOf(home: string, project: Project, run: Run): Excess | undefined           // undefined under the cap
cappedOutcome(home: string, run: Run, excess: Excess): Transition | undefined
// src/pause.ts, new
cutOpenRun(host: { claude: string; home: string }, run: Run, cause: 'pause' | 'cap', outcomeOf: (run: Run) => Transition | undefined): Promise<void>
// what they use
stillUnsettled(home: string, run: Run): Run | undefined                          // src/hand-off.ts, reads the run again
changedCopyHalt(home: string, run: NamedRun): Transition | undefined             // src/hook-copy.ts
settleAfterExit(home: string, run: Run, pid: number | undefined): Promise<void>  // src/leftovers.ts
pendingDiscard(home: string, path: string): Discard | undefined                  // src/cleanup.ts
```

What a stop writes:

```
 an item                stop (cap) ─► capped  ─► settled        spend that cannot be read: blocked in place of capped
 cleanup, a discard     stop (cap) ─► blocked ─► settled        the item that waits for the cleanup
 cleanup, a merge       stop (cap) ─► settled                   the item is done: only the printed line
```

Facts:

- `spent >= cap` stops. The spend of an item adds all its launches, those before a fresh retry too, and never its cleanups. A cleanup has its own row and `system-cap`.
- The cap of an item is the highest of `item-cap` and of each `cap` on a `retry` or `discard` line of its runs. A `retry` line has no item: the state directory of the launch names it.
- `tokens` on a `capped` line is a floor for the spend, because Claude Code removes old transcripts.
- `tokens: undefined` on a row means no transcript yet: it adds nothing, and the session goes on.
- `excessOf` has the only `catch`. The error is printed and journaled. It covers each session, or one would go on with no cap.
- `claude agents` and `claude stop` take time: another start may end the run meanwhile. So `cutOpenRun` reads the run again after each one.
  `outcomeOf` is a function for the same reason: the owner may park an item while its cleanup stops, and `cappedOutcome` must then see it.
- A status always wins. `stopAtCap` gets `undefined` when it is there before the poll. When it comes during `claude stop`, `cutOpenRun` returns with no outcome, the run stays open, and the end of today does the rest.
- `stopAtCap` is a command and `silentRun` a query: the poll calls `silentRun` again after it.
- `isCutCleanup` alone would launch the cleanup again: `isCleanupOver` is what prevents it. A cleanup that a pause cut is still launched again.
- The status of a cleanup is looked for in its own lines only, up to its first `status` or `settled` line, as today.
- `refuseStopped` takes each standing line that has a `reason`: `blocked`, `capped`, `halted`.
- In mode `working` of the stub, the first session has no status until the test writes it, and `--resume` ends it finished. In mode `lost`, a cleanup writes no status.
- `endTurn` of test/session.ts and each session that ends in the stub record an event with the recorded transcript: 87,598 tokens. The last event of a session names its transcript, so it replaces a `recordSpend` made before.
- The reason of a capped item names `craftory retry --cap`, which comes in Part 5.

### TDD steps

RED. Apply this diff, then run test/budget.test.ts, test/item-cap.test.ts, test/cleanup-cap.test.ts, test/scope.test.ts, test/project-state.test.ts and test/hand-off.test.ts:

```diff
diff --git a/test/budget.test.ts b/test/budget.test.ts
new file mode 100644
index 0000000..f99b741
--- /dev/null
+++ b/test/budget.test.ts
@@ -0,0 +1,172 @@
+import { mkdtempSync, rmSync } from 'node:fs';
+import { tmpdir } from 'node:os';
+import { join } from 'node:path';
+import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { itemBudget } from '../src/budget.ts';
+import { appendEvent, type Transition } from '../src/journal.ts';
+import type { Project } from '../src/registry.ts';
+import { recordSpend } from './spend.ts';
+
+const TOY = '/work/toy';
+const PROJECT: Project = {
+  name: 'toy',
+  path: TOY,
+  backlog: 'BACKLOG.md',
+  engine: 'craft',
+  channel: 'remote-control',
+  policy: {},
+  caps: { item: 100, system: 5 },
+};
+
+const session = (name: string): Transition => ({
+  kind: 'session',
+  path: TOY,
+  name,
+  shortId: name,
+  fullId: name,
+});
+const launch = (item: string, name: string): readonly Transition[] => [
+  {
+    kind: 'launch',
+    path: TOY,
+    item,
+    name,
+    prompt: item,
+    flags: [],
+    approvals: {},
+    stateDir: `/runs/${name}`,
+  },
+  session(name),
+];
+const cleanup = (item: string, name: string): readonly Transition[] => [
+  {
+    kind: 'cleanup',
+    path: TOY,
+    item,
+    name,
+    prompt: 'clean',
+    stateDir: `/runs/${name}`,
+    cleans: '/runs/first',
+  },
+  session(name),
+];
+const retry = (name: string, cap?: number): Transition => ({
+  kind: 'retry',
+  path: TOY,
+  stateDir: `/runs/${name}`,
+  origin: 'cli',
+  ...(cap === undefined ? {} : { cap }),
+});
+const discard = (item: string, name: string, cap: number): Transition => ({
+  kind: 'discard',
+  path: TOY,
+  item,
+  stateDir: `/runs/${name}`,
+  origin: 'cli',
+  cap,
+});
+const capped = (item: string, tokens: number): Transition => ({
+  kind: 'capped',
+  path: TOY,
+  item,
+  tokens,
+  reason: 'at its cap',
+});
+
+describe('the budget of an item', () => {
+  let home: string;
+
+  const openJournal = (lines: readonly Transition[]): void => {
+    for (const line of lines) appendEvent(join(home, 'journal'), line);
+  };
+
+  beforeEach(() => {
+    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
+  });
+
+  afterEach(() => {
+    rmSync(home, { recursive: true, force: true });
+  });
+
+  it('Given two launches of an item, its cleanup, another item and a session with no transcript, When its budget is read, Then the two launches alone are added', () => {
+    // Arrange
+    const sut = itemBudget;
+    openJournal([
+      ...launch('T-001', 'first'),
+      ...cleanup('T-001', 'cleaner'),
+      ...launch('T-002', 'other'),
+      ...launch('T-001', 'second'),
+      ...launch('T-001', 'unread'),
+    ]);
+    recordSpend(home, 'first', 1);
+    recordSpend(home, 'cleaner', 10);
+    recordSpend(home, 'other', 100);
+    recordSpend(home, 'second', 1000);
+
+    // Act
+    const result = sut(home, PROJECT, 'T-001');
+
+    // Assert
+    expect(result).toEqual({ spent: 1001, cap: 100 });
+  });
+
+  it.each([
+    { given: 'no raise', raises: [retry('first')], cap: 100 },
+    { given: 'a raise by a retry', raises: [retry('first', 300)], cap: 300 },
+    {
+      given: 'a raise by a discard, then a retry with none',
+      raises: [discard('T-001', 'first', 400), retry('first')],
+      cap: 400,
+    },
+    {
+      given: 'a raise under the cap of the project',
+      raises: [retry('first', 50)],
+      cap: 100,
+    },
+    {
+      given: 'a raise of another item',
+      raises: [retry('other', 500), discard('T-002', 'other', 500)],
+      cap: 100,
+    },
+  ])(
+    'Given $given, When the budget of the item is read, Then its cap is $cap',
+    ({ raises, cap }) => {
+      // Arrange
+      const sut = itemBudget;
+      openJournal([
+        ...launch('T-001', 'first'),
+        ...launch('T-002', 'other'),
+        ...raises,
+      ]);
+
+      // Act
+      const result = sut(home, PROJECT, 'T-001');
+
+      // Assert
+      expect(result).toEqual({ spent: 0, cap });
+    },
+  );
+
+  it.each([
+    { given: 'with no transcript', tokens: undefined, spent: 120 },
+    { given: 'that spent more since', tokens: 150, spent: 150 },
+  ])(
+    'Given an item capped at 120 tokens $given, When its budget is read, Then its spend is $spent',
+    ({ tokens, spent }) => {
+      // Arrange
+      const sut = itemBudget;
+      openJournal([
+        ...launch('T-001', 'first'),
+        capped('T-001', 120),
+        capped('T-002', 900),
+      ]);
+      if (tokens !== undefined) recordSpend(home, 'first', tokens);
+
+      // Act
+      const result = sut(home, PROJECT, 'T-001');
+
+      // Assert
+      expect(result).toEqual({ spent, cap: 100 });
+    },
+  );
+});
diff --git a/test/cleanup-cap.test.ts b/test/cleanup-cap.test.ts
new file mode 100644
index 0000000..4e15011
--- /dev/null
+++ b/test/cleanup-cap.test.ts
@@ -0,0 +1,187 @@
+import { appendFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { afterEach, describe, expect, it, vi } from 'vitest';
+import type * as Journal from '../src/journal.ts';
+import { cutRun } from '../src/pause.ts';
+import { type Start, start } from '../src/start.ts';
+import {
+  type Cut,
+  cutAt,
+  nextPolls,
+  openScene,
+  RUN_ID,
+  type Scene,
+  toEnd,
+} from './scene.ts';
+
+vi.mock('../src/journal.ts', async (original) => {
+  const { withCuts } = await import('./scene.ts');
+  return withCuts(await original<typeof Journal>());
+});
+
+// The stub gives each session the recorded transcript: one turn of 87,598 tokens.
+const UNDER = { item: 20_000_000, system: 87_599 };
+const OVER = { item: 20_000_000, system: 87_598 };
+const NAME = 'toy-cleanup-T-001-2';
+const REASON = `${NAME} spent 87598 of 87598 tokens: craftory policy system-cap=<tokens> raises the cap of the next one`;
+const NOT_REMOVED =
+  'what the run of T-001 left is not removed: craftory retry T-001 discards it again';
+
+describe('a cleanup at its cap', () => {
+  let scene: Scene;
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const runWith = (caps: typeof OVER): Start => ({
+    ...scene.run,
+    project: { ...scene.run.project, caps },
+  });
+
+  // The first run of T-001 ended with its pull request closed: the owner discards it.
+  const openDiscard = async (): Promise<void> => {
+    scene = openScene('lost', 'CLOSED');
+    await toEnd(start(runWith(UNDER)));
+    scene.decide('MERGED');
+    const launch = scene.journal().find((line) => line.kind === 'launch');
+    scene.append({
+      kind: 'discard',
+      path: scene.path,
+      item: 'T-001',
+      stateDir: launch?.stateDir ?? '',
+      runId: RUN_ID,
+      origin: 'cli',
+    });
+  };
+
+  const kindsFromCleanup = (): readonly string[] => {
+    const kinds = scene.kinds();
+    return kinds.slice(kinds.indexOf('cleanup'));
+  };
+  const blockedReasons = () =>
+    scene
+      .journal()
+      .flatMap((line) => (line.kind === 'blocked' ? [line.reason] : []));
+
+  it('Given a cleanup after a merge, When it is at its cap, Then it is stopped and told, the next items are built, and no later start launches it again', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('lost');
+    const run = runWith(OVER);
+
+    // Act
+    const first = await toEnd(sut(run));
+    const later = [await toEnd(sut(run)), await toEnd(sut(run))];
+
+    // Assert
+    expect([first, ...later]).toEqual(['ended', 'ended', 'ended']);
+    expect(kindsFromCleanup().slice(0, 5)).toEqual([
+      'cleanup',
+      'session',
+      'stop',
+      'settled',
+      'launch',
+    ]);
+    expect(scene.printed()).toContain(`${NAME} stops: ${REASON}`);
+    expect(scene.cleanups()).toHaveLength(1);
+    expect(scene.launchesOf('T-003')).toHaveLength(1);
+    expect(scene.kinds()).not.toContain('capped');
+    expect(blockedReasons()).toEqual([]);
+  });
+
+  it('Given a cleanup after a discard, When it is at its cap, Then its item is blocked with the reason and no later start launches it again', async () => {
+    // Arrange
+    const sut = start;
+    await openDiscard();
+    const run = runWith(OVER);
+
+    // Act
+    const first = await toEnd(sut(run));
+    const later = [await toEnd(sut(run)), await toEnd(sut(run))];
+
+    // Assert
+    expect([first, ...later]).toEqual(['ended', 'ended', 'ended']);
+    expect(kindsFromCleanup().slice(0, 5)).toEqual([
+      'cleanup',
+      'session',
+      'stop',
+      'blocked',
+      'settled',
+    ]);
+    expect(blockedReasons().at(-1)).toBe(REASON);
+    expect(scene.kinds()).not.toContain('capped');
+    expect(scene.cleanups()).toHaveLength(1);
+    expect(scene.launchesOf('T-001')).toHaveLength(1);
+  });
+
+  it('Given a cleanup after a discard, When an event cannot be read, Then its item is blocked with the file and nothing else', async () => {
+    // Arrange
+    const sut = start;
+    await openDiscard();
+    const events = join(scene.home, 'events');
+
+    // Act
+    const started = toEnd(sut(runWith(UNDER)));
+    await nextPolls(0);
+    appendFileSync(events, '{"said": SECRET}\n');
+    await started;
+
+    // Assert
+    expect(blockedReasons().at(-1)).toBe(
+      `the spend of ${NAME} cannot be read: a line of ${events} is not JSON`,
+    );
+  });
+
+  it('Given a cleanup under its cap that a pause cut, When start comes again, Then a new one is launched', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('lost');
+    const run = runWith(UNDER);
+    const started = toEnd(sut(run));
+    await nextPolls(1);
+    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });
+    await cutRun(run.claude, scene.home, run.project);
+    await started;
+    scene.answerAs('faithful');
+
+    // Act
+    const end = await toEnd(sut(run));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(scene.cleanups()).toHaveLength(2);
+  });
+
+  it.each<Cut & { readonly end: string; readonly blocked: number }>([
+    { when: 'before', line: 5, kind: 'stop', end: 'ended', blocked: 2 },
+    { when: 'after', line: 5, kind: 'stop', end: NOT_REMOVED, blocked: 1 },
+    { when: 'before', line: 6, kind: 'blocked', end: NOT_REMOVED, blocked: 1 },
+    { when: 'after', line: 6, kind: 'blocked', end: 'ended', blocked: 2 },
+    { when: 'before', line: 7, kind: 'settled', end: 'ended', blocked: 2 },
+    { when: 'after', line: 7, kind: 'settled', end: 'ended', blocked: 2 },
+  ])(
+    'Given craftory killed $when the line $kind of a cleanup at its cap, When it is started again, Then it ends with "$end" and launches no other cleanup',
+    async ({ end, blocked, ...cut }) => {
+      // Arrange
+      const sut = start;
+      await openDiscard();
+      cutAt(cut);
+      const killed = await toEnd(sut(runWith(OVER)));
+      cutAt(undefined);
+
+      // Act
+      const result = await toEnd(sut(runWith(OVER)));
+
+      // Assert
+      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
+      expect(result).toBe(end);
+      expect(blockedReasons()).toHaveLength(blocked);
+      expect(scene.kinds().filter((kind) => kind === 'settled')).toHaveLength(
+        2,
+      );
+      expect(scene.cleanups()).toHaveLength(1);
+      expect(scene.launchesOf('T-001')).toHaveLength(1);
+    },
+  );
+});
diff --git a/test/hand-off.test.ts b/test/hand-off.test.ts
index 318e469..e8d8273 100644
--- a/test/hand-off.test.ts
+++ b/test/hand-off.test.ts
@@ -76,6 +76,12 @@ const STATUS = { kind: 'unknown', line: 'cut' } as const;
 const REFUSED = { item: 'T-001', reason: 'cut' } as const;
 const OUTCOMES = [
   (path: string): Transition => ({ kind: 'blocked', path, ...REFUSED }),
+  (path: string): Transition => ({
+    kind: 'capped',
+    path,
+    tokens: 20,
+    ...REFUSED,
+  }),
   (path: string): Transition => ({ kind: 'halted', path, ...REFUSED }),
   (path: string): Transition => ({
     kind: 'awaiting-merge',
diff --git a/test/item-cap.test.ts b/test/item-cap.test.ts
new file mode 100644
index 0000000..efbb0f9
--- /dev/null
+++ b/test/item-cap.test.ts
@@ -0,0 +1,318 @@
+import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import type * as Journal from '../src/journal.ts';
+import type { Transition } from '../src/journal.ts';
+import { cutRun } from '../src/pause.ts';
+import { type Start, start } from '../src/start.ts';
+import { calls } from './claude.ts';
+import {
+  type Cut,
+  cutAt,
+  nextPolls,
+  openScene,
+  PULL_REQUEST,
+  type Scene,
+  sessionIdOf,
+  toEnd,
+} from './scene.ts';
+import { endTurn, stateDirIn, writeStatus } from './session.ts';
+import { recordSpend, recordTranscript } from './spend.ts';
+
+vi.mock('../src/journal.ts', async (original) => {
+  const { withCuts } = await import('./scene.ts');
+  return withCuts(await original<typeof Journal>());
+});
+
+const NAME = 'toy-T-001-1';
+const FIRST_ID = sessionIdOf(1);
+const CAPS = { item: 10, system: 1_000_000 };
+const REASON =
+  '20 of 10 tokens spent: craftory retry --cap <tokens> T-001 raises its cap';
+const FINISHED = `FINISHED ${PULL_REQUEST}`;
+const BROKEN_LINE = '{"said": SECRET}\n';
+
+describe('an item at its cap', () => {
+  let scene: Scene;
+  let run: Start;
+
+  beforeEach(() => {
+    scene = openScene('working');
+    run = { ...scene.run, project: { ...scene.run.project, caps: CAPS } };
+  });
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const firstLaunch = () => scene.launchesOf('T-001')[0] ?? [];
+  const stops = () =>
+    calls(scene.root).filter(({ args }) => args[0] === 'stop');
+  const kindsFromStart = () => scene.kinds().slice(3);
+  const countOf = (kind: string): number =>
+    scene.kinds().filter((other) => other === kind).length;
+
+  // A promise returned as it is would be awaited with the set-up.
+  type Building = { readonly end: Promise<string> };
+
+  const openBuilding = async (): Promise<Building> => {
+    const end = toEnd(start(run));
+    await nextPolls(0);
+    return { end };
+  };
+
+  it.each([
+    { tokens: 9, stopped: 0 },
+    { tokens: 10, stopped: 1 },
+  ])(
+    'Given a cap of 10 tokens and a session that spent $tokens, When one poll is over, Then it was stopped $stopped times',
+    async ({ tokens, stopped }) => {
+      // Arrange
+      const sut = start;
+      const end = toEnd(sut(run));
+      await nextPolls(0);
+      recordSpend(scene.home, FIRST_ID, tokens);
+
+      // Act
+      await vi.advanceTimersByTimeAsync(1000);
+
+      // Assert
+      expect(stops()).toHaveLength(stopped);
+      expect(countOf('capped')).toBe(stopped);
+      writeStatus(firstLaunch(), 'BLOCKED build: tests are red\n');
+      await end;
+    },
+  );
+
+  it('Given a session over its cap, When start waits for it, Then the item is capped and settled, start says why, and no other item is launched', async () => {
+    // Arrange
+    const sut = start;
+    recordSpend(scene.home, FIRST_ID, 20);
+
+    // Act
+    const end = await toEnd(sut(run));
+
+    // Assert
+    expect(end).toBe(`T-001 is capped: ${REASON}`);
+    expect(kindsFromStart()).toEqual([
+      'start',
+      'launch',
+      'session',
+      'stop',
+      'capped',
+      'settled',
+      'state',
+    ]);
+    expect(scene.journal()).toContainEqual(
+      expect.objectContaining({ kind: 'stop', cause: 'cap' }),
+    );
+    expect(scene.journal()).toContainEqual({
+      kind: 'capped',
+      path: scene.path,
+      item: 'T-001',
+      tokens: 20,
+      reason: REASON,
+      at: expect.any(String),
+    });
+    expect(scene.printed()).toContain(`${NAME} stops: ${REASON}`);
+    expect(scene.printed()).toContainEqual(
+      expect.stringContaining(`toy is waiting: T-001 is capped: ${REASON}`),
+    );
+  });
+
+  it('Given a session over its cap whose status is written, When the poll comes, Then the status wins', async () => {
+    // Arrange
+    const { end } = await openBuilding();
+    recordSpend(scene.home, FIRST_ID, 20);
+
+    // Act
+    endTurn(firstLaunch(), FIRST_ID);
+    writeStatus(firstLaunch(), `${FINISHED}\n`);
+    await end;
+
+    // Assert
+    expect(kindsFromStart().slice(0, 7)).toEqual([
+      'start',
+      'launch',
+      'session',
+      'status',
+      'done',
+      'stop',
+      'settled',
+    ]);
+    expect(countOf('capped')).toBe(0);
+  });
+
+  it('Given a session that writes its status while claude stops it at its cap, When start goes on, Then the status wins', async () => {
+    // Arrange
+    const { end } = await openBuilding();
+    recordSpend(scene.home, FIRST_ID, 20);
+    const status = join(stateDirIn(firstLaunch()), 'status');
+    const stub = readFileSync(run.claude, 'utf8');
+    writeFileSync(
+      run.claude,
+      stub.replace(
+        'exec',
+        () => `[ "$1" = stop ] && echo '${FINISHED}' > '${status}'\nexec`,
+      ),
+    );
+
+    // Act
+    await end;
+
+    // Assert
+    expect(kindsFromStart().slice(3, 7)).toEqual([
+      'stop',
+      'status',
+      'done',
+      'stop',
+    ]);
+    expect(countOf('capped')).toBe(0);
+  });
+
+  it.each([
+    { given: 'no event', setUp: () => undefined },
+    {
+      given: 'a transcript that is not there',
+      setUp: () => recordTranscript(scene.home, FIRST_ID, undefined),
+    },
+  ])(
+    'Given a session with $given, When three polls are over, Then it is not stopped',
+    async ({ setUp }) => {
+      // Arrange
+      const { end } = await openBuilding();
+      setUp();
+
+      // Act
+      await nextPolls(3);
+
+      // Assert
+      expect(stops()).toEqual([]);
+      writeStatus(firstLaunch(), 'BLOCKED build: tests are red\n');
+      await end;
+    },
+  );
+
+  it.each([
+    {
+      given: 'transcript',
+      file: () => join(scene.home, `${FIRST_ID}.jsonl`),
+      breakIt: () => {
+        recordTranscript(scene.home, FIRST_ID, BROKEN_LINE);
+      },
+    },
+    {
+      given: 'events file',
+      file: () => join(scene.home, 'events'),
+      breakIt: () => appendFileSync(join(scene.home, 'events'), BROKEN_LINE),
+    },
+  ])(
+    'Given a broken line in the $given, When the poll comes, Then the session is stopped, the item is blocked, and no text of the line is told',
+    async ({ file, breakIt }) => {
+      // Arrange
+      const { end } = await openBuilding();
+      const reason = `the spend of ${NAME} cannot be read: a line of ${file()} is not JSON`;
+
+      // Act
+      breakIt();
+      const ended = await end;
+
+      // Assert
+      expect(ended).toBe(`T-001 is blocked: ${reason}`);
+      expect(kindsFromStart().slice(3)).toEqual([
+        'stop',
+        'blocked',
+        'settled',
+        'state',
+      ]);
+      expect(
+        JSON.stringify([ended, scene.journal(), scene.printed()]),
+      ).not.toContain('SECRET');
+    },
+  );
+
+  // Another process ended the run, then the owner raised its cap.
+  const raisedMeanwhile = (): readonly Transition[] => {
+    const { path } = scene;
+    const stateDir = stateDirIn(firstLaunch());
+    return [
+      { kind: 'blocked', path, item: 'T-001', reason: 'cut' },
+      { kind: 'settled', path, stateDir },
+      { kind: 'retry', path, stateDir, origin: 'cli', cap: 1000 },
+    ];
+  };
+
+  it.each([
+    { command: 'agents', causes: [] },
+    { command: 'stop', causes: ['cap'] },
+  ])(
+    'Given a run ended and retried while `claude $command` answers, When its session is stopped at its cap, Then the retry is not capped',
+    async ({ command, causes }) => {
+      // Arrange
+      const { end } = await openBuilding();
+      recordSpend(scene.home, FIRST_ID, 20);
+      scene.meanwhile(command, ...raisedMeanwhile());
+
+      // Act
+      await nextPolls(1);
+
+      // Assert
+      const stopLines = scene.journal().filter((line) => line.kind === 'stop');
+      expect(countOf('retry')).toBe(1);
+      expect(countOf('capped')).toBe(0);
+      expect(stopLines.map(({ cause }) => cause)).toEqual(causes);
+      writeStatus(firstLaunch(), 'BLOCKED build: tests are red\n');
+      await end;
+    },
+  );
+
+  it('Given a session over its cap, When the project is paused now, Then the run is settled once and the item is not capped', async () => {
+    // Arrange
+    const sut = cutRun;
+    const { end } = await openBuilding();
+    recordSpend(scene.home, FIRST_ID, 20);
+
+    // Act
+    await sut(run.claude, scene.home, run.project);
+    await end;
+
+    // Assert
+    expect(countOf('settled')).toBe(1);
+    expect(countOf('capped')).toBe(0);
+  });
+
+  it.each<Cut>([
+    { when: 'before', line: 4, kind: 'stop' },
+    { when: 'after', line: 4, kind: 'stop' },
+    { when: 'before', line: 5, kind: 'capped' },
+    { when: 'after', line: 5, kind: 'capped' },
+    { when: 'before', line: 6, kind: 'settled' },
+    { when: 'after', line: 6, kind: 'settled' },
+  ])(
+    'Given craftory killed $when the line $kind of a stop at the cap, When it is started again, Then the item is capped and settled once, and nothing is resumed or launched',
+    async (cut) => {
+      // Arrange
+      const sut = start;
+      recordSpend(scene.home, FIRST_ID, 20);
+      cutAt(cut);
+      const killed = await toEnd(sut(run));
+      cutAt(undefined);
+
+      // Act
+      const end = await toEnd(sut(run));
+
+      // Assert
+      const launches = calls(scene.root).filter(
+        ({ args }) => args[0] === '--bg',
+      );
+      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
+      expect(end).toBe('ended');
+      expect(countOf('capped')).toBe(1);
+      expect(countOf('settled')).toBe(1);
+      expect(launches).toHaveLength(1);
+      expect(scene.printed()).toContainEqual(
+        expect.stringContaining('toy is waiting: T-001 is capped'),
+      );
+    },
+  );
+});
diff --git a/test/project-state.test.ts b/test/project-state.test.ts
index 1043245..9a1cfad 100644
--- a/test/project-state.test.ts
+++ b/test/project-state.test.ts
@@ -47,6 +47,14 @@ const skip = (item: string) =>
   at({ kind: 'skip', path: TOY, item, origin: 'cli' });
 const blocked = (item: string) =>
   at({ kind: 'blocked', path: TOY, item, reason: 'tests are red' });
+const capped = (item: string) =>
+  at({
+    kind: 'capped',
+    path: TOY,
+    item,
+    tokens: 20,
+    reason: '20 of 10 tokens spent',
+  });
 const halted = (item: string, path = TOY) =>
   at({ kind: 'halted', path, item, reason: 'its cause' });
 const awaitingMerge = (item: string) =>
@@ -209,6 +217,20 @@ describe('restingState', () => {
         'T-001 is blocked: tests are red; T-002 is blocked: tests are red',
       ),
     },
+    {
+      given: 'all parked, T-001 capped and T-002 blocked',
+      events: [...allParked, capped('T-001'), blocked('T-002')],
+      expected: blockedOn(
+        'T-001 is capped: 20 of 10 tokens spent; T-002 is blocked: tests are red',
+      ),
+    },
+    {
+      given: 'T-001 capped and its dependent accepted',
+      events: [...allParked, capped('T-001'), accept('T-003')],
+      expected: stalledOn(
+        'T-001 is capped: 20 of 10 tokens spent; T-003 depends on T-001 (capped)',
+      ),
+    },
     {
       given: 'all parked and a ticked item blocked',
       events: [...allParked, blocked('T-000')],
diff --git a/test/scene.ts b/test/scene.ts
index f0691c8..9eda969 100644
--- a/test/scene.ts
+++ b/test/scene.ts
@@ -53,6 +53,10 @@ export const CAPS = { item: 20_000_000, system: 1_000_000 };
 export const promptOf = (item: string): string =>
   `${CRAFT_COMMAND} ${POLICY_FLAGS} ${item}`;
 
+// The stub gives this id to the session of the launch of this number.
+export const sessionIdOf = (session: number): string =>
+  `aaaaaaa${session}${FULL_ID.slice(8)}`;
+
 // The kill comes at this line of the journal, counted from `cutAt`.
 const cutting: { cut: Cut | undefined; lines: number } = {
   cut: undefined,
@@ -135,8 +139,8 @@ export const openScene = (mode: string, state = 'MERGED') => {
   const attach = (session: number) => {
     const attached = startProcess();
     const stopped = join(root, 'stopped');
-    const id = `aaaaaaa${session}`;
-    const sessionId = `${id}${FULL_ID.slice(id.length)}`;
+    const sessionId = sessionIdOf(session);
+    const id = sessionId.slice(0, 8);
     const listing = JSON.stringify([{ id, sessionId, pid: attached.pid }]);
     const stub = readFileSync(run.claude, 'utf8');
     writeFileSync(
@@ -153,9 +157,29 @@ export const openScene = (mode: string, state = 'MERGED') => {
     };
   };
 
+  // The lines of another process come once, while `claude` answers this command.
+  const meanwhile = (command: string, ...events: readonly Transition[]) => {
+    const lines = join(root, 'meanwhile');
+    const at = new Date().toISOString();
+    writeFileSync(
+      lines,
+      events.map((event) => `${JSON.stringify({ ...event, at })}\n`).join(''),
+    );
+    const write = `cat '${lines}' >> '${journalFile}'; : > '${lines}'`;
+    const stub = readFileSync(run.claude, 'utf8');
+    writeFileSync(
+      run.claude,
+      stub.replace(
+        'exec',
+        () => `[ "$1" = ${command} ] && { ${write}; }\nexec`,
+      ),
+    );
+  };
+
   return {
     root,
     home,
+    meanwhile,
     path,
     run,
     append,
diff --git a/test/scope.test.ts b/test/scope.test.ts
index 1ef2a3e..2485ce8 100644
--- a/test/scope.test.ts
+++ b/test/scope.test.ts
@@ -40,6 +40,14 @@ const awaitingMerge = order('awaiting-merge', 'T-001');
 const blocked = order('blocked', 'T-001');
 const skip = order('skip', 'T-001');
 const halted = order('halted', 'T-001');
+const capped: JournalEvent = {
+  kind: 'capped',
+  path: TOY,
+  item: 'T-001',
+  tokens: 20,
+  reason: '20 of 10 tokens spent',
+  at: '2026-01-01T00:00:00.000Z',
+};
 const launch: JournalEvent = {
   kind: 'launch',
   path: TOY,
@@ -89,6 +97,11 @@ describe('standingOf', () => {
       events: [accept, blocked],
       standing: 'blocked',
     },
+    {
+      given: 'an accept then a capped',
+      events: [accept, capped],
+      standing: 'capped',
+    },
     {
       given: 'an accept then a skip',
       events: [accept, skip],
diff --git a/test/spend.ts b/test/spend.ts
new file mode 100644
index 0000000..5a59036
--- /dev/null
+++ b/test/spend.ts
@@ -0,0 +1,34 @@
+import { writeFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { recordEvent } from '../src/recorder.ts';
+
+// What the hook of a session leaves. No content: the transcript is not there.
+export const recordTranscript = (
+  home: string,
+  fullId: string,
+  content: string | undefined,
+): string => {
+  const transcript = join(home, `${fullId}.jsonl`);
+  if (content !== undefined) writeFileSync(transcript, content);
+  recordEvent(
+    home,
+    JSON.stringify({ session_id: fullId, transcript_path: transcript }),
+  );
+  return transcript;
+};
+
+// The transcript of a session that made one billed turn.
+export const recordSpend = (
+  home: string,
+  fullId: string,
+  tokens: number,
+): string => {
+  const usage = {
+    input_tokens: tokens,
+    output_tokens: 0,
+    cache_read_input_tokens: 0,
+    cache_creation_input_tokens: 0,
+  };
+  const turn = { requestId: 'request-1', message: { usage } };
+  return recordTranscript(home, fullId, `${JSON.stringify(turn)}\n`);
+};
```

- test/budget.test.ts: the module `../src/budget.ts` does not exist.
- "a session that spent 10, When one poll is over": there is no stop.
- "Given a session over its cap, When start waits for it", the six kills of an item, the two cleanups at their cap and the six kills of a cleanup: the start is `still waiting` after 150 polls.
- "Given a session that writes its status while claude stops it at its cap": nothing stops it.
- "Given a broken line in the transcript": `still waiting`. "in the events file": start itself ends with the error of the read, and the session goes on.
- "Given a run ended and retried while `claude $command` answers", twice: `claude` is not called, so there is no `retry` line.
- "Given a cleanup after a discard, When an event cannot be read": no line of the cleanup is journaled.
- test/scope.test.ts, test/project-state.test.ts and test/hand-off.test.ts, 4 tests: `capped` sets no standing, gives no reason, and is no outcome.
- 26 failed and 136 passed, with test/budget.test.ts not loaded.

GUARD, 6 tests of the two new cap files:

- a session that spent 9 of 10 tokens, one with no event, and one whose transcript is not there: nothing stops a session today.
- a status that is there before the poll: it ends the run today.
- a run over its cap that `pause --now` cuts: the pause does it today.
- a cleanup under its cap that a pause cut: the next start launches a new one today.

GREEN. Apply this diff:

```diff
diff --git a/src/budget.ts b/src/budget.ts
new file mode 100644
index 0000000..b3009a7
--- /dev/null
+++ b/src/budget.ts
@@ -0,0 +1,122 @@
+import { capsOf } from './caps.ts';
+import { pendingDiscard } from './cleanup.ts';
+import { linesOf, type Run } from './hand-off.ts';
+import type { JournalEvent, Transition } from './journal.ts';
+import { type SessionSpend, spendOf } from './meter.ts';
+import { printable } from './printable.ts';
+import type { Project } from './registry.ts';
+
+export type Budget = { readonly spent: number; readonly cap: number };
+
+export type Excess = {
+  // None when the spend cannot be read.
+  readonly tokens?: number;
+  readonly reason: string;
+};
+
+const isReached = ({ spent, cap }: Budget): boolean => spent >= cap;
+
+const raiseHint = (item: string): string =>
+  `craftory retry --cap <tokens> ${item} raises its cap`;
+
+// A session with no transcript is unknown, not zero: only what is known is compared.
+const sumOf = (rows: readonly SessionSpend[]): number =>
+  rows.reduce((sum, { tokens = 0 }) => sum + tokens, 0);
+
+// A retry line has no item: its state directory names the launch it opens again.
+const raisesOf = (
+  lines: readonly JournalEvent[],
+  item: string,
+): readonly number[] => {
+  const stateDirs = lines
+    .filter((line) => line.kind === 'launch')
+    .filter((line) => line.item === item)
+    .map(({ stateDir }) => stateDir);
+  return lines
+    .filter((line) => line.kind === 'retry' || line.kind === 'discard')
+    .filter(({ stateDir }) => stateDirs.includes(stateDir))
+    .flatMap(({ cap }) => cap ?? []);
+};
+
+// Claude Code removes old transcripts: the line of a stop at the cap keeps its figure.
+const cappedTokensOf = (
+  lines: readonly JournalEvent[],
+  item: string,
+): readonly number[] =>
+  lines
+    .filter((line) => line.kind === 'capped')
+    .filter((line) => line.item === item)
+    .map(({ tokens }) => tokens);
+
+// The runs before a fresh retry count too, or each fresh retry would have a whole new cap.
+export const itemBudget = (
+  home: string,
+  project: Project,
+  item: string,
+): Budget => {
+  const { path } = project;
+  const lines = linesOf(home, path);
+  const rows = spendOf(
+    home,
+    path,
+    (session) => session.kind === 'launch' && session.item === item,
+  );
+  return {
+    spent: Math.max(sumOf(rows), ...cappedTokensOf(lines, item)),
+    cap: Math.max(capsOf(project).item, ...raisesOf(lines, item)),
+  };
+};
+
+const itemExcess = (
+  home: string,
+  project: Project,
+  { item }: Run,
+): Excess | undefined => {
+  const budget = itemBudget(home, project, item);
+  if (!isReached(budget)) return undefined;
+  const { spent, cap } = budget;
+  const reason = `${spent} of ${cap} tokens spent: ${raiseHint(item)}`;
+  return { tokens: spent, reason };
+};
+
+const cleanupExcess = (
+  home: string,
+  project: Project,
+  { path, name }: Run,
+): Excess | undefined => {
+  const cap = capsOf(project).system;
+  const rows = spendOf(home, path, (session) => session.name === name);
+  const spent = sumOf(rows);
+  if (!isReached({ spent, cap })) return undefined;
+  const reason = `${name} spent ${spent} of ${cap} tokens: craftory policy system-cap=<tokens> raises the cap of the next one`;
+  return { tokens: spent, reason };
+};
+
+// Undefined under the cap. A session whose spend cannot be read would go on with no cap.
+export const excessOf = (
+  home: string,
+  project: Project,
+  run: Run,
+): Excess | undefined => {
+  const read = run.cleans === undefined ? itemExcess : cleanupExcess;
+  try {
+    return read(home, project, run);
+  } catch (error) {
+    const { message } = error as Error;
+    const reason = `the spend of ${run.name} cannot be read: ${message}`;
+    return { reason: printable(reason) };
+  }
+};
+
+// After a merge the item is done: a cleanup that is stopped changes nothing for it.
+export const cappedOutcome = (
+  home: string,
+  { path, item, cleans }: Run,
+  { tokens, reason }: Excess,
+): Transition | undefined => {
+  if (cleans !== undefined && pendingDiscard(home, path) === undefined)
+    return undefined;
+  if (cleans !== undefined || tokens === undefined)
+    return { kind: 'blocked', path, item, reason };
+  return { kind: 'capped', path, item, tokens, reason };
+};
diff --git a/src/cleanup.ts b/src/cleanup.ts
index 152813c..8186cf3 100644
--- a/src/cleanup.ts
+++ b/src/cleanup.ts
@@ -64,25 +64,36 @@ const promptFor = ({ run, runId, cause }: NamedLeftovers): string =>
     reportWith('BLOCKED cleanup: <reason>'),
   ].join(LINE_END);
 
-// The status of the last cleanup of a run. A cleanup that was cut, or never started, has none.
+// The lines of the last cleanup of a run, up to its end. A cleanup that never started has none.
 // A new discard asks for a new cleanup.
-const cleanupStatus = (
+const cleanupLines = (
   home: string,
   { path, stateDir }: Run,
-): Status | undefined => {
+): readonly JournalEvent[] => {
   const events = linesOf(home, path);
   const last = events.findLastIndex(
     (event) =>
       (event.kind === 'cleanup' && event.cleans === stateDir) ||
       (event.kind === 'discard' && event.stateDir === stateDir),
   );
-  if (events[last]?.kind !== 'cleanup') return undefined;
-  const end = events
-    .slice(last)
-    .find(({ kind }) => kind === 'status' || kind === 'settled');
-  return end?.kind === 'status' ? end.status : undefined;
+  if (events[last]?.kind !== 'cleanup') return [];
+  const lines = events.slice(last);
+  const end = lines.findIndex(
+    ({ kind }) => kind === 'status' || kind === 'settled',
+  );
+  return lines.slice(0, end + 1);
 };
 
+const cleanupStatus = (home: string, run: Run): Status | undefined =>
+  cleanupLines(home, run).find((line) => line.kind === 'status')?.status;
+
+// One that was stopped at its cap would spend as much again.
+const isCleanupOver = (home: string, run: Run): boolean =>
+  cleanupLines(home, run).some(
+    (line) =>
+      line.kind === 'status' || (line.kind === 'stop' && line.cause === 'cap'),
+  );
+
 export const discardOf = (
   home: string,
   { path, stateDir }: Run,
@@ -132,8 +143,7 @@ export const leftoversOf = (
     discard === undefined
       ? mergedByOwner(home, path)
       : lastRunOf(home, path, discard.item);
-  if (run === undefined || cleanupStatus(home, run) !== undefined)
-    return undefined;
+  if (run === undefined || isCleanupOver(home, run)) return undefined;
   if (discard !== undefined)
     return { run, runId: discard.runId, cause: 'discard' };
   return { run, runId: findRunId(home, run), cause: 'merge' };
diff --git a/src/hand-off.ts b/src/hand-off.ts
index 7f3c156..143ec02 100644
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -28,6 +28,7 @@ export type Run = HandOff & {
 export const isOpening = (event: JournalEvent): event is Opening =>
   event.kind === 'launch' || event.kind === 'cleanup';
 
+const CLOSINGS: readonly string[] = ['status', 'blocked', 'capped', 'halted'];
 const LOOKS = 10;
 const LOOK_INTERVAL_MS = 1000;
 
@@ -124,18 +125,17 @@ export const stillUnsettled = (
   return isSame ? last : undefined;
 };
 
-// `craftory pause --now` blocks no item when it cuts a cleanup: its stop line is the only sign.
+const isCut = (event: JournalEvent): boolean =>
+  event.kind === 'stop' && (event.cause === 'pause' || event.cause === 'cap');
+
+// A cut can block no item when it stops a cleanup: its stop line is the only sign.
 export const isCutCleanup = ({ cleans, since, stateDir }: HandOff): boolean =>
-  cleans !== undefined &&
-  !holdsStatus(stateDir) &&
-  since.some((event) => event.kind === 'stop' && event.cause === 'pause');
+  cleans !== undefined && !holdsStatus(stateDir) && since.some(isCut);
 
 export const openRun = (home: string, path: string): Run | undefined => {
   const run = unsettledRun(home, path);
   if (run === undefined || isCutCleanup(run)) return undefined;
-  const closed = run.since.some(
-    ({ kind }) => kind === 'status' || kind === 'blocked' || kind === 'halted',
-  );
+  const closed = run.since.some(({ kind }) => CLOSINGS.includes(kind));
   return closed ? undefined : run;
 };
 
diff --git a/src/journal.ts b/src/journal.ts
index 1334925..45b214c 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -6,7 +6,7 @@ import type { Status } from './status.ts';
 export type Origin = 'cli';
 
 export type StopCause =
-  'status' | 'pause' | 'copy' | 'retry' | 'discard' | 'halt';
+  'status' | 'pause' | 'cap' | 'copy' | 'retry' | 'discard' | 'halt';
 
 export type ResumeCause = 'crash' | 'retry';
 
@@ -60,6 +60,8 @@ export type Transition =
       readonly stateDir: string;
       readonly origin: Origin;
       readonly message?: string;
+      // The cap of the item from this order on.
+      readonly cap?: number;
     }
   | {
       // The order to remove what the run in this state directory left, then to build its item again.
@@ -70,6 +72,7 @@ export type Transition =
       // None when the session named no run: nothing can be told to remove what it left.
       readonly runId?: string;
       readonly origin: Origin;
+      readonly cap?: number;
     }
   | {
       // The launch of a system session. `cleans` is the state directory of the run it cleans.
@@ -105,6 +108,13 @@ export type Transition =
       readonly item: string;
       readonly reason: string;
     }
+  | {
+      readonly kind: 'capped';
+      readonly path: string;
+      readonly item: string;
+      readonly tokens: number;
+      readonly reason: string;
+    }
   | {
       readonly kind: 'halted';
       readonly path: string;
diff --git a/src/pause.ts b/src/pause.ts
index 17d684f..3159a65 100644
--- a/src/pause.ts
+++ b/src/pause.ts
@@ -1,4 +1,4 @@
-import { openRun, type Run } from './hand-off.ts';
+import { openRun, type Run, stillUnsettled } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { changedCopyHalt } from './hook-copy.ts';
 import { appendEvent, type Transition } from './journal.ts';
@@ -15,6 +15,25 @@ const blockedByCut = ({ path, item, cleans }: Run): Transition | undefined =>
     ? { kind: 'blocked', path, item, reason: CUT }
     : undefined;
 
+type Host = { readonly claude: string; readonly home: string };
+
+// `claude` takes time: another start may have ended the run, and a status that came wins.
+export const cutOpenRun = async (
+  { claude, home }: Host,
+  run: Run,
+  cause: 'pause' | 'cap',
+  outcomeOf: (run: Run) => Transition | undefined,
+): Promise<void> => {
+  const pid = pidOf(claude, run.fullId);
+  if (stillUnsettled(home, run) === undefined) return;
+  stopSession(claude, home, run, cause);
+  if (holdsStatus(run.stateDir) || stillUnsettled(home, run) === undefined)
+    return;
+  const outcome = changedCopyHalt(home, run) ?? outcomeOf(run);
+  if (outcome !== undefined) appendEvent(journalPath(home), outcome);
+  await settleAfterExit(home, run, pid);
+};
+
 export const cutRun = async (
   claude: string,
   home: string,
@@ -22,10 +41,5 @@ export const cutRun = async (
 ): Promise<void> => {
   const run = openRun(home, path);
   if (run === undefined || holdsStatus(run.stateDir)) return;
-  const pid = pidOf(claude, run.fullId);
-  stopSession(claude, home, run, 'pause');
-  if (holdsStatus(run.stateDir)) return;
-  const outcome = changedCopyHalt(home, run) ?? blockedByCut(run);
-  if (outcome !== undefined) appendEvent(journalPath(home), outcome);
-  await settleAfterExit(home, run, pid);
+  await cutOpenRun({ claude, home }, run, 'pause', blockedByCut);
 };
diff --git a/src/project-state.ts b/src/project-state.ts
index 9bd7fc4..7b8f410 100644
--- a/src/project-state.ts
+++ b/src/project-state.ts
@@ -85,8 +85,9 @@ export const heldState = (
 const blockedReasons = ({ events, path, items }: Scope): readonly string[] =>
   items.flatMap(({ done, id }) => {
     const last = standingEvent(events, path, id);
-    if (done || last?.kind !== 'blocked') return [];
-    return [`${id} is blocked: ${last.reason}`];
+    if (done || (last?.kind !== 'blocked' && last?.kind !== 'capped'))
+      return [];
+    return [`${id} is ${last.kind}: ${last.reason}`];
   });
 
 const unmetReason = ({ events, path, items }: Scope, item: Item): string => {
diff --git a/src/scope.ts b/src/scope.ts
index 83b7e48..b888c94 100644
--- a/src/scope.ts
+++ b/src/scope.ts
@@ -8,6 +8,7 @@ const STANDINGS = {
   done: 'done',
   'awaiting-merge': 'awaiting-merge',
   blocked: 'blocked',
+  capped: 'capped',
   skip: 'skipped',
   halted: 'halted',
 } as const;
diff --git a/src/start.ts b/src/start.ts
index 8008a22..8bf6936 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,5 +1,6 @@
 import { mkdirSync } from 'node:fs';
 import { readItems } from './backlog.ts';
+import { cappedOutcome, excessOf } from './budget.ts';
 import { capsOf } from './caps.ts';
 import {
   cleanupOutcome,
@@ -39,6 +40,7 @@ import {
   type Transition,
 } from './journal.ts';
 import { settleAfterExit } from './leftovers.ts';
+import { cutOpenRun } from './pause.ts';
 import { printable } from './printable.ts';
 import { exited } from './processes.ts';
 import {
@@ -90,6 +92,7 @@ const OUTCOMES: readonly string[] = [
   'done',
   'awaiting-merge',
   'blocked',
+  'capped',
   'halted',
 ];
 const POLL_INTERVAL_MS = 1000;
@@ -164,6 +167,7 @@ const journalEnd = (start: Start, run: Run): void => {
 
 const stopCauseOf = ({ since }: Run): StopCause => {
   if (since.some(({ kind }) => kind === 'status')) return 'status';
+  if (since.some(({ kind }) => kind === 'capped')) return 'cap';
   return since.some(({ kind }) => kind === 'halted') ? 'halt' : 'pause';
 };
 
@@ -247,6 +251,18 @@ const silentRun = (run: Ordered, stateDir: string): Run | undefined => {
   return open;
 };
 
+const stopAtCap = async (
+  { claude, home, project }: Ordered,
+  open: Run | undefined,
+): Promise<void> => {
+  const excess = open && excessOf(home, project, open);
+  if (open === undefined || excess === undefined) return;
+  console.log(`${open.name} stops: ${excess.reason}`);
+  await cutOpenRun({ claude, home }, open, 'cap', (run) =>
+    cappedOutcome(home, run, excess),
+  );
+};
+
 const silentRunAtNextLook = async (
   run: Ordered,
   stateDir: string,
@@ -254,6 +270,7 @@ const silentRunAtNextLook = async (
   let open = silentRun(run, stateDir);
   for (let poll = 0; poll < POLLS_PER_LOOK && open !== undefined; poll += 1) {
     await delay(POLL_INTERVAL_MS);
+    await stopAtCap(run, silentRun(run, stateDir));
     open = silentRun(run, stateDir);
   }
   return open;
@@ -327,7 +344,7 @@ const freshScope = ({ home, project }: Start): Scope => {
 
 const refuseStopped = ({ events, path }: Scope, item: string): void => {
   const last = standingEvent(events, path, item);
-  if (last?.kind === 'blocked' || last?.kind === 'halted')
+  if (last !== undefined && 'reason' in last)
     throw new Error(`${item} is ${last.kind}: ${last.reason}`);
 };
 
```

REFACTOR: `cutRun` has no steps of its own left: it finds the open run, then calls `cutOpenRun`. test/pause.test.ts does not change for it.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/budget.test.ts test/item-cap.test.ts test/cleanup-cap.test.ts test/scope.test.ts test/project-state.test.ts test/hand-off.test.ts test/pause.test.ts test/cleanup.test.ts test/discard.test.ts test/restart.test.ts test/changed-hook-copy.test.ts & c=$!; wait $a && wait $b && wait $c
```

302 tests pass, in 150 s.

### Commit

`feat: stop a session at its cap and mark its item capped`

## Part 5 — The raise, and no way around the cap

### Context

- `src/retry.ts`: `cap` on `RetryOrder`, the refusals, one question for all the changes of an order.
- `src/budget.ts`: `refuseSpent` and `refuseNoRaise`.
- `src/cli.ts`: `--cap` in `RETRY_OPTIONS` and `USAGE`; `retryFrom`.
- `src/start.ts`: `refuseSpent` in `buildFrom`, before `refuseOpen`.
- `test/raise.test.ts`, new.
- `test/cli.test.ts`: three blocks of tests in `describe('retry')`, and the usage text.
- Small edits, in the diff: test/budget.test.ts gets the tests of the two refusals; test/changed-hook-copy.test.ts and test/no-cap.test.ts get `cap: undefined` in their order.

```ts
// today, in src/retry.ts → after
RetryOrder = { item; message: string | undefined; mode }                         → … & { readonly cap: number | undefined }
confirmDiscard(host: Host, run: Run): Promise<void>                              → confirmOrder(host: Host, run: Run, changes: readonly string[]): Promise<void>
orderFresh(host, run, message: string | undefined): Promise<void>                → (host, run, order: RetryOrder, raise: readonly string[]): Promise<void>
orderContinued(host, run, message: string | undefined): void                     → (host, run, order: RetryOrder, raise: readonly string[]): Promise<void>
refuseLost(host: Host, run: Run): void                                           → (host: Host, run: Run, order: RetryOrder): void
// new, in src/budget.ts
refuseSpent(budget: Budget, item: string): void                                  // throws when spent >= cap
refuseNoRaise(budget: Budget, item: string, cap: number): void                   // throws unless cap > max(cap held, spent)
// new, in src/cli.ts, private
retryFrom(args: readonly string[]): RetryOrder
```

The order of a retry:

```
 capsOf ─► refuseBusy ─► runToRetry ─► refuseSpent, or refuseNoRaise with --cap
    continued:  refuseLost ─► refuseBusy ─► the question, only with --cap ─► retry line
    fresh:      refuseSecondDiscard ─► run id ─► the question, always      ─► discard line
```

Facts:

- Every refusal comes before the question, and the question before the line. A line that no start can carry out locks the project.
- `confirmOrder` with no change asks nothing. After a yes it counts the lines of the project again: an answer can take hours.
- One question holds both changes of a fresh raise, joined by `LIST_SEPARATOR` of src/approvals.ts.
- A plain retry of an item whose run is over, or was discarded, is a fresh one: it takes `--cap` too.
- The refusal of a lost session names `craftory retry --fresh --cap 1000000 T-001` when a cap was given. The command without `--cap` would be refused on a capped item.
- `refuseSpent` in `buildFrom` compares tokens, not the standing: an `accept` or a `park` of a capped item frees nothing.
- A higher `item-cap` set by `policy` also frees a capped item: a plain `retry` then asks nothing.
- `itemBudget` throws the error of a transcript that cannot be read. A retry and a `start T-001` give it as it is, before their line.
- `parseArgs` itself refuses `--cap -1`, with its own words. `--cap=-1` reaches `tokensFrom`.
- The session gets `RETRY_MESSAGE`, then the words of the owner, as today.
- In mode `forgotten` of the stub, the first session is no longer listed.

### TDD steps

RED. Apply this diff, then run test/budget.test.ts, test/raise.test.ts, test/cli.test.ts and test/no-cap.test.ts:

```diff
diff --git a/test/budget.test.ts b/test/budget.test.ts
index f99b741..2c7e4db 100644
--- a/test/budget.test.ts
+++ b/test/budget.test.ts
@@ -2,7 +2,7 @@ import { mkdtempSync, rmSync } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it } from 'vitest';
-import { itemBudget } from '../src/budget.ts';
+import { itemBudget, refuseNoRaise, refuseSpent } from '../src/budget.ts';
 import { appendEvent, type Transition } from '../src/journal.ts';
 import type { Project } from '../src/registry.ts';
 import { recordSpend } from './spend.ts';
@@ -170,3 +170,53 @@ describe('the budget of an item', () => {
     },
   );
 });
+
+describe('refuseSpent', () => {
+  it('Given a spend under the cap, When the item is asked for, Then it is not refused', () => {
+    // Arrange
+    const sut = refuseSpent;
+
+    // Act / Assert
+    expect(() => sut({ spent: 99, cap: 100 }, 'T-001')).not.toThrow();
+  });
+
+  it('Given a spend at the cap, When the item is asked for, Then it is refused and the order that raises the cap is named', () => {
+    // Arrange
+    const sut = refuseSpent;
+
+    // Act / Assert
+    expect(() => sut({ spent: 100, cap: 100 }, 'T-001')).toThrow(
+      new Error(
+        'T-001 spent 100 of 100 tokens: craftory retry --cap <tokens> T-001 raises its cap',
+      ),
+    );
+  });
+});
+
+describe('refuseNoRaise', () => {
+  it.each([
+    { spent: 120, held: 100, cap: 120 },
+    { spent: 20, held: 100, cap: 100 },
+  ])(
+    'Given $spent of $held tokens spent, When a cap of $cap is asked for, Then it is refused',
+    ({ spent, held, cap }) => {
+      // Arrange
+      const sut = refuseNoRaise;
+
+      // Act / Assert
+      expect(() => sut({ spent, cap: held }, 'T-001', cap)).toThrow(
+        new Error(
+          `${cap} is not a raise: T-001 spent ${spent} of ${held} tokens`,
+        ),
+      );
+    },
+  );
+
+  it('Given 120 of 100 tokens spent, When a cap of 121 is asked for, Then it is not refused', () => {
+    // Arrange
+    const sut = refuseNoRaise;
+
+    // Act / Assert
+    expect(() => sut({ spent: 120, cap: 100 }, 'T-001', 121)).not.toThrow();
+  });
+});
diff --git a/test/changed-hook-copy.test.ts b/test/changed-hook-copy.test.ts
index 7d105a8..1a89328 100644
--- a/test/changed-hook-copy.test.ts
+++ b/test/changed-hook-copy.test.ts
@@ -78,7 +78,7 @@ describe('a hook copy that changed', () => {
         confirm: async () => undefined,
       },
       scene.run.project,
-      { item, message: undefined, mode },
+      { item, message: undefined, cap: undefined, mode },
     );
 
   const firstLaunch = () => calls(scene.root)[0]?.args ?? [];
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 606037e..e55cf46 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -1040,6 +1040,59 @@ describe('craftory', () => {
       expect(resumes()).toHaveLength(1);
     });
 
+    it('Given a terminal and a blocked item, When it is retried with a higher cap, Then one question names both caps and the same session is resumed', async () => {
+      // Arrange
+      const sut = craftory;
+      await blockFirstItem();
+      const { input, output, questions } = terminal('y');
+      const order = invocation('retry', '--cap', '40000000', 'T-001');
+      const claude = stubClaude(root, 'blocked', FULL_ID);
+
+      // Act
+      await sut({ ...order, claude, input, output });
+
+      // Assert
+      expect(questions).toEqual([
+        'raise the cap of T-001 from 20000000 to 40000000 tokens? [y/N] ',
+      ]);
+      expect(kindsOf('retry')).toMatchObject([{ cap: 40_000_000 }]);
+      expect(resumes().map(({ args }) => args[2])).toEqual([FIRST_ID]);
+    });
+
+    it.each(NOT_YES)(
+      'Given a blocked item and $given, When it is retried with a higher cap, Then it throws and nothing is journaled',
+      async ({ answer }) => {
+        // Arrange
+        const sut = craftory;
+        await blockFirstItem();
+        const journaled = journal();
+        const order = invocation('retry', '--cap', '40000000', 'T-001');
+        const claude = stubClaude(root, 'blocked', FULL_ID);
+        const streams = answer === undefined ? {} : terminal(answer);
+
+        // Act / Assert
+        await expect(sut({ ...order, claude, ...streams })).rejects.toThrow(
+          new Error(
+            'nothing changed: raise the cap of T-001 from 20000000 to 40000000 tokens needs your yes at a terminal',
+          ),
+        );
+        expect(journal()).toEqual(journaled);
+      },
+    );
+
+    it.each(['20M', '0', '-1'])(
+      'Given the cap %s, When a retry is ordered, Then it throws and names it',
+      async (cap) => {
+        // Arrange
+        const sut = invoke;
+
+        // Act / Assert
+        await expect(sut('retry', `--cap=${cap}`, 'T-001')).rejects.toThrow(
+          new Error(`not a number of tokens: ${cap}`),
+        );
+      },
+    );
+
     it.each([
       {
         where: 'the project',
@@ -1811,7 +1864,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\]\.\.\.\n {7}craftory backlog lint$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\]\.\.\.\n {7}craftory backlog lint$/,
       );
     },
   );
diff --git a/test/no-cap.test.ts b/test/no-cap.test.ts
index d5f1b8c..29edf08 100644
--- a/test/no-cap.test.ts
+++ b/test/no-cap.test.ts
@@ -71,6 +71,7 @@ describe('a project with no cap', () => {
       item: 'T-001',
       message: undefined,
       mode: 'continue',
+      cap: undefined,
     } as const;
 
     // Act / Assert
diff --git a/test/raise.test.ts b/test/raise.test.ts
new file mode 100644
index 0000000..d46efc0
--- /dev/null
+++ b/test/raise.test.ts
@@ -0,0 +1,315 @@
+import { rmSync, writeFileSync } from 'node:fs';
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { orderRetry, type RetryOrder } from '../src/retry.ts';
+import { type Start, start } from '../src/start.ts';
+import { calls } from './claude.ts';
+import {
+  nextPolls,
+  openScene,
+  type Scene,
+  sessionIdOf,
+  toEnd,
+} from './scene.ts';
+import { writeStatus } from './session.ts';
+import { recordSpend, recordTranscript } from './spend.ts';
+
+const NAME = 'toy-T-001-1';
+const FIRST_ID = sessionIdOf(1);
+const CAPS = { item: 10, system: 1_000_000 };
+const RAISED = 1_000_000;
+const SPENT =
+  'T-001 spent 20 of 10 tokens: craftory retry --cap <tokens> T-001 raises its cap';
+const RAISE = 'raise the cap of T-001 from 10 to 1000000 tokens';
+const DISCARD = `discard ${NAME} and build T-001 again`;
+
+describe('the raise of a cap', () => {
+  let scene: Scene;
+  let run: Start;
+  let transcript: string;
+  const confirm = vi.fn<(change: string) => Promise<void>>();
+
+  beforeEach(async () => {
+    confirm.mockReset();
+    scene = openScene('working');
+    run = { ...scene.run, project: { ...scene.run.project, caps: CAPS } };
+    transcript = recordSpend(scene.home, FIRST_ID, 20);
+  });
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const capItem = async (): Promise<void> => {
+    await toEnd(start(run));
+  };
+  const retry = (given: Partial<RetryOrder> = {}, asked = run): Promise<void> =>
+    orderRetry(
+      { claude: run.claude, home: scene.home, confirm },
+      asked.project,
+      {
+        item: 'T-001',
+        message: undefined,
+        mode: 'continue',
+        cap: undefined,
+        ...given,
+      },
+    );
+  const startOn = (item?: string): Promise<string> =>
+    toEnd(start({ ...run, item }));
+  const order = (kind: 'accept' | 'park' | 'skip'): void =>
+    scene.append({ kind, path: scene.path, item: 'T-001', origin: 'cli' });
+  const launches = () =>
+    calls(scene.root)
+      .map(({ args }) => args)
+      .filter(([command, option]) => command === '--bg' && option === '--name');
+  const resumedIds = () =>
+    calls(scene.root)
+      .map(({ args }) => args)
+      .filter(([, option]) => option === '--resume')
+      .map(([, , id]) => id);
+  const doneItems = () =>
+    scene
+      .journal()
+      .flatMap((line) => (line.kind === 'done' ? [line.item] : []));
+
+  it('Given a capped item, When its cap is raised and start comes, Then one yes is asked, the same session is resumed and the item is done', async () => {
+    // Arrange
+    const sut = retry;
+    await capItem();
+
+    // Act
+    await sut({ cap: RAISED, message: 'go on' });
+    await startOn();
+
+    // Assert
+    expect(confirm.mock.calls).toEqual([[RAISE]]);
+    expect(scene.journal()).toContainEqual({
+      kind: 'retry',
+      path: scene.path,
+      stateDir: expect.any(String),
+      origin: 'cli',
+      message: 'go on',
+      cap: RAISED,
+      at: expect.any(String),
+    });
+    expect(resumedIds()).toEqual([FIRST_ID]);
+    expect(scene.launchesOf('T-001')).toHaveLength(1);
+    expect(doneItems()).toContain('T-001');
+  });
+
+  it('Given a capped item, When its cap is raised by a fresh retry, Then one yes covers both changes and the new run is built under the new cap', async () => {
+    // Arrange
+    const sut = retry;
+    await capItem();
+
+    // Act
+    await sut({ cap: RAISED, mode: 'fresh' });
+    await startOn();
+
+    // Assert
+    expect(confirm.mock.calls).toEqual([[`${DISCARD} and ${RAISE}`]]);
+    expect(resumedIds()).toEqual([]);
+    expect(scene.launchesOf('T-001')).toHaveLength(2);
+    expect(doneItems()).toContain('T-001');
+  });
+
+  it('Given a capped item, When the owner does not say yes to a raise, Then it throws and nothing is journaled', async () => {
+    // Arrange
+    const sut = retry;
+    await capItem();
+    const journaled = scene.journal();
+    confirm.mockRejectedValueOnce(new Error('no yes'));
+
+    // Act / Assert
+    await expect(sut({ cap: RAISED })).rejects.toThrow('no yes');
+    expect(scene.journal()).toEqual(journaled);
+  });
+
+  it('Given a line of the project journaled during the answer, When the owner says yes to a raise, Then it is refused', async () => {
+    // Arrange
+    const sut = retry;
+    await capItem();
+    confirm.mockImplementationOnce(async () => order('park'));
+
+    // Act / Assert
+    await expect(sut({ cap: RAISED })).rejects.toThrow(
+      'nothing changed: the project went on before your yes, give the order again',
+    );
+    expect(scene.kinds()).not.toContain('retry');
+  });
+
+  it.each([
+    {
+      given: { cap: 10 },
+      message: '10 is not a raise: T-001 spent 20 of 10 tokens',
+    },
+    {
+      given: { cap: 20 },
+      message: '20 is not a raise: T-001 spent 20 of 10 tokens',
+    },
+    { given: {}, message: SPENT },
+    { given: { mode: 'fresh' as const }, message: SPENT },
+  ])(
+    'Given a capped item, When the retry $given is ordered, Then it is refused, nothing is asked and nothing is journaled',
+    async ({ given, message }) => {
+      // Arrange
+      const sut = retry;
+      await capItem();
+      const journaled = scene.journal();
+
+      // Act / Assert
+      await expect(sut(given)).rejects.toThrow(new Error(message));
+      expect(confirm).not.toHaveBeenCalled();
+      expect(scene.journal()).toEqual(journaled);
+    },
+  );
+
+  it.each([
+    { before: 'nothing', setUp: () => undefined },
+    { before: 'an accept', setUp: () => order('accept') },
+    { before: 'a park', setUp: () => order('park') },
+    {
+      before: 'the loss of its transcript',
+      setUp: () => rmSync(transcript),
+    },
+  ])(
+    'Given a capped item and $before since, When start is asked for it, Then it is refused, and a raise then builds it',
+    async ({ setUp }) => {
+      // Arrange
+      const sut = startOn;
+      await capItem();
+      setUp();
+
+      // Act
+      const refused = await sut('T-001');
+      const launched = launches().length;
+      await retry({ cap: RAISED });
+      await sut();
+
+      // Assert
+      expect(refused).toBe(SPENT);
+      expect(launched).toBe(1);
+      expect(resumedIds()).toEqual([FIRST_ID]);
+      expect(doneItems()).toContain('T-001');
+    },
+  );
+
+  it.each([
+    { before: 'nothing', setUp: () => undefined, end: 'ended' },
+    {
+      before: 'a pause',
+      setUp: () =>
+        scene.append({ kind: 'pause', path: scene.path, origin: 'cli' }),
+      end: 'ended',
+    },
+    { before: 'an accept', setUp: () => order('accept'), end: SPENT },
+  ])(
+    'Given a capped item and $before since, When start is given no item, Then nothing is launched or resumed',
+    async ({ setUp, end }) => {
+      // Arrange
+      const sut = startOn;
+      await capItem();
+      setUp();
+
+      // Act
+      const result = await sut();
+
+      // Assert
+      expect(result).toBe(end);
+      expect(launches()).toHaveLength(1);
+      expect(resumedIds()).toEqual([]);
+    },
+  );
+
+  it.each(['park', 'skip'] as const)(
+    'Given a capped item, When the owner gives the order %s, Then start builds the next item',
+    async (kind) => {
+      // Arrange
+      const sut = startOn;
+      await capItem();
+      order(kind);
+
+      // Act
+      await sut();
+
+      // Assert
+      expect(scene.launchesOf('T-001')).toHaveLength(1);
+      expect(scene.launchesOf('T-002')).toHaveLength(1);
+    },
+  );
+
+  it('Given a capped item and a higher cap of the project, When it is retried, Then nothing is asked and the same session is resumed', async () => {
+    // Arrange
+    const sut = retry;
+    await capItem();
+    const caps = { ...CAPS, item: RAISED };
+    const raised = { ...run, project: { ...run.project, caps } };
+
+    // Act
+    await sut({}, raised);
+    await toEnd(start(raised));
+
+    // Assert
+    expect(confirm).not.toHaveBeenCalled();
+    expect(resumedIds()).toEqual([FIRST_ID]);
+  });
+
+  it('Given an item that builds, When its cap is raised, Then it is refused and nothing is asked', async () => {
+    // Arrange
+    const sut = retry;
+    rmSync(transcript);
+    const end = startOn();
+    await nextPolls(1);
+
+    // Act / Assert
+    await expect(sut({ cap: RAISED })).rejects.toThrow(
+      `${NAME} has not ended: craftory start goes on with it`,
+    );
+    expect(confirm).not.toHaveBeenCalled();
+    writeStatus(launches()[0] ?? [], 'BLOCKED build: tests are red\n');
+    await end;
+  });
+
+  it('Given a capped item whose session is no longer listed, When its cap is raised, Then the fresh retry it names is accepted', async () => {
+    // Arrange
+    const sut = retry;
+    await capItem();
+    scene.answerAs('forgotten');
+
+    // Act
+    const refused = sut({ cap: RAISED });
+
+    // Assert
+    await expect(refused).rejects.toThrow(
+      new Error(
+        'the session of T-001 is no longer listed: craftory retry --fresh --cap 1000000 T-001 discards its run',
+      ),
+    );
+    expect(confirm).not.toHaveBeenCalled();
+    await sut({ cap: RAISED, mode: 'fresh' });
+    expect(scene.journal().at(-1)).toMatchObject({
+      kind: 'discard',
+      cap: RAISED,
+    });
+  });
+
+  it('Given an item blocked by a transcript that cannot be read, When it is mended, Then a plain retry is accepted, and not before', async () => {
+    // Arrange
+    const sut = retry;
+    recordTranscript(scene.home, FIRST_ID, 'SECRET\n');
+    await capItem();
+    const journaled = scene.journal();
+    const message = `a line of ${transcript} is not JSON`;
+
+    // Act
+    const refused = sut();
+
+    // Assert
+    await expect(refused).rejects.toThrow(new Error(message));
+    expect(scene.journal()).toEqual(journaled);
+    expect(await startOn('T-001')).toBe(message);
+    writeFileSync(transcript, '');
+    await sut();
+    expect(scene.kinds().at(-1)).toBe('retry');
+  });
+});
```

- test/budget.test.ts, 5 tests: `sut is not a function`.
- test/cli.test.ts: `Unknown option '--cap'` for the new tests of a raise and of a bad cap. The usage tests fail on the text.
- test/raise.test.ts, each order given to `orderRetry`: it ignores `cap`, asks nothing about it and resolves.
- test/raise.test.ts, `start T-001` on a capped item, and a bare `start` after an `accept`: the refusal is `the run of T-001 is still open: …`, whose command would resume the session at its cap.
- 45 failed and 126 passed.

GUARD, 6 tests of test/raise.test.ts: a bare start on a capped item, the same after a pause, the next item after a `park` and after a `skip`, a plain retry after a higher `item-cap`,
and a raise while the item builds. Part 4 and the refusals of today already give them. The 3 tests of test/no-cap.test.ts pass too: `capsOf` comes first.

GREEN. Apply this diff:

```diff
diff --git a/src/budget.ts b/src/budget.ts
index b3009a7..7848ec1 100644
--- a/src/budget.ts
+++ b/src/budget.ts
@@ -67,6 +67,25 @@ export const itemBudget = (
   };
 };
 
+export const refuseSpent = (budget: Budget, item: string): void => {
+  if (!isReached(budget)) return;
+  const { spent, cap } = budget;
+  throw new Error(
+    `${item} spent ${spent} of ${cap} tokens: ${raiseHint(item)}`,
+  );
+};
+
+export const refuseNoRaise = (
+  { spent, cap: held }: Budget,
+  item: string,
+  cap: number,
+): void => {
+  if (cap > Math.max(held, spent)) return;
+  throw new Error(
+    `${cap} is not a raise: ${item} spent ${spent} of ${held} tokens`,
+  );
+};
+
 const itemExcess = (
   home: string,
   project: Project,
diff --git a/src/cli.ts b/src/cli.ts
index 74fa976..f7dc16e 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -19,6 +19,7 @@ import {
   capEntriesOf,
   capsFrom,
   isCapEntry,
+  tokensFrom,
   widenedCaps,
 } from './caps.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
@@ -28,7 +29,7 @@ import { appendEvent } from './journal.ts';
 import { cutRun } from './pause.ts';
 import { printable } from './printable.ts';
 import { type Project, readProjects, registerProject } from './registry.ts';
-import { type Host, orderRetry } from './retry.ts';
+import { type Host, orderRetry, type RetryOrder } from './retry.ts';
 import { start } from './start.ts';
 
 export type Invocation = {
@@ -53,7 +54,7 @@ const USAGE = [
   '       craftory accept <item>',
   '       craftory park <item>',
   '       craftory skip <item>',
-  '       craftory retry [--fresh] <item> [<message>]',
+  '       craftory retry [--fresh] [--cap <tokens>] <item> [<message>]',
   '       craftory pause [--now]',
   '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>]...',
   '       craftory backlog lint',
@@ -68,7 +69,10 @@ const PROJECT_OPTIONS = {
   channel: { type: 'string', default: 'remote-control' },
   policy: { type: 'string', multiple: true },
 } as const;
-const RETRY_OPTIONS = { fresh: { type: 'boolean' } } as const;
+const RETRY_OPTIONS = {
+  fresh: { type: 'boolean' },
+  cap: { type: 'string' },
+} as const;
 const LIMIT =
   'limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.';
 const CAP_LIMIT =
@@ -228,10 +232,7 @@ const hostOf = (invocation: Invocation): Host => ({
   confirm: (change) => confirm(invocation, change),
 });
 
-const runRetry = async (
-  invocation: Invocation,
-  args: readonly string[],
-): Promise<void> => {
+const retryFrom = (args: readonly string[]): RetryOrder => {
   const { values, positionals } = parseArgs({
     args: [...args],
     allowPositionals: true,
@@ -239,13 +240,19 @@ const runRetry = async (
   });
   const [item, message, ...others] = positionals;
   if (!item || others.length > 0) throw new Error(USAGE);
+  const mode = values.fresh ? 'fresh' : 'continue';
+  const cap = values.cap === undefined ? undefined : tokensFrom(values.cap);
+  return { item, message, mode, cap };
+};
+
+const runRetry = async (
+  invocation: Invocation,
+  args: readonly string[],
+): Promise<void> => {
+  const order = retryFrom(args);
   const host = hostOf(invocation);
   const project = projectAt(host.home, invocation.directory);
-  await orderRetry(host, project, {
-    item,
-    message,
-    mode: values.fresh ? 'fresh' : 'continue',
-  });
+  await orderRetry(host, project, order);
   return runStart(invocation, []);
 };
 
diff --git a/src/retry.ts b/src/retry.ts
index 5a49c51..fe87ec5 100644
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,3 +1,10 @@
+import { LIST_SEPARATOR } from './approvals.ts';
+import {
+  type Budget,
+  itemBudget,
+  refuseNoRaise,
+  refuseSpent,
+} from './budget.ts';
 import { capsOf } from './caps.ts';
 import { discardOf, pendingDiscard } from './cleanup.ts';
 import { runIdIfAny } from './craft.ts';
@@ -19,6 +26,8 @@ export type RetryOrder = {
   readonly item: string;
   readonly message: string | undefined;
   readonly mode: 'continue' | 'fresh';
+  // In tokens. Undefined when the order raises no cap.
+  readonly cap: number | undefined;
 };
 
 export type Host = {
@@ -63,12 +72,27 @@ const refuseSecondDiscard = (home: string, { path, item }: Run): void => {
     );
 };
 
-const confirmDiscard = async (
+const refuseOverCap = (budget: Budget, { item, cap }: RetryOrder): void =>
+  cap === undefined
+    ? refuseSpent(budget, item)
+    : refuseNoRaise(budget, item, cap);
+
+const raiseOf = (
+  { cap: held }: Budget,
+  { item, cap }: RetryOrder,
+): readonly string[] =>
+  cap === undefined
+    ? []
+    : [`raise the cap of ${item} from ${held} to ${cap} tokens`];
+
+const confirmOrder = async (
   { home, confirm }: Host,
-  { name, path, item }: Run,
+  { path }: Run,
+  changes: readonly string[],
 ): Promise<void> => {
+  if (changes.length === 0) return;
   const seen = linesOf(home, path).length;
-  await confirm(`discard ${name} and build ${item} again`);
+  await confirm(changes.join(LIST_SEPARATOR));
   // An answer can take hours: a start may have gone on, or ended this run.
   if (linesOf(home, path).length > seen)
     throw new Error(
@@ -80,6 +104,7 @@ const appendDiscard = (
   home: string,
   { path, item, stateDir }: Run,
   runId: string | undefined,
+  cap: number | undefined,
 ): void =>
   appendEvent(journalPath(home), {
     kind: 'discard',
@@ -88,12 +113,14 @@ const appendDiscard = (
     stateDir,
     origin: 'cli',
     ...(runId === undefined ? {} : { runId }),
+    ...(cap === undefined ? {} : { cap }),
   });
 
 const orderFresh = async (
   host: Host,
   run: Run,
-  message: string | undefined,
+  { message, cap }: RetryOrder,
+  raise: readonly string[],
 ): Promise<void> => {
   const { home } = host;
   if (message !== undefined)
@@ -101,55 +128,70 @@ const orderFresh = async (
   refuseSecondDiscard(home, run);
   // The transcript may be gone since the first discard.
   const runId = discardOf(home, run)?.runId ?? runIdIfAny(home, run);
-  await confirmDiscard(host, run);
-  appendDiscard(home, run, runId);
+  const discard = `discard ${run.name} and build ${run.item} again`;
+  await confirmOrder(host, run, [discard, ...raise]);
+  appendDiscard(home, run, runId, cap);
 };
 
-const refuseLost = ({ claude, home }: Host, run: Run): void => {
+const refuseLost = (
+  { claude, home }: Host,
+  run: Run,
+  { cap }: RetryOrder,
+): void => {
   const { name, item, fullId } = run;
-  const discard = `craftory retry --fresh ${item} discards its run`;
+  const words = cap === undefined ? item : `--cap ${cap} ${item}`;
+  const discard = `craftory retry --fresh ${words} discards its run`;
   if (isHookCopyChanged(home, run))
     throw new Error(`the hook copy of ${name} changed: ${discard}`);
   if (isUnlisted(claude, fullId))
     throw new Error(`the session of ${item} is no longer listed: ${discard}`);
 };
 
-const orderContinued = (
-  host: Host,
-  run: Run,
-  message: string | undefined,
-): void => {
-  const { home } = host;
-  const { path, stateDir } = run;
-  refuseLost(host, run);
-  // Another start may have gone on while `claude` answered.
-  refuseBusy(home, path);
-  const words = message === undefined ? {} : { message };
+const appendRetry = (
+  home: string,
+  { path, stateDir }: Run,
+  { message, cap }: RetryOrder,
+): void =>
   appendEvent(journalPath(home), {
     kind: 'retry',
     path,
     stateDir,
     origin: 'cli',
-    ...words,
+    ...(message === undefined ? {} : { message }),
+    ...(cap === undefined ? {} : { cap }),
   });
+
+const orderContinued = async (
+  host: Host,
+  run: Run,
+  order: RetryOrder,
+  raise: readonly string[],
+): Promise<void> => {
+  refuseLost(host, run, order);
+  // Another start may have gone on while `claude` answered.
+  refuseBusy(host.home, run.path);
+  await confirmOrder(host, run, raise);
+  appendRetry(host.home, run, order);
 };
 
 export const orderRetry = async (
   host: Host,
   project: Project,
-  { item, message, mode }: RetryOrder,
+  order: RetryOrder,
 ): Promise<void> => {
   const { home } = host;
-  const { path } = project;
+  const { item, mode } = order;
   capsOf(project);
-  refuseBusy(home, path);
-  const run = runToRetry(home, path, item);
+  refuseBusy(home, project.path);
+  const run = runToRetry(home, project.path, item);
+  const budget = itemBudget(home, project, item);
+  refuseOverCap(budget, order);
   const isFresh =
     mode === 'fresh' ||
     isOver(run.stateDir) ||
     discardOf(home, run) !== undefined;
-  const order = isFresh ? orderFresh : orderContinued;
-  await order(host, run, message);
+  const give = isFresh ? orderFresh : orderContinued;
+  await give(host, run, order, raiseOf(budget, order));
 };
 
 export const isRetryPending = ({ retry, since }: Run): boolean =>
diff --git a/src/start.ts b/src/start.ts
index 8bf6936..22af238 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,6 +1,6 @@
 import { mkdirSync } from 'node:fs';
 import { readItems } from './backlog.ts';
-import { cappedOutcome, excessOf } from './budget.ts';
+import { cappedOutcome, excessOf, itemBudget, refuseSpent } from './budget.ts';
 import { capsOf } from './caps.ts';
 import {
   cleanupOutcome,
@@ -422,6 +422,7 @@ const buildFrom = async (run: Ordered, first?: string): Promise<void> => {
   let item = first;
   while (item !== undefined) {
     refuseBuilding(run);
+    refuseSpent(itemBudget(run.home, run.project, item), item);
     refuseOpen(run, item);
     tellKeptByDiscard(run.home, run.project.path, item);
     const stateDir = newStateDir(run.home);
```

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/budget.test.ts test/raise.test.ts test/no-cap.test.ts test/retry.test.ts test/changed-hook-copy.test.ts test/cli.test.ts test/start.test.ts & c=$!; wait $a && wait $b && wait $c
```

280 tests pass, in 143 s.

### Commit

`feat: raise the cap of an item with a retry that resumes the same session`
