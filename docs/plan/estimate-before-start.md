# Plan — estimate-before-start

> Source: design doc `docs/design/estimate-before-start.md` · Rulings `R-245 to R-251`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree and one PR.

```
 Part 1  policy / init ─► estimate-S, -M, -L, -approval in the project record        the defaults of R2, the yes of R5
 Part 2  start ─► one fetch ─► median, else default, else none ─► estimate line,
         one printed line ─► launch                                                  R1, R2, R3, half of R6 and R7
 Part 3  start under `always` or a threshold ─► "toy is waiting", nothing launched
         accept T-007 ─► one question with both figures ─► start ─► launch           R4, R5, R6, R7
```

Parts 1 and 2 hold no gate. Until Part 3, `estimate-approval` is stored and shown, and `start` does not read it. Merge the three together.

Why some files come back: src/cli.ts, src/journal.ts, src/start.ts and test/cli.test.ts change in two parts each, because each part is one behaviour that is green alone.

All three were built in this order in a throwaway copy. Each red below was seen there, and `npm test` passed on each of the three commits.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types. `npm test` does: it runs `tsc --noEmit`, then `biome check`, then `vitest run --coverage` on every test, with a threshold of 80 % of the lines.
  It takes about three minutes. Send its output to a file, give the call a timeout of 600,000 ms, and read back what matters.
- Two stack traces, `no project is registered at …` and `nothing changed: accept T-001 in toy …`, are printed by passing tests of test/cli.test.ts.
- Functions of 20 lines or so, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment, no swallowed error. Commands return nothing, queries answer.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- A test has a home of its own in a temp directory. Never start a live session, and never touch the real home.
- Never run the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md or the other docs.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The commands are the public surface:
`init`, `policy`, `start` and `accept` change, and `USAGE` in src/cli.ts is their only document. test/cli.test.ts holds its exact text.
The guard already denies every `craftory` command but `report` in a session, `accept` and `policy` included, and test/guard.test.ts proves it: src/guard.ts does not change.

Words: a **launch** is one run of an item. A **cleanup** is a system session that removes what a run left. A **finished item** is an item of the backlog with a `done` line in the journal of this project.

## Part 1 — The estimates of a project

### Context

- `src/estimate-settings.ts`, new: the setting. All its exports are internal.
- `src/cli.ts`: `init` and `policy` read, compare, write and print the estimates; `USAGE`; `CAP_LIMIT`.
- `src/registry.ts`: `estimates?` on `Project`.
- `src/journal.ts`: `estimates` on the `policy` line.
- `test/estimate-settings.test.ts`, new.
- `test/cli.test.ts`: seven new cases in `init` and `policy`, and the assertions that move.

Three more files get a small edit, in the same diffs. src/backlog.ts exports `SIZES`, `Size` and `isSize`. src/approvals.ts and test/approvals.test.ts change one message: the refusal of a bad entry names the new ones.
That is nine files, over the usual six. They do not split: each entry goes from `USAGE` to the record in one path, and a part of it alone has no caller.

```ts
// new, in src/backlog.ts
const SIZES = ['S', 'M', 'L'] as const;                                          // it was private, and string[]
type Size = 'S' | 'M' | 'L';
isSize(text: string | undefined): text is Size
// new, in src/estimate-settings.ts
type Approval = 'always' | 'never' | number;                                     // a number: from that many tokens on
type EstimateSettings = Readonly<Partial<Record<Size, number>>> & { readonly approval?: Approval };
isEstimateEntry(entry: string): boolean                                          // starts with estimate-
estimatesFrom(entries: readonly string[]): EstimateSettings                      // throws on a bad entry
estimateEntriesOf(settings?: EstimateSettings): readonly string[]                // S, M, L, approval: each one set
needsApproval(settings: EstimateSettings | undefined, tokens: number | undefined): boolean
widenedEstimates(before?: EstimateSettings, after?: EstimateSettings): readonly string[]
// today, in src/cli.ts, private → after
type Settings = Pick<Project, 'policy' | 'caps'>                                 → 'policy' | 'caps' | 'estimates'
type CappedProject                                                               → SettledProject, with estimates too
```

Facts:

- `Item.size` stays text. The lint of a backlog reads `SIZES`, as before.
- `flagsOf` in src/craft.ts passes each entry of `project.policy` to craft as a flag. So the estimates are a field of their own, as the caps are.
- A record of today has no `estimates`. `init` writes `estimates: {}` when it is given none, as it does for `caps`.
- `tokensFrom` of src/caps.ts reads each figure, and the threshold: `estimate-approval=maybe` gives `not a number of tokens: maybe`. An unknown key gives `not an estimate: estimate-XL=5; give …`.
- An approval widens when its threshold goes up. `always` is 0, `never` and none set are infinity.
- A default widens when its size was approved before, would still be approved with its old default under the new threshold, and is not with the new one.
  So `estimate-M=5 estimate-approval=10` on a project with no approval asks nothing: it only narrows. With a threshold of 10 already there, `estimate-M=5` asks.
- `init` again on a path replaces the record. When it leaves `estimate-approval` out, that is a move to `never`: it asks.
- `confirmChanges` computes the change again after the answer, and `settledBy` too. Both serve the new field with no change.
- In test/cli.test.ts, `invoke` has no terminal, `confirmed` answers `y`, `answered(answer, …)` gives one answer or no terminal, `terminal(…)` also holds the `questions`.

Assertions that move, all in the RED diff:

| Where | What |
|---|---|
| test/cli.test.ts, `CAP_LIMIT` | The text: `limit: a cap and an estimate count what the transcripts hold: …` |
| test/cli.test.ts, the two exact records of `init` | `estimates: {}` |
| test/cli.test.ts, the two exact `policy` lines | `estimates: {}` |
| test/cli.test.ts, the usage regular expression | Two lines more |
| test/approvals.test.ts, `approvalsFrom` | The message of a bad entry |

### TDD steps

RED. Apply this diff, then run test/estimate-settings.test.ts, test/cli.test.ts and test/approvals.test.ts:

```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index 775bb29..a5d7d16 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or system-cap=<tokens>; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens> or estimate-approval=always, never or <tokens>; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 481257c..ba7490a 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -40,7 +40,7 @@ const DECLARATION = [
 const LIMIT =
   'limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.';
 const CAP_LIMIT =
-  'limit: a cap is compared with what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.';
+  'limit: a cap and an estimate count what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.';
 const REQUIRED = ['--policy', 'push=always', '--policy', 'propose=always'];
 const CAPS = { item: 20_000_000, system: 1_000_000 };
 const CAP_ENTRIES = ['item-cap=20000000', 'system-cap=1000000'];
@@ -174,6 +174,7 @@ describe('craftory', () => {
           channel: 'remote-control',
           policy: APPROVALS,
           caps: CAPS,
+          estimates: {},
         },
       ]);
       expect(print.mock.calls).toEqual(
@@ -211,6 +212,7 @@ describe('craftory', () => {
             'backlog-write': 'never',
           },
           caps: {},
+          estimates: {},
         },
       ]);
     });
@@ -224,6 +226,10 @@ describe('craftory', () => {
         flags: [...REQUIRED, '--policy', 'item-cap=20M'],
         message: 'not a number of tokens: 20M',
       },
+      {
+        flags: [...REQUIRED, '--policy', 'estimate-XL=5'],
+        message: 'not an estimate: estimate-XL=5;',
+      },
       {
         flags: [...REQUIRED, '--config', 'toy --policy integrate=always'],
         message: 'not a config name: toy --policy integrate=always',
@@ -448,6 +454,25 @@ describe('craftory', () => {
       });
     });
 
+    it('Given a registered path with an approval of the estimates, When it is initialised again without it, Then one question names it and the yes registers the record', async () => {
+      // Arrange
+      const sut = craftory;
+      const flags = ['--policy', 'estimate-S=5', '--policy'];
+      await invoke(...INIT, ...flags, 'estimate-approval=always');
+      const before = readProjects(home)[0]?.estimates;
+      const { input, output, questions } = terminal('y');
+
+      // Act
+      await sut({ ...invocation(...INIT, ...AS_BEFORE), input, output });
+
+      // Assert
+      expect(before).toEqual({ S: 5, approval: 'always' });
+      expect(questions).toEqual([
+        'approve estimate-approval=never in toy? [y/N] ',
+      ]);
+      expect(readProjects(home)[0]?.estimates).toEqual({});
+    });
+
     it('Given a name registered at another path and a path registered under another name, When one init takes the name and widens the path, Then one question names both changes', async () => {
       // Arrange
       const sut = craftory;
@@ -1507,6 +1532,7 @@ describe('craftory', () => {
           path: checkout,
           approvals,
           caps: CAPS,
+          estimates: {},
           origin: 'cli',
           at,
         })),
@@ -1587,6 +1613,7 @@ describe('craftory', () => {
           path: checkout,
           approvals: APPROVALS,
           caps: CAPS,
+          estimates: {},
           origin: 'cli',
           at,
         },
@@ -1618,6 +1645,72 @@ describe('craftory', () => {
       expect(recordOf('toy')?.caps).toEqual({ ...CAPS, item: 5_000_000 });
     });
 
+    it('Given a project whose record has no estimates and no terminal, When they are set in two orders, Then both hold, are printed after the caps, and are journaled', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+      const [record] = readProjects(home);
+      if (record === undefined) throw new Error('no record');
+      const { estimates: _, ...old } = record;
+      registerProject(home, old);
+      await sut('policy', 'estimate-approval=always', 'estimate-M=12000000');
+      print.mockClear();
+
+      // Act
+      await sut('policy', 'estimate-S=8000000');
+
+      // Assert
+      const first = { M: 12_000_000, approval: 'always' };
+      const second = { ...first, S: 8_000_000 };
+      expect(recordOf('toy')).toMatchObject({ caps: CAPS, estimates: second });
+      expect(readJournal(journalFile())).toMatchObject([
+        { kind: 'policy', caps: CAPS, estimates: first },
+        { kind: 'policy', caps: CAPS, estimates: second },
+      ]);
+      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
+        ...CAP_ENTRIES,
+        'estimate-S=8000000',
+        'estimate-M=12000000',
+        'estimate-approval=always',
+        LIMIT,
+        CAP_LIMIT,
+        'applies from the next craftory start',
+      ]);
+    });
+
+    it.each(NOT_YES)(
+      'Given estimates approved from a threshold and $given, When a default passes under it, Then it throws and nothing changes',
+      async ({ answer }) => {
+        // Arrange
+        const sut = answered;
+        await invoke(...INIT, '--policy', 'estimate-approval=10000000');
+        const before = readProjects(home);
+
+        // Act / Assert
+        await expect(
+          sut(answer, 'policy', 'estimate-M=5000000'),
+        ).rejects.toThrow(
+          new Error(
+            'nothing changed: approve estimate-M=5000000 in toy needs your yes at a terminal',
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+        expect(readdirSync(home)).not.toContain('journal');
+      },
+    );
+
+    it('Given a project with estimates, When an item is started, Then its prompt holds none', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT, '--policy', 'estimate-S=8000000');
+
+      // Act
+      await sut('start', 'T-001');
+
+      // Assert
+      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-001'));
+    });
+
     it('Given a refused backlog-write and no terminal, When the policy narrows push, Then both are refused', async () => {
       // Arrange
       const sut = invoke;
@@ -1871,7 +1964,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\]\.\.\.\n {7}craftory backlog lint$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\]\.\.\.\n {7}craftory backlog lint$/,
       );
     },
   );
diff --git a/test/estimate-settings.test.ts b/test/estimate-settings.test.ts
new file mode 100644
index 0000000..f60727b
--- /dev/null
+++ b/test/estimate-settings.test.ts
@@ -0,0 +1,248 @@
+import { describe, expect, it } from 'vitest';
+import {
+  type EstimateSettings,
+  estimateEntriesOf,
+  estimatesFrom,
+  isEstimateEntry,
+  needsApproval,
+  widenedEstimates,
+} from '../src/estimate-settings.ts';
+
+describe('isEstimateEntry', () => {
+  it.each([
+    { entry: 'estimate-S=1', expected: true },
+    { entry: 'estimate-XL=5', expected: true },
+    { entry: 'estimate-approval=always', expected: true },
+    { entry: 'item-cap=1', expected: false },
+    { entry: 'an-estimate-S=1', expected: false },
+  ])(
+    'Given the entry $entry, When it is asked if it sets an estimate, Then the answer is $expected',
+    ({ entry, expected }) => {
+      // Arrange
+      const sut = isEstimateEntry;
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
+describe('estimatesFrom', () => {
+  it.each<{ entries: readonly string[]; expected: EstimateSettings }>([
+    { entries: [], expected: {} },
+    {
+      entries: ['estimate-S=1', 'estimate-M=2', 'estimate-L=3'],
+      expected: { S: 1, M: 2, L: 3 },
+    },
+    { entries: ['estimate-S=1', 'estimate-S=2'], expected: { S: 2 } },
+    {
+      entries: ['estimate-approval=always'],
+      expected: { approval: 'always' },
+    },
+    { entries: ['estimate-approval=never'], expected: { approval: 'never' } },
+    { entries: ['estimate-approval=10'], expected: { approval: 10 } },
+  ])(
+    'Given the entries $entries, When they are read, Then the last one of each setting holds',
+    ({ entries, expected }) => {
+      // Arrange
+      const sut = estimatesFrom;
+
+      // Act
+      const result = sut(entries);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+
+  it.each([
+    { entry: 'estimate-M=20M', message: 'not a number of tokens: 20M' },
+    { entry: 'estimate-M=', message: 'not a number of tokens: ' },
+    {
+      entry: 'estimate-approval=maybe',
+      message: 'not a number of tokens: maybe',
+    },
+    ...['estimate-XL=5', 'estimate-M', 'estimate-=5'].map((entry) => ({
+      entry,
+      message: `not an estimate: ${entry}; give estimate-S, estimate-M or estimate-L=<tokens>, or estimate-approval=always, never or <tokens>`,
+    })),
+  ])(
+    'Given the entry $entry, When it is read, Then it throws and names it',
+    ({ entry, message }) => {
+      // Arrange
+      const sut = estimatesFrom;
+
+      // Act / Assert
+      expect(() => sut([entry])).toThrow(new Error(message));
+    },
+  );
+});
+
+describe('estimateEntriesOf', () => {
+  it.each<{ settings: EstimateSettings | undefined; expected: string[] }>([
+    { settings: undefined, expected: [] },
+    { settings: {}, expected: [] },
+    { settings: { M: 2 }, expected: ['estimate-M=2'] },
+    {
+      settings: { approval: 10, L: 3, M: 2, S: 1 },
+      expected: [
+        'estimate-S=1',
+        'estimate-M=2',
+        'estimate-L=3',
+        'estimate-approval=10',
+      ],
+    },
+  ])(
+    'Given the settings $settings, When their entries are asked, Then each one set is there, the sizes first',
+    ({ settings, expected }) => {
+      // Arrange
+      const sut = estimateEntriesOf;
+
+      // Act
+      const result = sut(settings);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
+
+describe('needsApproval', () => {
+  it.each<{
+    settings: EstimateSettings | undefined;
+    tokens: number | undefined;
+    expected: boolean;
+  }>([
+    { settings: undefined, tokens: 10, expected: false },
+    { settings: {}, tokens: undefined, expected: false },
+    { settings: { approval: 'never' }, tokens: 10, expected: false },
+    { settings: { approval: 'always' }, tokens: 1, expected: true },
+    { settings: { approval: 'always' }, tokens: undefined, expected: true },
+    { settings: { approval: 10 }, tokens: 9, expected: false },
+    { settings: { approval: 10 }, tokens: 10, expected: true },
+    { settings: { approval: 10 }, tokens: 11, expected: true },
+    { settings: { approval: 10 }, tokens: undefined, expected: true },
+  ])(
+    'Given the settings $settings and an estimate of $tokens, When it is asked if the owner approves it first, Then the answer is $expected',
+    ({ settings, tokens, expected }) => {
+      // Arrange
+      const sut = needsApproval;
+
+      // Act
+      const result = sut(settings, tokens);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
+
+describe('widenedEstimates', () => {
+  it.each<{
+    change: string;
+    before: EstimateSettings | undefined;
+    after: EstimateSettings | undefined;
+    expected: readonly string[];
+  }>([
+    { change: 'nothing', before: undefined, after: undefined, expected: [] },
+    {
+      change: 'always to a number',
+      before: { approval: 'always' },
+      after: { approval: 1 },
+      expected: ['estimate-approval=1'],
+    },
+    {
+      change: 'a number to a higher one',
+      before: { approval: 10 },
+      after: { approval: 11 },
+      expected: ['estimate-approval=11'],
+    },
+    {
+      change: 'always to never',
+      before: { approval: 'always' },
+      after: { approval: 'never' },
+      expected: ['estimate-approval=never'],
+    },
+    {
+      change: 'a number to nothing, with a default over it',
+      before: { approval: 10, M: 30 },
+      after: { M: 30 },
+      expected: ['estimate-approval=never'],
+    },
+    {
+      change: 'the same number',
+      before: { approval: 10 },
+      after: { approval: 10 },
+      expected: [],
+    },
+    {
+      change: 'a number to a lower one',
+      before: { approval: 10 },
+      after: { approval: 9 },
+      expected: [],
+    },
+    {
+      change: 'a number to always',
+      before: { approval: 10 },
+      after: { approval: 'always' },
+      expected: [],
+    },
+    {
+      change: 'nothing to a number, with a first default under it',
+      before: undefined,
+      after: { approval: 10, M: 5 },
+      expected: [],
+    },
+    {
+      change: 'a default to one under the number',
+      before: { approval: 10, M: 30 },
+      after: { approval: 10, M: 5 },
+      expected: ['estimate-M=5'],
+    },
+    {
+      change: 'no default to one under the number',
+      before: { approval: 10 },
+      after: { approval: 10, S: 5 },
+      expected: ['estimate-S=5'],
+    },
+    {
+      change: 'a default to a lower one, at the number',
+      before: { approval: 10, M: 30 },
+      after: { approval: 10, M: 10 },
+      expected: [],
+    },
+    {
+      change: 'a default already under the number',
+      before: { approval: 10, M: 9 },
+      after: { approval: 10, M: 5 },
+      expected: [],
+    },
+    {
+      change: 'a default under always',
+      before: { approval: 'always', M: 30 },
+      after: { approval: 'always', M: 5 },
+      expected: [],
+    },
+    {
+      change: 'a higher number and a default under it',
+      before: { approval: 10, M: 30 },
+      after: { approval: 20, M: 15 },
+      expected: ['estimate-M=15', 'estimate-approval=20'],
+    },
+  ])(
+    'Given a change of $change, When what widens is asked, Then it is $expected',
+    ({ before, after, expected }) => {
+      // Arrange
+      const sut = widenedEstimates;
+
+      // Act
+      const result = sut(before, after);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
```

42 tests fail, and test/estimate-settings.test.ts does not load:

| Test | Fails because |
|---|---|
| test/estimate-settings.test.ts, the whole file | There is no module src/estimate-settings.ts |
| The usage, 18 cases; the bad entry of `approvalsFrom`, 10 cases | The old text |
| The entry that initialises a project; `policy` given nothing, 2 cases; the two exact records; the two exact `policy` lines | The old text of `CAP_LIMIT`, or no `estimates` |
| The six new cases: a second `init` without the approval, two orders with no terminal, a default that passes under the threshold (3), the prompt of a launch | `estimate-…` is refused: `not an approval: estimate-…` |
| `estimate-XL=5` given to `init` | It is refused with the message of an approval |

GREEN. Apply this diff:

```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index 8bbd410..7b7f893 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or system-cap=<tokens>; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens> or estimate-approval=always, never or <tokens>; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/backlog.ts b/src/backlog.ts
index d23ab5e..71c8572 100644
--- a/src/backlog.ts
+++ b/src/backlog.ts
@@ -8,6 +8,9 @@ export type Item = {
   readonly doneCheck?: string | undefined;
 };
 
+export const SIZES = ['S', 'M', 'L'] as const;
+export type Size = (typeof SIZES)[number];
+
 export type Fault = { readonly line: number; readonly reason: string };
 
 const LINE_END = '\n';
@@ -24,9 +27,11 @@ const ENGINE = fieldNamed('engine');
 const DONE_CHECK = fieldNamed('Evidence');
 const NO_DEPENDENCY = 'none';
 const DEPENDENCY_SEPARATOR = ',';
-const SIZES = ['S', 'M', 'L'];
 const ENGINES = ['craft', 'plain'];
 
+export const isSize = (text: string | undefined): text is Size =>
+  SIZES.some((size) => size === text);
+
 const idOf = (line: string): string | undefined => ITEM.exec(line)?.[1];
 
 const valuesOf = (field: RegExp, lines: readonly string[]): readonly string[] =>
diff --git a/src/cli.ts b/src/cli.ts
index f7dc16e..308dc4d 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -23,6 +23,13 @@ import {
   widenedCaps,
 } from './caps.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
+import {
+  type EstimateSettings,
+  estimateEntriesOf,
+  estimatesFrom,
+  isEstimateEntry,
+  widenedEstimates,
+} from './estimate-settings.ts';
 import { journalPath } from './home.ts';
 import { init, linesToCommit } from './init.ts';
 import { appendEvent } from './journal.ts';
@@ -49,14 +56,16 @@ const LINE_END = '\n';
 const USAGE = [
   'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
   '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
-  '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>]...',
+  '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
+  '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>]...',
   '       craftory start [<item>]',
   '       craftory accept <item>',
   '       craftory park <item>',
   '       craftory skip <item>',
   '       craftory retry [--fresh] [--cap <tokens>] <item> [<message>]',
   '       craftory pause [--now]',
-  '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>]...',
+  '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
+  '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>]...',
   '       craftory backlog lint',
 ].join(LINE_END);
 const PROJECT_OPTIONS = {
@@ -76,17 +85,24 @@ const RETRY_OPTIONS = {
 const LIMIT =
   'limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.';
 const CAP_LIMIT =
-  'limit: a cap is compared with what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.';
+  'limit: a cap and an estimate count what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.';
 const NEXT_START = 'applies from the next craftory start';
 // The item and the config name are parts of the launched prompt: a space in one would add a flag.
 const PROMPT_WORD = /^\w[\w-]*$/;
 
-type Settings = Pick<Project, 'policy' | 'caps'>;
-type CappedProject = Project & { readonly caps: Partial<Caps> };
+type Settings = Pick<Project, 'policy' | 'caps' | 'estimates'>;
+type SettledProject = Project & {
+  readonly caps: Partial<Caps>;
+  readonly estimates: EstimateSettings;
+};
+
+const isApprovalEntry = (entry: string): boolean =>
+  !isCapEntry(entry) && !isEstimateEntry(entry);
 
 const settingsFrom = (entries: readonly string[]): Settings => ({
-  policy: approvalsFrom(entries.filter((entry) => !isCapEntry(entry))),
+  policy: approvalsFrom(entries.filter(isApprovalEntry)),
   caps: capsFrom(entries.filter(isCapEntry)),
+  estimates: estimatesFrom(entries.filter(isEstimateEntry)),
 });
 
 const projectFrom = (args: readonly string[], directory: string): Project => {
@@ -162,12 +178,13 @@ const confirmChanges = async (
 };
 
 const wideningOf = (
-  { name, policy, caps }: Project,
+  { name, policy, caps, estimates }: Project,
   after: Settings,
 ): readonly string[] => {
   const widened = [
     ...widenedBy(policy, after.policy),
     ...widenedCaps(caps, after.caps),
+    ...widenedEstimates(estimates, after.estimates),
   ];
   if (widened.length === 0) return [];
   return [`approve ${widened.join(LIST_SEPARATOR)} in ${name}`];
@@ -289,22 +306,24 @@ const orderPause = async (
   if (now) await cutRun(invocation.claude, home, project);
 };
 
-const writePolicy = (home: string, project: CappedProject): void => {
-  const { path, policy, caps } = project;
+const writePolicy = (home: string, project: SettledProject): void => {
+  const { path, policy, caps, estimates } = project;
   registerProject(home, project);
   appendEvent(journalPath(home), {
     kind: 'policy',
     path,
     approvals: policy,
     caps,
+    estimates,
     origin: 'cli',
   });
 };
 
-const settledBy = (project: Project, given: Settings): CappedProject => ({
+const settledBy = (project: Project, given: Settings): SettledProject => ({
   ...project,
   policy: approvalsOf({ ...project.policy, ...given.policy }),
   caps: { ...project.caps, ...given.caps },
+  estimates: { ...project.estimates, ...given.estimates },
 });
 
 const setPolicy = async (
@@ -327,9 +346,13 @@ const runPolicy = async (
 ): Promise<void> => {
   if (entries.length > 0) await setPolicy(invocation, entries);
   const project = projectAt(homeOf(invocation), invocation.directory);
-  const { policy, caps } = project;
-  for (const entry of [...entriesOf(policy), ...capEntriesOf(caps)])
-    console.log(entry);
+  const { policy, caps, estimates } = project;
+  const shown = [
+    ...entriesOf(policy),
+    ...capEntriesOf(caps),
+    ...estimateEntriesOf(estimates),
+  ];
+  for (const entry of shown) console.log(entry);
   console.log(LIMIT);
   console.log(CAP_LIMIT);
   if (entries.length > 0) console.log(NEXT_START);
diff --git a/src/estimate-settings.ts b/src/estimate-settings.ts
new file mode 100644
index 0000000..3312fe2
--- /dev/null
+++ b/src/estimate-settings.ts
@@ -0,0 +1,88 @@
+import { isSize, SIZES, type Size } from './backlog.ts';
+import { tokensFrom } from './caps.ts';
+
+// A number: from that many tokens on.
+export type Approval = 'always' | 'never' | number;
+
+// The tokens that an item of a size is expected to spend while no item of that size is finished.
+export type EstimateSettings = Readonly<Partial<Record<Size, number>>> & {
+  readonly approval?: Approval;
+};
+
+const PREFIX = 'estimate-';
+const APPROVAL = 'approval';
+const ALWAYS = 'always';
+const NEVER = 'never';
+const ENTRY = /^estimate-(S|M|L|approval)=(.*)$/;
+const KEYS = [...SIZES, APPROVAL] as const;
+
+export const isEstimateEntry = (entry: string): boolean =>
+  entry.startsWith(PREFIX);
+
+const approvalFrom = (text: string): Approval =>
+  text === ALWAYS || text === NEVER ? text : tokensFrom(text);
+
+const settingFrom = (entry: string): EstimateSettings => {
+  const [, key, value = ''] = ENTRY.exec(entry) ?? [];
+  if (key === undefined)
+    throw new Error(
+      `not an estimate: ${entry}; give estimate-S, estimate-M or estimate-L=<tokens>, or estimate-approval=always, never or <tokens>`,
+    );
+  return isSize(key)
+    ? { [key]: tokensFrom(value) }
+    : { approval: approvalFrom(value) };
+};
+
+export const estimatesFrom = (entries: readonly string[]): EstimateSettings =>
+  entries
+    .map(settingFrom)
+    .reduce((settings, setting) => Object.assign(settings, setting), {});
+
+const entryOf = (
+  settings: EstimateSettings,
+  key: (typeof KEYS)[number],
+): string => `${PREFIX}${key}=${settings[key]}`;
+
+export const estimateEntriesOf = (
+  settings: EstimateSettings = {},
+): readonly string[] =>
+  KEYS.filter((key) => settings[key] !== undefined).map((key) =>
+    entryOf(settings, key),
+  );
+
+// With no estimate there is no figure to compare: the owner decides.
+export const needsApproval = (
+  { approval = NEVER }: EstimateSettings = {},
+  tokens: number | undefined,
+): boolean => {
+  if (typeof approval === 'string') return approval === ALWAYS;
+  return tokens === undefined || tokens >= approval;
+};
+
+// From this many tokens on, the owner approves.
+const thresholdOf = ({ approval = NEVER }: EstimateSettings): number => {
+  if (typeof approval === 'number') return approval;
+  return approval === ALWAYS ? 0 : Number.POSITIVE_INFINITY;
+};
+
+// A default can take its size under the threshold, and so out of the approval.
+const escapes = (
+  before: EstimateSettings,
+  after: EstimateSettings,
+  size: Size,
+): boolean =>
+  needsApproval(before, before[size]) &&
+  needsApproval(after, before[size]) &&
+  !needsApproval(after, after[size]);
+
+export const widenedEstimates = (
+  before: EstimateSettings = {},
+  after: EstimateSettings = {},
+): readonly string[] => {
+  const sizes = SIZES.filter((size) => escapes(before, after, size));
+  const isLooser = thresholdOf(after) > thresholdOf(before);
+  return [
+    ...sizes.map((size) => entryOf(after, size)),
+    ...(isLooser ? [entryOf({ approval: NEVER, ...after }, APPROVAL)] : []),
+  ];
+};
diff --git a/src/journal.ts b/src/journal.ts
index 45b214c..6a525b2 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -1,5 +1,6 @@
 import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
 import type { Caps } from './caps.ts';
+import type { EstimateSettings } from './estimate-settings.ts';
 import type { ProjectState } from './project-state.ts';
 import type { Status } from './status.ts';
 
@@ -137,6 +138,7 @@ export type Transition =
       readonly path: string;
       readonly approvals: Readonly<Record<string, string>>;
       readonly caps: Partial<Caps>;
+      readonly estimates: EstimateSettings;
       readonly origin: Origin;
     }
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
diff --git a/src/registry.ts b/src/registry.ts
index 0363e51..760b578 100644
--- a/src/registry.ts
+++ b/src/registry.ts
@@ -1,6 +1,7 @@
 import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
 import type { Caps } from './caps.ts';
+import type { EstimateSettings } from './estimate-settings.ts';
 
 export type Project = {
   readonly name: string;
@@ -13,6 +14,8 @@ export type Project = {
   readonly policy: Readonly<Record<string, string>>;
   // The records written before there were caps have none.
   readonly caps?: Partial<Caps>;
+  // The records written before there were estimates have none.
+  readonly estimates?: EstimateSettings;
 };
 
 type Registry = Readonly<Record<string, Project>>;
```

The three files pass. REFACTOR: nothing.

### Gate

```sh
npx vitest run test/estimate-settings.test.ts test/cli.test.ts test/approvals.test.ts test/backlog.test.ts
npm test
```

The first command after each step. The second one once, before the commit. 228 tests pass in the first one, in about two minutes.

### Commit

`feat: set the estimate of each size, and when the owner approves it first, with init and policy`

## Part 2 — The estimate before the first launch

### Context

- `src/estimate.ts`, new: the estimate, the past error, the offer. `Offer`, `offerOf` and `recordOffer` are exported, all internal.
- `src/start.ts`: `buildFrom` makes the offer; the fetch moves from `buildNext` to `start`.
- `src/journal.ts`: the `estimate` line.
- `test/estimate.test.ts`, new: a scene with a backlog that has sizes.
- `test/scene.ts`: `openScene` takes the text of the backlog, as a third argument.
- `test/spend.ts`: new `recordFinished`.

test/start.test.ts and test/loop.test.ts also change: eight assertions move, by one printed line.

```ts
// new, in src/estimate.ts
type Offer = { readonly line: Estimate; readonly shown: string };                // Estimate: the `estimate` line
offerOf(home: string, project: Project, items: readonly Item[], item: string): Offer | undefined    // a query
recordOffer(home: string, offer: Offer): void                                    // a command
// new, in src/journal.ts
{ kind: 'estimate'; path: string; item: string; tokens?: number; cap: number }
// today, in src/start.ts, private → after
buildFrom(run: Ordered, first?: string)                                          → (run: Ordered, fetched: Scope, first?: string)
buildNext(run: Ordered)                                                          → (run: Ordered, scope: Scope)
refuseToLaunch(run: Ordered, item: string): void                                 // new: the three refusals of buildFrom, in their order
// used as they are
spendOf(home, path, isWanted): readonly SessionSpend[]                           // src/meter.ts: one row per session, tokens undefined when unknown
linesOf(home, path): readonly JournalEvent[]                                     // src/hand-off.ts: the lines of this project
capsOf(project): Caps                                                            // src/caps.ts
// test helpers
openScene(mode: string, state = 'MERGED', backlog = BACKLOG)
recordFinished({ home, path, append }, item, ...spends: (number | undefined)[]): void
```

Facts:

- `buildFrom` is the only caller of `launchCraft`. The elected item, the named one and the one of a fresh retry go through it. A retry that continues a run does not.
- An item with a `launch` line in this project gets no offer: its estimate covers all its launches, as its cap does.
- The spend of a finished item is the sum of its `launch` rows. One row with unknown tokens, or no row, and the item is out of the median and of the past error. A cleanup never counts.
- The median of an even number is the mean of the two in the middle, rounded. Each past error is rounded before their median.
- The estimate that a past error uses is the last `estimate` line of that item.
- With no estimate, no line is written: it is only printed. The same figures as the last line of the item write no second line.
- No spend check reads the `cap` of the line: `itemBudget` in src/budget.ts does not change.
- `CLOSINGS`, `OUTCOMES` and `STANDINGS` are lists of kinds, and `estimate` is in none of them. No other reader of the journal changes.
- A start that names an item now fetches before its launch. With no remote it fails there. Before, it failed after the build.
- In `openScene`, T-001 to T-003 are accepted. Mode `blocked` ends the first session blocked, so `start` stops after one launch. Mode `faithful` ends each one finished, and the session of T-001 elects T-003.
- `recordFinished` also writes a `status` line that is finished: without it, `start` launches a cleanup of that run.
- `cutAt({ when: 'after', line: 2, kind: 'estimate' })` throws after the second line that src writes. It stands for a kill. It needs the `vi.mock` of src/journal.ts at the head of the test file.

Assertions that move, all in the RED diff. Each start in these files now prints one line more, first, since their items have no size:

| File | Where |
|---|---|
| test/start.test.ts | The six exact lists of `printed()`, seven cases, get the constant `ESTIMATE` first |
| test/loop.test.ts | Two `toHaveBeenNthCalledWith(1, …)`: the wait for a merge, and the pause. They become the second call |

### TDD steps

RED. Apply this diff, then run test/estimate.test.ts, test/start.test.ts and test/loop.test.ts:

```diff
diff --git a/test/estimate.test.ts b/test/estimate.test.ts
new file mode 100644
index 0000000..f34e182
--- /dev/null
+++ b/test/estimate.test.ts
@@ -0,0 +1,320 @@
+import { rmSync } from 'node:fs';
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import type { EstimateSettings } from '../src/estimate-settings.ts';
+import type * as Journal from '../src/journal.ts';
+import { start } from '../src/start.ts';
+import { remoteIn } from './git.ts';
+import { type Cut, cutAt, openScene, type Scene, toEnd } from './scene.ts';
+import { recordFinished, recordSpend } from './spend.ts';
+
+vi.mock('../src/journal.ts', async (original) => {
+  const { withCuts } = await import('./scene.ts');
+  return withCuts(await original<typeof Journal>());
+});
+
+const SIZES = {
+  'F-001': 'S',
+  'F-002': 'S',
+  'F-003': 'S',
+  'F-004': 'S',
+  'F-005': 'M',
+  'T-001': 'S',
+  'T-002': 'M',
+  'T-004': 'XL',
+};
+const BACKLOG = [
+  ...Object.entries(SIZES).map(
+    ([id, size]) => `- [ ] **${id}** Item\n  - size: ${size}\n`,
+  ),
+  '- [ ] **T-003** Item\n',
+].join('');
+const CAP = 20_000_000;
+const CAPPED = `cap ${CAP} tokens`;
+const NO_ERROR = 'no past error yet';
+const NOT_SIZED = 'no estimate: its size in the backlog is not S, M or L';
+
+describe('the estimate of an item', () => {
+  let scene: Scene;
+
+  beforeEach(() => {
+    scene = openScene('blocked', 'MERGED', BACKLOG);
+  });
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const startWith = (
+    estimates: EstimateSettings,
+    item?: string,
+  ): Promise<string> => {
+    const project = { ...scene.run.project, estimates };
+    return toEnd(start({ ...scene.run, project, item }));
+  };
+  const estimates = () =>
+    scene.journal().flatMap((line) => (line.kind === 'estimate' ? [line] : []));
+  const figures = () => estimates().map(({ tokens }) => tokens);
+  const finish = (...spends: readonly number[]): void => {
+    for (const [index, tokens] of spends.entries())
+      recordFinished(scene, `F-00${index + 1}`, tokens);
+  };
+  const estimated = (item: string, tokens: number): void =>
+    scene.append({
+      kind: 'estimate',
+      path: scene.path,
+      item,
+      tokens,
+      cap: CAP,
+    });
+
+  it('Given three finished items of its size, When the next item is started, Then the median of their spend is recorded with the cap before the launch, and is shown', async () => {
+    // Arrange
+    const sut = startWith;
+    finish(30, 10, 20);
+    const before = scene.kinds().length;
+
+    // Act
+    await sut({ S: 5 });
+
+    // Assert
+    expect(scene.kinds().slice(before, before + 3)).toEqual([
+      'start',
+      'estimate',
+      'launch',
+    ]);
+    expect(estimates()).toEqual([
+      {
+        kind: 'estimate',
+        path: scene.path,
+        item: 'T-001',
+        tokens: 20,
+        cap: CAP,
+        at: expect.any(String),
+      },
+    ]);
+    expect(scene.printed()).toContain(
+      `T-001: estimate 20 tokens (median of size S, finished items: 3); ${CAPPED}; ${NO_ERROR}`,
+    );
+  });
+
+  it.each([
+    { spends: [30], median: 30 },
+    { spends: [21, 10], median: 16 },
+    { spends: [100, 3, 1, 10], median: 7 },
+  ])(
+    'Given finished items that spent $spends, When the next item of their size is started, Then its estimate is $median',
+    async ({ spends, median }) => {
+      // Arrange
+      const sut = startWith;
+      finish(...spends);
+
+      // Act
+      await sut({});
+
+      // Assert
+      expect(figures()).toEqual([median]);
+    },
+  );
+
+  it('Given an item launched twice, its cleanup, an item of another size and one of another project, When the next item is started, Then only the two launches are added', async () => {
+    // Arrange
+    const sut = startWith;
+    const { home, path, root } = scene;
+    const cleaner = { path, name: 'cleaner' };
+    recordFinished(scene, 'F-005', 1000);
+    recordFinished({ ...scene, path: root }, 'F-002', 10_000);
+    recordFinished(scene, 'F-001', 10, 5);
+    scene.append({
+      kind: 'cleanup',
+      ...cleaner,
+      item: 'F-001',
+      prompt: 'clean',
+      stateDir: 'cleaner',
+      cleans: 'toy-F-001-2',
+    });
+    scene.append({
+      kind: 'session',
+      ...cleaner,
+      shortId: 'cleaner',
+      fullId: 'cleaner',
+    });
+    scene.append({ kind: 'settled', path, stateDir: 'cleaner' });
+    recordSpend(home, 'cleaner', 100);
+
+    // Act
+    await sut({});
+
+    // Assert
+    expect(figures()).toEqual([15]);
+    expect(scene.printed()).toContainEqual(
+      expect.stringContaining('finished items: 1)'),
+    );
+  });
+
+  it('Given finished items with a launch whose spend is unknown, When the next item is started, Then they leave the median and the past error', async () => {
+    // Arrange
+    const sut = startWith;
+    estimated('F-001', 10);
+    recordFinished(scene, 'F-001', 10, undefined);
+    recordFinished(scene, 'F-002', undefined);
+    recordFinished(scene, 'F-003', 30);
+
+    // Act
+    await sut({});
+
+    // Assert
+    expect(scene.printed()).toContain(
+      `T-001: estimate 30 tokens (median of size S, finished items: 1); ${CAPPED}; ${NO_ERROR}`,
+    );
+  });
+
+  it('Given no finished item of its size and a default, When the item is started, Then the default is recorded and shown', async () => {
+    // Arrange
+    const sut = startWith;
+    finish(30);
+
+    // Act
+    await sut({ S: 5, M: 12 }, 'T-002');
+
+    // Assert
+    expect(figures()).toEqual([12]);
+    expect(scene.printed()).toContain(
+      `T-002: estimate 12 tokens (default of size M); ${CAPPED}; ${NO_ERROR}`,
+    );
+  });
+
+  it.each([
+    {
+      item: 'T-002',
+      shown:
+        'no estimate: no finished item of size M, craftory policy estimate-M=<tokens> sets a default',
+    },
+    { item: 'T-003', shown: NOT_SIZED },
+    { item: 'T-004', shown: NOT_SIZED },
+    { item: 'T-099', shown: NOT_SIZED },
+  ])(
+    'Given nothing to estimate $item from, When it is started, Then that is said, no line is written, and it is launched',
+    async ({ item, shown }) => {
+      // Arrange
+      const sut = startWith;
+
+      // Act
+      await sut({ S: 5 }, item);
+
+      // Assert
+      expect(scene.printed()).toContain(
+        `${item}: ${shown}; ${CAPPED}; ${NO_ERROR}`,
+      );
+      expect(estimates()).toEqual([]);
+      expect(scene.launchesOf(item)).toHaveLength(1);
+    },
+  );
+
+  it.each([
+    { estimatesOf: [10], shown: 'past error 30 % (items: 1, worst 30 %)' },
+    { estimatesOf: [10, 100], shown: 'past error 20 % (items: 2, worst 30 %)' },
+  ])(
+    'Given finished items estimated at $estimatesOf, When the next item is started, Then it shows $shown',
+    async ({ estimatesOf, shown }) => {
+      // Arrange
+      const sut = startWith;
+      for (const [index, tokens] of estimatesOf.entries())
+        estimated(`F-00${index + 1}`, tokens);
+      finish(13, 91, 50);
+
+      // Act
+      await sut({});
+
+      // Assert
+      expect(scene.printed()).toContainEqual(
+        expect.stringMatching(/^T-001: estimate /),
+      );
+      expect(scene.printed()).toContainEqual(
+        expect.stringContaining(`; ${CAPPED}; ${shown}`),
+      );
+    },
+  );
+
+  it('Given an item that was launched, When it is built again, Then no other estimate is recorded nor shown', async () => {
+    // Arrange
+    const sut = startWith;
+    scene.answerAs('faithful');
+    await sut({ S: 5 }, 'T-001');
+    vi.mocked(console.log).mockClear();
+
+    // Act
+    await sut({ S: 6 }, 'T-001');
+
+    // Assert
+    const ofItem = estimates().filter(({ item }) => item === 'T-001');
+    expect(scene.launchesOf('T-001')).toHaveLength(2);
+    expect(ofItem).toHaveLength(1);
+    expect(scene.printed()).not.toContainEqual(
+      expect.stringMatching(/^T-001: /),
+    );
+  });
+
+  it.each<Cut>([
+    { when: 'before', line: 2, kind: 'estimate' },
+    { when: 'after', line: 2, kind: 'estimate' },
+    { when: 'before', line: 3, kind: 'launch' },
+  ])(
+    'Given craftory killed $when the line $kind, When it is started again, Then the same estimate is recorded once and the item is launched once',
+    async (cut) => {
+      // Arrange
+      const sut = startWith;
+      cutAt(cut);
+      const killed = await sut({ S: 5 });
+      cutAt(undefined);
+
+      // Act
+      await sut({ S: 5 });
+
+      // Assert
+      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
+      expect(figures()).toEqual([5]);
+      expect(scene.launchesOf('T-001')).toHaveLength(1);
+    },
+  );
+
+  it.each([
+    { changed: 'default', settings: { S: 6 }, cap: CAP, figures: [5, 6] },
+    { changed: 'cap', settings: { S: 5 }, cap: 21, figures: [5, 5] },
+  ])(
+    'Given an estimate recorded and never launched, When the $changed changed and the item is started, Then a new line holds it',
+    async ({ settings, cap, figures: expected }) => {
+      // Arrange
+      const sut = start;
+      cutAt({ when: 'after', line: 2, kind: 'estimate' });
+      await startWith({ S: 5 });
+      cutAt(undefined);
+      const { project } = scene.run;
+      const caps = { item: cap, system: 1_000_000 };
+
+      // Act
+      await toEnd(
+        sut({
+          ...scene.run,
+          project: { ...project, caps, estimates: settings },
+        }),
+      );
+
+      // Assert
+      expect(figures()).toEqual(expected);
+      expect(estimates().at(-1)?.cap).toBe(cap);
+    },
+  );
+
+  it('Given a remote that is gone, When an item is named, Then start fails before its launch', async () => {
+    // Arrange
+    const sut = startWith;
+    rmSync(remoteIn(scene.root), { recursive: true });
+
+    // Act
+    const end = await sut({ S: 5 }, 'T-001');
+
+    // Assert
+    expect(end).toContain('git');
+    expect(scene.kinds().at(-1)).toBe('start');
+  });
+});
diff --git a/test/loop.test.ts b/test/loop.test.ts
index e474cb0..a99eb0e 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -302,7 +302,7 @@ describe('the loop', () => {
       }),
     );
     expect(console.log).toHaveBeenNthCalledWith(
-      1,
+      2,
       told(
         'waiting',
         `T-001 waits for the merge of ${pullRequest(1)}`,
@@ -781,7 +781,7 @@ describe('the loop', () => {
     expect(stopsWhileBuilding).toEqual([]);
     expect(promptsWhilePaused).toEqual([promptOf('T-001')]);
     expect(console.log).toHaveBeenNthCalledWith(
-      1,
+      2,
       told('paused', 'craftory pause', 'craftory start'),
     );
     expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
diff --git a/test/scene.ts b/test/scene.ts
index 9eda969..c76fc56 100644
--- a/test/scene.ts
+++ b/test/scene.ts
@@ -33,6 +33,9 @@ const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
 // A resume after a crash comes after more than 90 s.
 const MAX_POLLS = 150;
 const CRAFT_COMMAND = '/craft:run';
+const BACKLOG = ITEMS.map(
+  (id) => `- [ ] **${id}** Item\n  - deps: none\n`,
+).join('');
 // Written by hand: a test must not repeat what src computes.
 const POLICY_FLAGS =
   '--policy push=always --policy propose=always --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always';
@@ -90,17 +93,17 @@ const isCleanup = ({ args }: Call): boolean =>
   args[1] === '--name' && !args.at(-1)?.startsWith(CRAFT_COMMAND);
 
 // Three accepted items, a checkout, and what the first run leaves: a worktree and a branch.
-export const openScene = (mode: string, state = 'MERGED') => {
+export const openScene = (
+  mode: string,
+  state = 'MERGED',
+  backlog = BACKLOG,
+) => {
   const root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
   const home = join(root, 'home');
   const path = join(root, 'toy');
   const journalFile = join(home, 'journal');
   mkdirSync(home);
-  publish(
-    createAuthor(root, 'main'),
-    'BACKLOG.md',
-    ITEMS.map((id) => `- [ ] **${id}** Item\n  - deps: none\n`).join(''),
-  );
+  publish(createAuthor(root, 'main'), 'BACKLOG.md', backlog);
   git(root, 'clone', remoteIn(root), path);
   git(path, 'worktree', 'add', `../toy-${RUN_ID}`, '-b', `feat/${RUN_ID}`);
   vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
diff --git a/test/spend.ts b/test/spend.ts
index 5a59036..19d0ab6 100644
--- a/test/spend.ts
+++ b/test/spend.ts
@@ -1,5 +1,6 @@
 import { writeFileSync } from 'node:fs';
-import { join } from 'node:path';
+import { basename, join } from 'node:path';
+import type { Transition } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 
 // What the hook of a session leaves. No content: the transcript is not there.
@@ -32,3 +33,31 @@ export const recordSpend = (
   const turn = { requestId: 'request-1', message: { usage } };
   return recordTranscript(home, fullId, `${JSON.stringify(turn)}\n`);
 };
+
+type Place = {
+  readonly home: string;
+  readonly path: string;
+  readonly append: (event: Transition) => void;
+};
+
+// An item that is done, with one launch for each spend. No tokens: that launch has no transcript.
+export const recordFinished = (
+  { home, path, append }: Place,
+  item: string,
+  ...spends: readonly (number | undefined)[]
+): void => {
+  const names = spends.map(
+    (_, index) => `${basename(path)}-${item}-${index + 1}`,
+  );
+  for (const [index, name] of names.entries()) {
+    const opening = { path, item, name, prompt: item, stateDir: name };
+    append({ kind: 'launch', ...opening, flags: [], approvals: {} });
+    append({ kind: 'session', path, name, shortId: name, fullId: name });
+    const tokens = spends[index];
+    if (tokens !== undefined) recordSpend(home, name, tokens);
+  }
+  const status = { kind: 'finished', url: 'https://example.test/1' } as const;
+  append({ kind: 'status', path, status });
+  append({ kind: 'done', path, item });
+  append({ kind: 'settled', path, stateDir: names.at(-1) ?? '' });
+};
diff --git a/test/start.test.ts b/test/start.test.ts
index 3eddd85..9453068 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -43,6 +43,8 @@ const LOOK_MS = 10 * POLL_MS;
 const UNSEEN =
   'toy-T-001-1 may be alive or dead: the session listing does not show it';
 const DEAD = 'toy-T-001-1 is dead, with no status';
+const ESTIMATE =
+  'T-001: no estimate: its size in the backlog is not S, M or L; cap 20000000 tokens; no past error yet';
 const TOOK_OVER = 'a newer craftory start took over toy';
 const LEFT_TO_ITSELF =
   'toy-T-001-1 is dead, with no status, after 2 resumes: claude attach 92888960 opens it, craftory pause --now cuts it';
@@ -633,7 +635,7 @@ describe('start', () => {
       expect(beforeTenth).toEqual(['--bg', 'agents']);
       expect(atTenth).toEqual(['--bg', 'agents', 'agents']);
       expect(commands()).toEqual(['--bg', 'agents', 'agents', 'agents']);
-      expect(printed()).toEqual([]);
+      expect(printed()).toEqual([ESTIMATE]);
       await finish(ended);
     });
 
@@ -654,7 +656,7 @@ describe('start', () => {
         await nextLook();
 
         // Assert
-        expect(printed()).toEqual([line]);
+        expect(printed()).toEqual([ESTIMATE, line]);
         expect(commands()).toEqual(['--bg', 'agents', 'agents', 'agents']);
         expect(kinds()).toEqual(['start', 'launch', 'session']);
         expect(vi.getTimerCount()).toBe(1);
@@ -706,6 +708,7 @@ describe('start', () => {
           at: expect.any(String),
         });
         expect(printed()).toEqual([
+          ESTIMATE,
           DEAD,
           'toy-T-001-1 is resumed after a crash, 1 of 2',
         ]);
@@ -749,6 +752,7 @@ describe('start', () => {
         expect(afterIt).toBe(2);
         expect(resumes()).toHaveLength(2);
         expect(printed()).toEqual([
+          ESTIMATE,
           DEAD,
           'toy-T-001-1 is resumed after a crash, 1 of 2',
           'toy-T-001-1 is resumed after a crash, 2 of 2',
@@ -907,7 +911,7 @@ describe('start', () => {
       }
 
       // Assert
-      expect(printed()).toEqual([UNSEEN, UNSEEN]);
+      expect(printed()).toEqual([ESTIMATE, UNSEEN, UNSEEN]);
       await finish(ended);
     });
 
@@ -926,6 +930,7 @@ describe('start', () => {
 
       // Assert
       expect(printed()).toEqual([
+        ESTIMATE,
         'toy-T-001-1 waits on a background task: Design',
         'toy-T-001-1 waits on a background task: Plan',
       ]);
```

29 tests fail. The first one is the evidence: `Given three finished items of its size`.

| Test | Fails because |
|---|---|
| Three finished items | The lines are `start`, `launch`, `session`: no `estimate` |
| One, two and four finished items; two launches added; the default; the changed default and cap | There is no `estimate` line: `[]` |
| An unknown spend; nothing to estimate from (4); the past error (2) | Nothing is printed on an estimate |
| An item built again | It has no `estimate` line, and one is expected |
| The three kills | The line that is cut is a `launch` or a `session`, not an `estimate` |
| The remote that is gone | The item is launched and its run is journaled before the fetch fails |
| Seven cases of test/start.test.ts, two of test/loop.test.ts | The line of the estimate is not printed |

GREEN. Apply this diff:

```diff
diff --git a/src/estimate.ts b/src/estimate.ts
new file mode 100644
index 0000000..0a5174b
--- /dev/null
+++ b/src/estimate.ts
@@ -0,0 +1,144 @@
+import { type Item, isSize, type Size } from './backlog.ts';
+import { capsOf } from './caps.ts';
+import { linesOf } from './hand-off.ts';
+import { journalPath } from './home.ts';
+import { appendEvent, type JournalEvent, type Transition } from './journal.ts';
+import { type SessionSpend, spendOf } from './meter.ts';
+import type { Project } from './registry.ts';
+
+type Estimate = Extract<Transition, { readonly kind: 'estimate' }>;
+
+export type Offer = {
+  readonly line: Estimate;
+  readonly shown: string;
+};
+
+// An item with an unknown spend is left out: a part of a spend is not a spend.
+type Finished = {
+  readonly size: string | undefined;
+  readonly spent: number;
+  readonly estimated: number | undefined;
+};
+
+type Figure = { readonly tokens?: number; readonly source: string };
+
+const medianOf = (values: readonly number[]): number | undefined => {
+  const sorted = values.toSorted((one, other) => one - other);
+  const upper = sorted[Math.floor(sorted.length / 2)];
+  const lower = sorted[Math.ceil(sorted.length / 2) - 1];
+  if (upper === undefined || lower === undefined) return undefined;
+  return Math.round((lower + upper) / 2);
+};
+
+const lastEstimate = (
+  lines: readonly JournalEvent[],
+  item: string,
+): Estimate | undefined =>
+  lines
+    .filter((line) => line.kind === 'estimate')
+    .findLast((line) => line.item === item);
+
+// Undefined when a launch has no transcript, or when none has one.
+const knownSpend = (rows: readonly SessionSpend[]): number | undefined => {
+  const known = rows.flatMap(({ tokens }) => tokens ?? []);
+  if (known.length === 0 || known.length < rows.length) return undefined;
+  return known.reduce((sum, tokens) => sum + tokens, 0);
+};
+
+const finishedIn = (
+  home: string,
+  { path }: Project,
+  items: readonly Item[],
+): readonly Finished[] => {
+  const lines = linesOf(home, path);
+  const isDone = (id: string): boolean =>
+    lines.some((line) => line.kind === 'done' && line.item === id);
+  const rows = spendOf(
+    home,
+    path,
+    ({ kind, item }) => kind === 'launch' && isDone(item),
+  );
+  return items.flatMap(({ id, size }) => {
+    const spent = knownSpend(rows.filter(({ item }) => item === id));
+    if (spent === undefined) return [];
+    return [{ size, spent, estimated: lastEstimate(lines, id)?.tokens }];
+  });
+};
+
+const defaultOf = ({ estimates = {} }: Project, size: Size): Figure => {
+  const tokens = estimates[size];
+  if (tokens !== undefined)
+    return { tokens, source: `default of size ${size}` };
+  return {
+    source: `no finished item of size ${size}, craftory policy estimate-${size}=<tokens> sets a default`,
+  };
+};
+
+const figureOf = (
+  project: Project,
+  finished: readonly Finished[],
+  size: string | undefined,
+): Figure => {
+  if (!isSize(size))
+    return { source: 'its size in the backlog is not S, M or L' };
+  const alike = finished.filter((item) => item.size === size);
+  const tokens = medianOf(alike.map(({ spent }) => spent));
+  if (tokens === undefined) return defaultOf(project, size);
+  const source = `median of size ${size}, finished items: ${alike.length}`;
+  return { tokens, source };
+};
+
+const shownFigure = ({ tokens, source }: Figure): string =>
+  tokens === undefined
+    ? `no estimate: ${source}`
+    : `estimate ${tokens} tokens (${source})`;
+
+const errorOf = (spent: number, estimated: number): number =>
+  Math.round((Math.abs(spent - estimated) / estimated) * 100);
+
+const pastError = (finished: readonly Finished[]): string => {
+  const errors = finished.flatMap(({ spent, estimated }) =>
+    estimated === undefined ? [] : [errorOf(spent, estimated)],
+  );
+  const median = medianOf(errors);
+  if (median === undefined) return 'no past error yet';
+  return `past error ${median} % (items: ${errors.length}, worst ${Math.max(...errors)} %)`;
+};
+
+// The estimate of an item covers all its launches, as its cap does.
+const isLaunched = (lines: readonly JournalEvent[], item: string): boolean =>
+  lines.some((line) => line.kind === 'launch' && line.item === item);
+
+export const offerOf = (
+  home: string,
+  project: Project,
+  items: readonly Item[],
+  item: string,
+): Offer | undefined => {
+  const { path } = project;
+  if (isLaunched(linesOf(home, path), item)) return undefined;
+  const finished = finishedIn(home, project, items);
+  const size = items.find(({ id }) => id === item)?.size;
+  const figure = figureOf(project, finished, size);
+  const cap = capsOf(project).item;
+  const { tokens } = figure;
+  const given = tokens === undefined ? {} : { tokens };
+  return {
+    line: { kind: 'estimate', path, item, ...given, cap },
+    shown: `${shownFigure(figure)}; cap ${cap} tokens; ${pastError(finished)}`,
+  };
+};
+
+const isRecorded = (
+  home: string,
+  { path, item, tokens, cap }: Estimate,
+): boolean => {
+  const last = lastEstimate(linesOf(home, path), item);
+  return last?.tokens === tokens && last?.cap === cap;
+};
+
+export const recordOffer = (home: string, { line, shown }: Offer): void => {
+  if (line.tokens !== undefined && !isRecorded(home, line))
+    appendEvent(journalPath(home), line);
+  console.log(`${line.item}: ${shown}`);
+};
diff --git a/src/journal.ts b/src/journal.ts
index 6a525b2..8239741 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -86,6 +86,15 @@ export type Transition =
       readonly cleans: string;
       readonly hooks?: string;
     }
+  | {
+      // What the owner is shown before the first launch of an item. No check of a spend reads it.
+      readonly kind: 'estimate';
+      readonly path: string;
+      readonly item: string;
+      // None when there is no estimate: that is not zero.
+      readonly tokens?: number;
+      readonly cap: number;
+    }
   | { readonly kind: 'run'; readonly runId: string }
   | {
       readonly kind: 'status';
diff --git a/src/start.ts b/src/start.ts
index 3b96c35..862c440 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -18,6 +18,7 @@ import { launchCraft, recordRunId } from './craft.ts';
 import { GRACE_PERIOD_MS, resumeCrashed } from './crash.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
+import { offerOf, recordOffer } from './estimate.ts';
 import {
   findLaunched,
   isCutCleanup,
@@ -421,16 +422,27 @@ const build = async (
   await cleanUp(run);
 };
 
-const buildFrom = async (run: Ordered, first?: string): Promise<void> => {
+const refuseToLaunch = (run: Ordered, item: string): void => {
+  refuseBuilding(run);
+  refuseSpent(itemBudget(run.home, run.project, item), item);
+  refuseOpen(run, item);
+};
+
+const buildFrom = async (
+  run: Ordered,
+  fetched: Scope,
+  first?: string,
+): Promise<void> => {
+  let scope = fetched;
   let item = first;
   while (item !== undefined) {
-    refuseBuilding(run);
-    refuseSpent(itemBudget(run.home, run.project, item), item);
-    refuseOpen(run, item);
+    refuseToLaunch(run, item);
+    const offer = offerOf(run.home, run.project, scope.items, item);
+    if (offer !== undefined) recordOffer(run.home, offer);
     tellKeptByDiscard(run.home, run.project.path, item);
     const stateDir = newStateDir(run.home);
     await build(run, item, stateDir);
-    const scope = freshScope(run);
+    scope = freshScope(run);
     const election = readElection(stateDir);
     if (election !== undefined) recordElection(run.home, scope, election);
     tellRest(run, scope);
@@ -441,13 +453,12 @@ const buildFrom = async (run: Ordered, first?: string): Promise<void> => {
   }
 };
 
-const buildNext = (run: Ordered): Promise<void> => {
-  const scope = freshScope(run);
+const buildNext = (run: Ordered, scope: Scope): Promise<void> => {
   const last = lastHandOff(run.home, scope.path);
   const election = last && readElection(last.stateDir);
   if (election !== undefined) recordElection(run.home, scope, election);
   tellRest(run, scope);
-  return buildFrom(run, itemToBuild(scope, last && promptAfter(last)));
+  return buildFrom(run, scope, itemToBuild(scope, last && promptAfter(last)));
 };
 
 export const start = async (asked: Start): Promise<void> => {
@@ -463,9 +474,10 @@ export const start = async (asked: Start): Promise<void> => {
   await endRun(run, unsettledRun(home, path));
   await mergeDecided(run);
   await cleanUp(run);
+  const scope = freshScope(run);
   // The item that ended above is the one asked for: it is not built a second time.
   const wanted = ended?.item === item ? undefined : item;
   const named = namedItem(run, wanted ?? itemToRebuild(home, path));
-  if (named !== undefined) return buildFrom(run, named);
-  return buildNext(run);
+  if (named !== undefined) return buildFrom(run, scope, named);
+  return buildNext(run, scope);
 };
```

The three files pass. REFACTOR: the three refusals of `buildFrom` are now `refuseToLaunch`, in the diff above.

### Gate

```sh
npx vitest run test/estimate.test.ts test/start.test.ts test/loop.test.ts
npm test
```

The first command after each step. The second one once, before the commit. 93 tests pass in the first one. The second one also runs the other tests that use `openScene`: none of them changes.

### Commit

`feat: record and show the estimate of an item before its first launch`

## Part 3 — The approval of an estimate

### Context

- `src/estimate.ts`: new `pendingEstimate`, internal; `Offer` gets `needsApproval`; `recordOffer` tells the state.
- `src/start.ts`: `buildFrom` returns when the offer needs an approval.
- `src/cli.ts`: `acceptItem` asks with the figures, through `confirmChanges`.
- `test/estimate.test.ts`: the gate, 17 cases more at the end of its `describe`.
- `test/cli.test.ts`: `accept, park and skip` gets 7 cases more.

```ts
// new, in src/estimate.ts
pendingEstimate(events: readonly JournalEvent[], path: string, item: string): Estimate | undefined
// after Part 2 → after this part
type Offer = { line; shown }                                                     → { line; shown; needsApproval: boolean }
recordOffer(home: string, offer: Offer): void                                    → (home: string, project: Project, offer: Offer): void
// new, in src/cli.ts, private
acceptanceOf(home: string, project: Project, item: string): string               // the text of the question
// used as they are
needsApproval(settings, tokens): boolean                                         // src/estimate-settings.ts
tell(home: string, project: Project, state: ProjectState): void                  // src/project-state.ts: prints, journals once
confirmChanges(invocation, changesNow: () => readonly string[]): Promise<void>   // src/cli.ts: it asks, then computes the change again
```

Facts:

- An estimate waits when the last `estimate`, `accept` or `launch` line of the item is an `estimate`. An `accept` given before the figure approves none.
- `offerOf` also gives `undefined` when an `accept` came after the last `estimate` line. The approved figure is not computed again.
- When the approval is needed, the line is written with no tokens too: `accept` reads it. Else an item with no estimate still writes none.
- `start` then ends with exit 0, elected or named. It prints, on two lines:
  `toy is waiting: T-007 has an estimate to approve: estimate 6927507 tokens (median of size S, finished items: 3); cap 20000000 tokens; no past error yet`, then
  `  ends with: craftory accept T-007 then craftory start T-007, or craftory skip or park T-007`.
- The questions are `accept T-007 in toy with an estimate of 6927507 tokens and a cap of 20000000? [y/N] `, `accept T-007 in toy with no estimate and a cap of 20000000? [y/N] `, and `accept T-007 in toy? [y/N] ` as today.
- `accept` fetches nothing, computes no estimate, writes the line of today and does not go on to `start`.
- An `estimate` line written during the answer changes the question, so `confirmChanges` refuses the yes.
- `confirm` stays in src/cli.ts: `confirmChanges` and `hostOf` call it.
- No existing assertion moves in this part.

### TDD steps

RED. Apply this diff, then run test/estimate.test.ts and test/cli.test.ts:

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index ba7490a..752f18e 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -602,6 +602,105 @@ describe('craftory', () => {
       expect(questions).toEqual(['accept T-001 in toy? [y/N] ']);
     });
 
+    const estimateLine = (tokens: number | undefined): void =>
+      appendEvent(join(home, 'journal'), {
+        kind: 'estimate',
+        path: checkout,
+        item: 'T-001',
+        ...(tokens === undefined ? {} : { tokens }),
+        cap: 30,
+      });
+
+    it.each([
+      {
+        given: 'an estimate',
+        tokens: 7,
+        change:
+          'accept T-001 in toy with an estimate of 7 tokens and a cap of 30',
+      },
+      {
+        given: 'a missing estimate',
+        tokens: undefined,
+        change: 'accept T-001 in toy with no estimate and a cap of 30',
+      },
+    ])(
+      'Given $given to approve, When the item is accepted twice, Then the first question alone names it',
+      async ({ tokens, change }) => {
+        // Arrange
+        const sut = craftory;
+        await invoke(...INIT);
+        estimateLine(tokens);
+        const first = terminal('y');
+        const second = terminal('y');
+
+        // Act
+        await sut({ ...invocation('accept', 'T-001'), ...first });
+        await sut({ ...invocation('accept', 'T-001'), ...second });
+
+        // Assert
+        expect(first.questions).toEqual([`${change}? [y/N] `]);
+        expect(second.questions).toEqual(['accept T-001 in toy? [y/N] ']);
+        expect(readJournal(join(home, 'journal'))).toMatchObject([
+          { kind: 'estimate' },
+          { kind: 'accept', item: 'T-001', origin: 'cli' },
+          { kind: 'accept', item: 'T-001', origin: 'cli' },
+        ]);
+      },
+    );
+
+    it('Given an estimate of T-001 to approve, When T-002 is accepted, Then its question names no estimate', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      estimateLine(7);
+      const { input, output, questions } = terminal('y');
+
+      // Act
+      await sut({ ...invocation('accept', 'T-002'), input, output });
+
+      // Assert
+      expect(questions).toEqual(['accept T-002 in toy? [y/N] ']);
+    });
+
+    it.each(NOT_YES)(
+      'Given an estimate to approve and $given, When the item is accepted, Then it throws and nothing is journaled',
+      async ({ answer }) => {
+        // Arrange
+        const sut = answered;
+        await invoke(...INIT);
+        estimateLine(7);
+
+        // Act / Assert
+        await expect(sut(answer, 'accept', 'T-001')).rejects.toThrow(
+          new Error(
+            'nothing changed: accept T-001 in toy with an estimate of 7 tokens and a cap of 30 needs your yes at a terminal',
+          ),
+        );
+        expect(readJournal(join(home, 'journal'))).toHaveLength(1);
+      },
+    );
+
+    it('Given an estimate to approve, When another one is recorded during the answer, Then the yes is refused and no accept is journaled', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      estimateLine(7);
+      const { input, output } = terminal('y');
+      output.prependOnceListener('data', () => estimateLine(8));
+
+      // Act / Assert
+      await expect(
+        sut({ ...invocation('accept', 'T-001'), input, output }),
+      ).rejects.toThrow(
+        new Error(
+          'nothing changed: the project changed before your yes, give the order again',
+        ),
+      );
+      expect(
+        readJournal(join(home, 'journal')).map(({ kind }) => kind),
+      ).toEqual(['estimate', 'estimate']);
+    });
+
     it.each(NOT_YES)(
       'Given $given, When an item is accepted, Then it throws and nothing is journaled',
       async ({ answer }) => {
diff --git a/test/estimate.test.ts b/test/estimate.test.ts
index f34e182..c0c7def 100644
--- a/test/estimate.test.ts
+++ b/test/estimate.test.ts
@@ -317,4 +317,205 @@ describe('the estimate of an item', () => {
     expect(end).toContain('git');
     expect(scene.kinds().at(-1)).toBe('start');
   });
+
+  const accept = (item: string): void =>
+    scene.append({ kind: 'accept', path: scene.path, item, origin: 'cli' });
+  const launched = () =>
+    scene
+      .journal()
+      .flatMap((line) => (line.kind === 'launch' ? [line.item] : []));
+  const toldToApprove = (item: string, shown: string): string =>
+    `toy is waiting: ${item} has an estimate to approve: ${shown}; ${CAPPED}; ${NO_ERROR}\n  ends with: craftory accept ${item} then craftory start ${item}, or craftory skip or park ${item}`;
+
+  it.each([{ named: undefined }, { named: 'T-001' }])(
+    'Given estimates that are always approved and an item accepted before, When start is asked for $named, Then nothing is launched until the item is accepted again',
+    async ({ named }) => {
+      // Arrange
+      const sut = startWith;
+      const settings = { S: 5, approval: 'always' } as const;
+      const before = scene.kinds().length;
+
+      // Act
+      const end = await sut(settings, named);
+      const kinds = scene.kinds().slice(before);
+      accept('T-001');
+      await sut(settings, named);
+
+      // Assert
+      expect(end).toBe('ended');
+      expect(kinds).toEqual(['start', 'estimate', 'state']);
+      expect(scene.printed()).toContain(
+        toldToApprove('T-001', 'estimate 5 tokens (default of size S)'),
+      );
+      expect(figures()).toEqual([5]);
+      expect(scene.launchesOf('T-001')).toHaveLength(1);
+    },
+  );
+
+  it.each([
+    { given: 'one token under it', settings: { M: 9 }, items: ['T-002'] },
+    { given: 'at it', settings: { M: 10 }, items: [] },
+    { given: 'one token over it', settings: { M: 11 }, items: [] },
+    { given: 'that is not there', settings: {}, items: [] },
+  ])(
+    'Given approvals from a threshold and an estimate $given, When the item is started, Then what is launched is $items',
+    async ({ settings, items }) => {
+      // Arrange
+      const sut = startWith;
+
+      // Act
+      await sut({ ...settings, approval: 10 }, 'T-002');
+
+      // Assert
+      expect(launched()).toEqual(items);
+    },
+  );
+
+  it('Given an item with no estimate to approve, When it is started twice, Then one line with no tokens is recorded, and an accept launches it', async () => {
+    // Arrange
+    const sut = startWith;
+    const settings = { approval: 'always' } as const;
+
+    // Act
+    await sut(settings, 'T-003');
+    await sut(settings, 'T-003');
+    const recorded = estimates();
+    accept('T-003');
+    await sut(settings, 'T-003');
+
+    // Assert
+    expect(recorded).toEqual([
+      {
+        kind: 'estimate',
+        path: scene.path,
+        item: 'T-003',
+        cap: CAP,
+        at: expect.any(String),
+      },
+    ]);
+    expect(scene.printed()).toContain(toldToApprove('T-003', NOT_SIZED));
+    expect(launched()).toEqual(['T-003']);
+  });
+
+  it('Given an estimate to approve, When the default changes before the accept, then after it, Then only the first change makes a new line', async () => {
+    // Arrange
+    const sut = startWith;
+    await sut({ S: 5, approval: 'always' });
+
+    // Act
+    await sut({ S: 6, approval: 'always' });
+    accept('T-001');
+    await sut({ S: 7, approval: 'always' });
+
+    // Assert
+    expect(figures()).toEqual([5, 6]);
+    expect(launched()).toEqual(['T-001']);
+  });
+
+  it('Given an estimate to approve, When the policy moves to never, Then the next start launches the item', async () => {
+    // Arrange
+    const sut = startWith;
+    await sut({ S: 5, approval: 'always' });
+
+    // Act
+    await sut({ S: 5, approval: 'never' });
+
+    // Assert
+    expect(figures()).toEqual([5]);
+    expect(launched()).toEqual(['T-001']);
+  });
+
+  it('Given an estimate to approve, When another item under the threshold is started, Then that one is launched', async () => {
+    // Arrange
+    const sut = startWith;
+    const settings = { S: 50, M: 5, approval: 10 };
+    await sut(settings);
+
+    // Act
+    await sut(settings, 'T-002');
+
+    // Assert
+    expect(launched()).toEqual(['T-002']);
+  });
+
+  it('Given an item whose estimate needs no approval, When it is done, Then the next one waits for the approval of its own', async () => {
+    // Arrange
+    const sut = startWith;
+    scene.answerAs('faithful');
+
+    // Act
+    const end = await sut({ S: 5, approval: 10 });
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(launched()).toEqual(['T-001']);
+    expect(estimates().map(({ item }) => item)).toEqual(['T-001', 'T-003']);
+  });
+
+  it.each<Cut>([
+    { when: 'before', line: 2, kind: 'estimate' },
+    { when: 'after', line: 2, kind: 'estimate' },
+    { when: 'before', line: 3, kind: 'state' },
+    { when: 'after', line: 3, kind: 'state' },
+  ])(
+    'Given craftory killed $when the line $kind of an estimate to approve, When it is started again, Then the estimate and the state are each recorded once, and nothing is launched',
+    async (cut) => {
+      // Arrange
+      const sut = startWith;
+      const settings = { S: 5, approval: 'always' } as const;
+      cutAt(cut);
+      const killed = await sut(settings);
+      cutAt(undefined);
+
+      // Act
+      const end = await sut(settings);
+
+      // Assert
+      const recorded = scene
+        .kinds()
+        .filter((kind) => kind !== 'accept' && kind !== 'start');
+      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
+      expect(end).toBe('ended');
+      expect(recorded).toEqual(['estimate', 'state']);
+    },
+  );
+
+  it('Given a run launched with no estimate, When estimates are always approved from then on, Then it goes on to its end and none is asked for it', async () => {
+    // Arrange
+    const sut = startWith;
+    const { path } = scene;
+    cutAt({ when: 'after', line: 3, kind: 'session' });
+    await toEnd(start({ ...scene.run, item: 'T-003' }));
+    cutAt(undefined);
+
+    // Act
+    await sut({ approval: 'always' });
+
+    // Assert
+    const ofItem = estimates().filter(({ item }) => item === 'T-003');
+    expect(ofItem).toEqual([]);
+    expect(scene.journal()).toContainEqual(
+      expect.objectContaining({ kind: 'blocked', path, item: 'T-003' }),
+    );
+    expect(launched()).toEqual(['T-003']);
+  });
+
+  it('Given an item launched with no estimate, then discarded, When estimates are always approved from then on, Then it is built again and none is asked for it', async () => {
+    // Arrange
+    const sut = startWith;
+    const { path } = scene;
+    await sut({}, 'T-003');
+    const launch = scene.journal().find((line) => line.kind === 'launch');
+    const stateDir = launch?.stateDir ?? '';
+    const item = 'T-003';
+    scene.append({ kind: 'discard', path, item, stateDir, origin: 'cli' });
+
+    // Act
+    await sut({ approval: 'always' });
+
+    // Assert
+    const ofItem = estimates().filter((line) => line.item === item);
+    expect(ofItem).toEqual([]);
+    expect(launched()).toEqual([item, item]);
+  });
 });
```

20 tests fail:

| Test | Fails because |
|---|---|
| Always approved, elected and named | The item is launched: the start ends with `T-001 is blocked`, not `ended` |
| A threshold: at it, over it, no estimate | T-002 is launched |
| No estimate to approve, started twice | No line is written for it |
| The default changes before the accept, then after it | The first start launched the item: there is one figure, not two |
| Another item under the threshold | T-001 was launched too |
| The next one of the loop | T-003 and T-002 are launched too |
| The four kills | No `state` line follows the estimate, and the next start launches the item |
| An item discarded, then built again | The loop goes on to T-001 and T-002, which nothing holds |
| `accept`: the two questions with figures; `n`, an empty answer, no terminal | The question holds no figure |
| `accept`: another estimate during the answer | The yes is taken |

GUARD, in the same diff. These pass before the GREEN, and must still pass after it:

| Test | Passes because |
|---|---|
| A threshold: one token under it | Nothing is gated yet |
| The policy moves to `never` while it waits | The first start launches the item, once |
| A run launched with no estimate, then `always` | An open run is adopted, and `buildFrom` is not called for it |
| `accept T-002` while an estimate of T-001 waits | The question has no figure yet |
| test/raise.test.ts, not changed: a raised cap holds at the next start | `itemBudget` reads the `retry` line, and no estimate |

GREEN. Apply this diff:

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 308dc4d..8393bbe 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -23,6 +23,7 @@ import {
   widenedCaps,
 } from './caps.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
+import { pendingEstimate } from './estimate.ts';
 import {
   type EstimateSettings,
   estimateEntriesOf,
@@ -32,7 +33,7 @@ import {
 } from './estimate-settings.ts';
 import { journalPath } from './home.ts';
 import { init, linesToCommit } from './init.ts';
-import { appendEvent } from './journal.ts';
+import { appendEvent, readJournalSoFar } from './journal.ts';
 import { cutRun } from './pause.ts';
 import { printable } from './printable.ts';
 import { type Project, readProjects, registerProject } from './registry.ts';
@@ -273,13 +274,29 @@ const runRetry = async (
   return runStart(invocation, []);
 };
 
+const acceptanceOf = (
+  home: string,
+  { name, path }: Project,
+  item: string,
+): string => {
+  const change = `accept ${item} in ${name}`;
+  const events = readJournalSoFar(journalPath(home));
+  const pending = pendingEstimate(events, path, item);
+  if (pending === undefined) return change;
+  const { tokens, cap } = pending;
+  const figure =
+    tokens === undefined ? 'no estimate' : `an estimate of ${tokens} tokens`;
+  return `${change} with ${figure} and a cap of ${cap}`;
+};
+
 const acceptItem = async (
   invocation: Invocation,
   item: string,
 ): Promise<void> => {
   const home = homeOf(invocation);
-  const { name, path } = projectAt(home, invocation.directory);
-  await confirm(invocation, `accept ${item} in ${name}`);
+  const project = projectAt(home, invocation.directory);
+  const { path } = project;
+  await confirmChanges(invocation, () => [acceptanceOf(home, project, item)]);
   appendEvent(journalPath(home), { kind: 'accept', path, item, origin: 'cli' });
 };
 
diff --git a/src/estimate.ts b/src/estimate.ts
index 0a5174b..f15b873 100644
--- a/src/estimate.ts
+++ b/src/estimate.ts
@@ -1,9 +1,11 @@
 import { type Item, isSize, type Size } from './backlog.ts';
 import { capsOf } from './caps.ts';
+import { needsApproval } from './estimate-settings.ts';
 import { linesOf } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, type JournalEvent, type Transition } from './journal.ts';
 import { type SessionSpend, spendOf } from './meter.ts';
+import { type ProjectState, tell } from './project-state.ts';
 import type { Project } from './registry.ts';
 
 type Estimate = Extract<Transition, { readonly kind: 'estimate' }>;
@@ -11,6 +13,7 @@ type Estimate = Extract<Transition, { readonly kind: 'estimate' }>;
 export type Offer = {
   readonly line: Estimate;
   readonly shown: string;
+  readonly needsApproval: boolean;
 };
 
 // An item with an unknown spend is left out: a part of a spend is not a spend.
@@ -22,6 +25,8 @@ type Finished = {
 
 type Figure = { readonly tokens?: number; readonly source: string };
 
+const DECIDING: readonly string[] = ['estimate', 'accept', 'launch'];
+
 const medianOf = (values: readonly number[]): number | undefined => {
   const sorted = values.toSorted((one, other) => one - other);
   const upper = sorted[Math.floor(sorted.length / 2)];
@@ -38,6 +43,23 @@ const lastEstimate = (
     .filter((line) => line.kind === 'estimate')
     .findLast((line) => line.item === item);
 
+// An accept that comes before the estimate approves none: the owner had no figure.
+export const pendingEstimate = (
+  events: readonly JournalEvent[],
+  path: string,
+  item: string,
+): Estimate | undefined => {
+  const last = events.findLast(
+    (event) =>
+      DECIDING.includes(event.kind) &&
+      'path' in event &&
+      'item' in event &&
+      event.path === path &&
+      event.item === item,
+  );
+  return last?.kind === 'estimate' ? last : undefined;
+};
+
 // Undefined when a launch has no transcript, or when none has one.
 const knownSpend = (rows: readonly SessionSpend[]): number | undefined => {
   const known = rows.flatMap(({ tokens }) => tokens ?? []);
@@ -109,6 +131,14 @@ const pastError = (finished: readonly Finished[]): string => {
 const isLaunched = (lines: readonly JournalEvent[], item: string): boolean =>
   lines.some((line) => line.kind === 'launch' && line.item === item);
 
+const isApproved = (
+  lines: readonly JournalEvent[],
+  path: string,
+  item: string,
+): boolean =>
+  lastEstimate(lines, item) !== undefined &&
+  pendingEstimate(lines, path, item) === undefined;
+
 export const offerOf = (
   home: string,
   project: Project,
@@ -116,7 +146,9 @@ export const offerOf = (
   item: string,
 ): Offer | undefined => {
   const { path } = project;
-  if (isLaunched(linesOf(home, path), item)) return undefined;
+  const lines = linesOf(home, path);
+  if (isLaunched(lines, item) || isApproved(lines, path, item))
+    return undefined;
   const finished = finishedIn(home, project, items);
   const size = items.find(({ id }) => id === item)?.size;
   const figure = figureOf(project, finished, size);
@@ -126,6 +158,7 @@ export const offerOf = (
   return {
     line: { kind: 'estimate', path, item, ...given, cap },
     shown: `${shownFigure(figure)}; cap ${cap} tokens; ${pastError(finished)}`,
+    needsApproval: needsApproval(project.estimates, tokens),
   };
 };
 
@@ -137,8 +170,19 @@ const isRecorded = (
   return last?.tokens === tokens && last?.cap === cap;
 };
 
-export const recordOffer = (home: string, { line, shown }: Offer): void => {
-  if (line.tokens !== undefined && !isRecorded(home, line))
-    appendEvent(journalPath(home), line);
-  console.log(`${line.item}: ${shown}`);
+const approvalState = (item: string, shown: string): ProjectState => ({
+  state: 'waiting',
+  reason: `${item} has an estimate to approve: ${shown}`,
+  endedBy: `craftory accept ${item} then craftory start ${item}, or craftory skip or park ${item}`,
+});
+
+export const recordOffer = (
+  home: string,
+  project: Project,
+  { line, shown, needsApproval: isAsked }: Offer,
+): void => {
+  const says = line.tokens !== undefined || isAsked;
+  if (says && !isRecorded(home, line)) appendEvent(journalPath(home), line);
+  if (isAsked) tell(home, project, approvalState(line.item, shown));
+  else console.log(`${line.item}: ${shown}`);
 };
diff --git a/src/start.ts b/src/start.ts
index 862c440..b488672 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -438,7 +438,8 @@ const buildFrom = async (
   while (item !== undefined) {
     refuseToLaunch(run, item);
     const offer = offerOf(run.home, run.project, scope.items, item);
-    if (offer !== undefined) recordOffer(run.home, offer);
+    if (offer !== undefined) recordOffer(run.home, run.project, offer);
+    if (offer?.needsApproval) return;
     tellKeptByDiscard(run.home, run.project.path, item);
     const stateDir = newStateDir(run.home);
     await build(run, item, stateDir);
```

The two files pass. REFACTOR: nothing.

### Gate

```sh
npx vitest run test/estimate.test.ts test/cli.test.ts test/raise.test.ts
npm test
```

The first command after each step. The second one once, before the commit. 210 tests pass in the first one.

### Commit

`feat: hold an item until the owner approves its estimate, by an accept given after it`
