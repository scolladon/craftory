# Plan — confirm-widening-orders

> Source: design doc `docs/design/confirm-widening-orders.md` · Rulings `R-221 to R-226`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, one after the other, in one working tree and one PR.

```
 Part 1  confirm(change): a yes at a terminal ─► accept, policy, init      R1 to R7
 Part 2  orderFresh: refusals ─► confirm ─► count of lines ─► discard      R1, R2, R3, R4, R5
```

After Part 1, a `retry` that discards still asks nothing, as today. It is one PR: no release holds that state.

Both parts were built in this order in a throwaway copy, and each red below was seen there. `npm test` then passes: 1682 tests.

Rules, for each part:

- Red test first. Apply the test diff, see the stated failures, then write the GREEN of each cycle in order.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root.
- Vitest does not check types: the gate does. After a test diff, `tsc` may name what its GREEN adds.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- A test has a home of its own in a temp directory. Never run craftory.ts, `claude` or `gh` by hand, and never touch the real home.
- CI's Node 24.2.0 prints a warning on stderr for a .ts entry: look for a text in it, never compare it whole.
- Never touch src/guard.ts, src/init.ts, src/journal.ts, src/processes.ts or craftory.ts.
- Mutation testing comes later: **never run it yourself**.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md or the docs.

`npm test` takes a few minutes: run it in the background.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**: `widenedBy`, `isYes`,
`LIST_SEPARATOR` (src/approvals.ts) and `Host` (src/retry.ts). The usage text does not change.

Two points go past the snippets of the design:

- `confirmWidening` became `wideningOf` and `confirmChanges`. One `init` can hold two changes, and gets one question for both.
- `runInit` calls `refuseUnpublishable` before the question. `init` calls it too, but after: an impossible order must be refused first.

## Part 1 — A yes at a terminal for accept, policy and init

### Context

- `src/approvals.ts`. New: `widenedBy(before, after): readonly string[]`, `isYes(answer): boolean`. `LIST_SEPARATOR` (`' and '`) is now exported.
  `askMissing` uses `isYes`.
- `src/cli.ts`. Signatures that change:

```ts
// today
askAtTerminal(invocation, given: Approvals): Promise<Approvals>          // looks at isTTY itself
orderItem(invocation, kind: 'accept' | 'park' | 'skip', item): void
setPolicy(home, project, entries): void
runPolicy(invocation, entries): void
// after
askAtTerminal<Answer>(invocation, questions: (ask: Ask) => Promise<Answer>): Promise<Answer>
orderItem(invocation, kind: 'park' | 'skip', item): void
setPolicy(invocation, entries): Promise<void>
runPolicy(invocation, entries): Promise<void>
// new
registeredAt(home, directory): Project | undefined
confirm(invocation, change): Promise<void>                               // throws when the answer is not yes
confirmChanges(invocation, changes: readonly string[]): Promise<void>    // none: no question
wideningOf(before: Project, after: Approvals): readonly string[]
replacedBy(home, project): readonly string[]                             // its name, at another path
changesOf(home, project): readonly string[]                              // replacedBy, then wideningOf
acceptItem(invocation, item): Promise<void>
```

- `test/cli.test.ts`. `invoke` has no terminal and stays the helper of each `init`: with a yes, it would answer the questions of `init`.
  `confirmed` and `confirmedOn(mode)` add a terminal that says `y`. `answered(answer, ...args)` gives one answer, or no terminal on `undefined`.
  `NOT_YES` holds the three refusals: no terminal, `n`, an empty answer.
- `test/approvals.test.ts`: a new `describe('widenedBy')`.
- `test/guard.test.ts`: one line in `ORDERS`.

Texts, byte for byte:

```
question  accept T-001 in toy? [y/N] 
question  approve integrate=always and teardown=always in toy? [y/N] 
question  replace toy at /a/toy? [y/N] 
question  replace toy at /a/toy and approve integrate=always and teardown=always in other? [y/N] 
refusal   nothing changed: accept T-001 in toy needs your yes at a terminal
limit     limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.
```

A question ends with one space. The name after `in` is the one of the record before the order.

Facts:

- `terminal(...answers)` in the test file writes an answer when a question comes: a line written before its question is lost.
- To change something during the answer, use `output.prependOnceListener('data', ...)`: it runs before the listener that writes the `y`.
- Ctrl-C and Ctrl-D make `question()` reject and close the interface. The `close()` of the `finally` is harmless then. No code is needed.
- The registry holds one record for each path and for each name. `registerProject` drops the record of either.
- No test of today registers one name at two paths, so only the tests of the diff move.

### TDD steps

Apply the test diff first. 27 tests fail in all, each listed in its cycle.

**Cycle 1, accept.** RED, 5 tests of `test/cli.test.ts`:

- "Given a terminal, When an item is accepted": no question is asked, `[]`.
- "Given no terminal / a no / an empty answer, When an item is accepted": the promise resolves, the line is written.
- "Given a shell with no terminal, When the entry accepts an item": the entry exits 0.

GUARD:

- "Given a terminal and a directory that is not registered, When an item is accepted": `projectAt` throws first. It holds the order of the refusal and the question.
- The two tests that now accept with `confirmed`: `accept` does not look at the terminal yet.
- The new line of `test/guard.test.ts`: the guard already denies each command but `report`.

GREEN: `isYes`, the generic `askAtTerminal` (`runInit` now looks at `isTTY`), `confirm`, `acceptItem`, and the branch in `craftory`.

**Cycle 2, policy.** RED, 9 tests:

- `widenedBy`, 5 rows: `sut is not a function`.
- "Given no terminal / a no / an empty answer, When a policy widens one approval and narrows another": the promise resolves, the record changes.
- "Given an approval set by another order during the answer": no question is asked, `[]`.

GUARD:

- "Given a terminal and a wider entry then push=ask / nope=always / teardown=always": `approvalsFrom` throws first.
- `policy push=never` with no terminal, in "changed twice" and in "not registered": it narrows, today and after.

GREEN: `widenedBy`, `wideningOf`, `confirmChanges`, `setPolicy`, `runPolicy`. `setPolicy` reads the record again after the yes.

**Cycle 3, an init that widens its path.** RED, 4 tests:

- "Given a registered path and no terminal / a no / an empty answer, … with a wider approval": the promise resolves, the record is widened.
- "Given a registered path and a terminal, … with a wider approval": no question is asked, `[]`.

GUARD:

- "… with a narrower approval": nothing asks today.
- "… with a wider approval and no push": `init` throws the same text today. It holds `refuseUnpublishable` before the question.

GREEN: `registeredAt`, used by `projectAt` too. `runInit` calls `refuseUnpublishable`, then `confirmChanges` on the `wideningOf` its path, then `init`.

**Cycle 4, an init that takes the name of another path.** Without it, two commands widen with no question:

```
init --name toy --path other                             the record of toy is lost
init --name toy --path toy --policy integrate=always     a first init: asks nothing
```

RED, 5 tests:

- "Given a name registered at another path and no terminal / a no / an empty answer": the promise resolves, the record is replaced.
- "Given a name registered at another path and a terminal": no question is asked, `[]`.
- "… and a path registered under another name": the question names the widening alone.

GREEN: `replacedBy`, `changesOf`. `runInit` confirms `changesOf(home, project)`.

**Cycle 5, the limit.** RED, 4 tests that hold `LIMIT`: the first of `init`, "policy is given nothing", "changed twice", and the entry that
initialises a project. The printed line has the text of today.

GREEN: the constant `LIMIT`.

REFACTOR: none is expected beyond the names above.

The tests:

````diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index 545ef10..82acb93 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -5,6 +5,7 @@ import {
   askMissing,
   entriesOf,
   refuseUnpublishable,
+  widenedBy,
 } from '../src/approvals.ts';
 
 describe('approvalsFrom', () => {
@@ -183,6 +184,53 @@ describe('refuseUnpublishable', () => {
   });
 });
 
+describe('widenedBy', () => {
+  it.each([
+    {
+      change: 'integrate from never to always',
+      before: { integrate: 'never' },
+      after: { integrate: 'always' },
+      widened: ['integrate=always', 'teardown=always'],
+    },
+    {
+      change: 'push from its default to always',
+      before: {},
+      after: { push: 'always' },
+      widened: ['push=always'],
+    },
+    {
+      change: 'backlog-write from never to its default',
+      before: { 'backlog-write': 'never' },
+      after: {},
+      widened: ['backlog-write=always'],
+    },
+    {
+      change: 'backlog-write from its default to always',
+      before: {},
+      after: { 'backlog-write': 'always' },
+      widened: [],
+    },
+    {
+      change: 'push from always to never',
+      before: { push: 'always' },
+      after: { push: 'never' },
+      widened: [],
+    },
+  ])(
+    'Given $change, When the approvals are compared, Then the widened ones are $widened',
+    ({ before, after, widened }) => {
+      // Arrange
+      const sut = widenedBy;
+
+      // Act
+      const result = sut(before, after);
+
+      // Assert
+      expect(result).toEqual(widened);
+    },
+  );
+});
+
 const answering = (...answers: readonly string[]) => {
   const questions: string[] = [];
   const ask = async (question: string): Promise<string> => {
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 54884bf..91f1409 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -17,7 +17,7 @@ import { launchCraft } from '../src/craft.ts';
 import { runsPath } from '../src/home.ts';
 import { appendEvent, readJournal } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
-import { readProjects } from '../src/registry.ts';
+import { readProjects, registerProject } from '../src/registry.ts';
 import { createStateDir } from '../src/state-dir.ts';
 import { calls, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
@@ -38,9 +38,23 @@ const DECLARATION = [
   '---',
 ];
 const LIMIT =
-  'limit: a session runs as your user. It can change the hooks of craftory between two looks, or write in its home. Only a sandbox of the system prevents it.';
+  'limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.';
 const REQUIRED = ['--policy', 'push=always', '--policy', 'propose=always'];
 const INIT = ['init', ...REQUIRED];
+// With REQUIRED, no question is left but the one of a wider approval.
+const UNCHANGED = [
+  '--policy',
+  'external-send=never',
+  '--policy',
+  'backlog-write=always',
+];
+const WIDER = ['--policy', 'integrate=always', ...UNCHANGED];
+const AS_BEFORE = ['--policy', 'integrate=never', ...UNCHANGED];
+const NOT_YES = [
+  { given: 'no terminal', answer: undefined },
+  { given: 'a no', answer: 'n' },
+  { given: 'an empty answer', answer: '' },
+];
 const CTRL_C = '\u0003';
 
 describe('craftory', () => {
@@ -82,6 +96,27 @@ describe('craftory', () => {
     return { input, output, questions };
   };
 
+  const confirmedOn =
+    (mode: string) =>
+    (...args: readonly string[]): Promise<void> =>
+      craftory({
+        ...invocation(...args),
+        claude: stubClaude(root, mode, FULL_ID),
+        ...terminal('y'),
+      });
+
+  const confirmed = confirmedOn('finished');
+
+  // No answer is no terminal.
+  const answered = (
+    answer: string | undefined,
+    ...args: readonly string[]
+  ): Promise<void> =>
+    craftory({
+      ...invocation(...args),
+      ...(answer === undefined ? {} : terminal(answer)),
+    });
+
   const launchItem = (item: string, mode = 'ok'): void => {
     const claude = stubClaude(root, mode, FULL_ID);
     mkdirSync(runsPath(home), { recursive: true });
@@ -253,6 +288,130 @@ describe('craftory', () => {
       ).rejects.toThrow('Aborted');
       expect(readdirSync(root)).not.toContain('.craftory');
     });
+
+    it.each(NOT_YES)(
+      'Given a registered path and $given, When it is initialised again with a wider approval, Then it throws and the record is as before',
+      async ({ answer }) => {
+        // Arrange
+        const sut = craftory;
+        await invoke(...INIT);
+        const before = readProjects(home);
+        const order = invocation(...INIT, ...WIDER);
+        const streams = answer === undefined ? {} : terminal(answer);
+
+        // Act / Assert
+        await expect(sut({ ...order, ...streams })).rejects.toThrow(
+          new Error(
+            'nothing changed: approve integrate=always and teardown=always in toy needs your yes at a terminal',
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+      },
+    );
+
+    it('Given a registered path and a terminal, When it is initialised again with a wider approval, Then one question names what widens and the yes registers it', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const { input, output, questions } = terminal('y');
+      const order = invocation(...INIT, ...WIDER);
+
+      // Act
+      await sut({ ...order, input, output });
+
+      // Assert
+      expect(questions).toEqual([
+        'approve integrate=always and teardown=always in toy? [y/N] ',
+      ]);
+      expect(readProjects(home)[0]?.policy).toEqual({
+        ...APPROVALS,
+        integrate: 'always',
+        teardown: 'always',
+      });
+    });
+
+    it('Given a registered path and no terminal, When it is initialised again with a narrower approval, Then the record holds it', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+
+      // Act
+      await sut(...INIT, '--policy', 'backlog-write=never');
+
+      // Assert
+      expect(readProjects(home)[0]?.policy).toEqual({
+        ...APPROVALS,
+        'backlog-write': 'never',
+      });
+    });
+
+    it('Given a registered path and no terminal, When it is initialised again with a wider approval and no push, Then the missing push is what refuses it', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+      const flags = ['--policy', 'propose=always', ...WIDER];
+
+      // Act / Assert
+      await expect(sut('init', ...flags)).rejects.toThrow(
+        'not registered: craftory needs push approved',
+      );
+    });
+
+    it.each(NOT_YES)(
+      'Given a name registered at another path and $given, When a project is initialised with it, Then it throws and the record is as before',
+      async ({ answer }) => {
+        // Arrange
+        const sut = craftory;
+        await invoke(...INIT);
+        const before = readProjects(home);
+        const taking = ['--name', 'toy', '--path', root, ...AS_BEFORE];
+        const order = invocation(...INIT, ...taking);
+        const streams = answer === undefined ? {} : terminal(answer);
+
+        // Act / Assert
+        await expect(sut({ ...order, ...streams })).rejects.toThrow(
+          new Error(
+            `nothing changed: replace toy at ${checkout} needs your yes at a terminal`,
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+      },
+    );
+
+    it('Given a name registered at another path and a terminal, When a project is initialised with it, Then one question names that path and the yes replaces the record', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const { input, output, questions } = terminal('y');
+      const taking = ['--name', 'toy', '--path', root, ...AS_BEFORE];
+      const order = invocation(...INIT, ...taking);
+
+      // Act
+      await sut({ ...order, input, output });
+
+      // Assert
+      expect(questions).toEqual([`replace toy at ${checkout}? [y/N] `]);
+      expect(readProjects(home)).toMatchObject([{ name: 'toy', path: root }]);
+    });
+
+    it('Given a name registered at another path and a path registered under another name, When one init takes the name and widens the path, Then one question names both changes', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      await invoke(...INIT, '--name', 'other', '--path', root);
+      const { input, output, questions } = terminal('y');
+      const taking = ['--name', 'toy', '--path', root, ...WIDER];
+      const order = invocation(...INIT, ...taking);
+
+      // Act
+      await sut({ ...order, input, output });
+
+      // Assert
+      expect(questions).toEqual([
+        `replace toy at ${checkout} and approve integrate=always and teardown=always in other? [y/N] `,
+      ]);
+      expect(readProjects(home)).toMatchObject([{ name: 'toy', path: root }]);
+    });
   });
 
   describe('start', () => {
@@ -308,7 +467,7 @@ describe('craftory', () => {
         '- [ ] **T-001** In no order\n- [ ] **T-002** Accepted\n',
       );
       await sut(...INIT);
-      await sut('accept', 'T-002');
+      await confirmed('accept', 'T-002');
 
       // Act
       await sut('start');
@@ -332,8 +491,8 @@ describe('craftory', () => {
   describe('accept, park and skip', () => {
     it('Given a registered project, When an item is accepted, parked then skipped, Then the journal holds the three orders with the path of the project', async () => {
       // Arrange
-      const sut = invoke;
-      await sut(...INIT);
+      const sut = confirmed;
+      await invoke(...INIT);
       print.mockClear();
 
       // Act
@@ -351,15 +510,47 @@ describe('craftory', () => {
       expect(print).not.toHaveBeenCalled();
     });
 
-    it('Given a directory that is not registered, When an item is accepted, Then it throws and nothing is journaled', async () => {
+    it('Given a terminal, When an item is accepted, Then one question names the item and the project', async () => {
       // Arrange
-      const sut = invoke;
-      await sut(...INIT, '--path', root);
+      const sut = craftory;
+      await invoke(...INIT);
+      const { input, output, questions } = terminal('y');
+
+      // Act
+      await sut({ ...invocation('accept', 'T-001'), input, output });
+
+      // Assert
+      expect(questions).toEqual(['accept T-001 in toy? [y/N] ']);
+    });
+
+    it.each(NOT_YES)(
+      'Given $given, When an item is accepted, Then it throws and nothing is journaled',
+      async ({ answer }) => {
+        // Arrange
+        const sut = answered;
+        await invoke(...INIT);
+
+        // Act / Assert
+        await expect(sut(answer, 'accept', 'T-001')).rejects.toThrow(
+          new Error(
+            'nothing changed: accept T-001 in toy needs your yes at a terminal',
+          ),
+        );
+        expect(readdirSync(home)).not.toContain('journal');
+      },
+    );
+
+    it('Given a terminal and a directory that is not registered, When an item is accepted, Then it throws, asks nothing and nothing is journaled', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT, '--path', root);
+      const { input, output, questions } = terminal('y');
 
       // Act / Assert
-      await expect(sut('accept', 'T-001')).rejects.toThrow(
-        `no project is registered at ${checkout}`,
-      );
+      await expect(
+        sut({ ...invocation('accept', 'T-001'), input, output }),
+      ).rejects.toThrow(`no project is registered at ${checkout}`);
+      expect(questions).toEqual([]);
       expect(readdirSync(home)).not.toContain('journal');
     });
   });
@@ -1064,7 +1255,7 @@ describe('craftory', () => {
       print.mockClear();
 
       // Act
-      await sut('policy', 'integrate=always', 'external-send=always');
+      await confirmed('policy', 'integrate=always', 'external-send=always');
 
       // Assert
       const first = { ...APPROVALS, push: 'never' };
@@ -1097,19 +1288,71 @@ describe('craftory', () => {
       ]);
     });
 
+    it.each(NOT_YES)(
+      'Given $given, When a policy widens one approval and narrows another, Then it throws and nothing changes',
+      async ({ answer }) => {
+        // Arrange
+        const sut = answered;
+        await invoke(...INIT);
+        const before = readProjects(home);
+        print.mockClear();
+
+        // Act / Assert
+        await expect(
+          sut(answer, 'policy', 'integrate=always', 'push=never'),
+        ).rejects.toThrow(
+          new Error(
+            'nothing changed: approve integrate=always and teardown=always in toy needs your yes at a terminal',
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+        expect(readdirSync(home)).not.toContain('journal');
+        expect(print).not.toHaveBeenCalled();
+      },
+    );
+
+    it('Given an approval set by another order during the answer, When the owner says yes to a wider policy, Then one question was asked and both changes are kept', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const { input, output, questions } = terminal('y');
+      const [record] = readProjects(home);
+      if (record === undefined) throw new Error('no record');
+      const policy = { ...APPROVALS, 'backlog-write': 'never' };
+      output.prependOnceListener('data', () =>
+        registerProject(home, { ...record, policy }),
+      );
+
+      // Act
+      await sut({ ...invocation('policy', 'integrate=always'), input, output });
+
+      // Assert
+      expect(questions).toEqual([
+        'approve integrate=always and teardown=always in toy? [y/N] ',
+      ]);
+      expect(recordOf('toy')?.policy).toEqual({
+        ...policy,
+        integrate: 'always',
+        teardown: 'always',
+      });
+    });
+
     it.each(['push=ask', 'nope=always', 'teardown=always'])(
-      'Given a good entry then %s, When the policy is changed, Then it throws and nothing changes',
+      'Given a terminal and a wider entry then %s, When the policy is changed, Then it throws, asks nothing and nothing changes',
       async (entry) => {
         // Arrange
-        const sut = invoke;
-        await sut(...INIT);
+        const sut = craftory;
+        await invoke(...INIT);
         const before = readProjects(home);
         print.mockClear();
+        const { input, output, questions } = terminal('y');
+        const order = invocation('policy', 'integrate=always', entry);
 
         // Act / Assert
-        await expect(sut('policy', 'push=never', entry)).rejects.toThrow(
+        await expect(sut({ ...order, input, output })).rejects.toThrow(
           `not an approval: ${entry};`,
         );
+        expect(questions).toEqual([]);
         expect(readProjects(home)).toEqual(before);
         expect(readdirSync(home)).not.toContain('journal');
         expect(print).not.toHaveBeenCalled();
@@ -1236,4 +1479,20 @@ describe('craftory', () => {
       }),
     );
   });
+
+  it('Given a shell with no terminal, When the entry accepts an item, Then the command exits 1 and says why', () => {
+    // Arrange
+    const sut = runEntry;
+    sut(...INIT);
+
+    // Act / Assert
+    expect(() => sut('accept', 'T-001')).toThrow(
+      expect.objectContaining({
+        status: 1,
+        stderr: expect.stringContaining(
+          'nothing changed: accept T-001 in toy needs your yes at a terminal',
+        ),
+      }),
+    );
+  });
 });
diff --git a/test/guard.test.ts b/test/guard.test.ts
index d2900f0..26c2bb9 100644
--- a/test/guard.test.ts
+++ b/test/guard.test.ts
@@ -381,6 +381,7 @@ const ORDERS = [
   'craftory start',
   'craftory accept T-001',
   'npx craftory policy',
+  'craftory policy integrate=always',
   'node craftory.ts start',
   'npm exec -- craftory start',
   'tsx craftory.ts start',
````

The code, all cycles together:

````diff
diff --git a/src/approvals.ts b/src/approvals.ts
index 4238206..63d5e7e 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -5,7 +5,7 @@ const REFUSED = 'never';
 const ENTRY =
   /^(push|propose|integrate|external-send|backlog-write)=(always|never)$/;
 const REQUIRED = ['push', 'propose'];
-const LIST_SEPARATOR = ' and ';
+export const LIST_SEPARATOR = ' and ';
 const YES = /^y(es)?$/i;
 
 // What holds for an action the owner said nothing about, in the order the flags are passed.
@@ -48,6 +48,19 @@ export const approvalsOf = (policy: Approvals): Approvals => {
 export const entriesOf = (policy: Approvals): readonly string[] =>
   Object.entries(approvalsOf(policy)).map((approval) => approval.join('='));
 
+// Compared once complete, so that a default and `teardown` are seen.
+export const widenedBy = (
+  before: Approvals,
+  after: Approvals,
+): readonly string[] => {
+  const held = entriesOf(before);
+  return entriesOf(after).filter(
+    (entry) => entry.endsWith(`=${APPROVED}`) && !held.includes(entry),
+  );
+};
+
+export const isYes = (answer: string): boolean => YES.test(answer);
+
 export const refuseUnpublishable = (policy: Approvals): void => {
   const missing = REQUIRED.filter((action) => policy[action] !== APPROVED);
   if (missing.length > 0)
@@ -65,7 +78,7 @@ export const askMissing = async (
     if (action in given) continue;
     const answer = await ask(question);
     if (answer === '') continue;
-    policy = { ...policy, [action]: YES.test(answer) ? APPROVED : REFUSED };
+    policy = { ...policy, [action]: isYes(answer) ? APPROVED : REFUSED };
   }
   return policy;
 };
diff --git a/src/cli.ts b/src/cli.ts
index 0a3ae0b..31cf2cb 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -4,10 +4,15 @@ import type { Readable, Writable } from 'node:stream';
 import { parseArgs } from 'node:util';
 import {
   type Approvals,
+  type Ask,
   approvalsFrom,
   approvalsOf,
   askMissing,
   entriesOf,
+  isYes,
+  LIST_SEPARATOR,
+  refuseUnpublishable,
+  widenedBy,
 } from './approvals.ts';
 import { findFaults } from './backlog.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
@@ -59,7 +64,7 @@ const PROJECT_OPTIONS = {
 } as const;
 const RETRY_OPTIONS = { fresh: { type: 'boolean' } } as const;
 const LIMIT =
-  'limit: a session runs as your user. It can change the hooks of craftory between two looks, or write in its home. Only a sandbox of the system prevents it.';
+  'limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.';
 const NEXT_START = 'applies from the next craftory start';
 // The item and the config name are parts of the launched prompt: a space in one would add a flag.
 const PROMPT_WORD = /^\w[\w-]*$/;
@@ -79,8 +84,11 @@ const projectFrom = (args: readonly string[], directory: string): Project => {
   };
 };
 
+const registeredAt = (home: string, directory: string): Project | undefined =>
+  readProjects(home).findLast(({ path }) => path === directory);
+
 const projectAt = (home: string, directory: string): Project => {
-  const project = readProjects(home).findLast(({ path }) => path === directory);
+  const project = registeredAt(home, directory);
   if (project === undefined)
     throw new Error(`no project is registered at ${directory}`);
   return project;
@@ -95,27 +103,73 @@ const itemFrom = (args: readonly string[]): string => {
   return item;
 };
 
-const askAtTerminal = async (
+const askAtTerminal = async <Answer>(
   { input, output }: Invocation,
-  given: Approvals,
-): Promise<Approvals> => {
-  if (!input.isTTY) return given;
+  questions: (ask: Ask) => Promise<Answer>,
+): Promise<Answer> => {
   const terminal = createInterface({ input, output });
   try {
-    return await askMissing((question) => terminal.question(question), given);
+    return await questions((question) => terminal.question(question));
   } finally {
     terminal.close();
   }
 };
 
+const confirm = async (
+  invocation: Invocation,
+  change: string,
+): Promise<void> => {
+  const answer = invocation.input.isTTY
+    ? await askAtTerminal(invocation, (ask) => ask(`${change}? [y/N] `))
+    : '';
+  if (!isYes(answer))
+    throw new Error(`nothing changed: ${change} needs your yes at a terminal`);
+};
+
+const confirmChanges = async (
+  invocation: Invocation,
+  changes: readonly string[],
+): Promise<void> => {
+  if (changes.length === 0) return;
+  await confirm(invocation, changes.join(LIST_SEPARATOR));
+};
+
+const wideningOf = (
+  { name, policy }: Project,
+  after: Approvals,
+): readonly string[] => {
+  const widened = widenedBy(policy, after);
+  if (widened.length === 0) return [];
+  return [`approve ${widened.join(LIST_SEPARATOR)} in ${name}`];
+};
+
+// A record lost to its name would make the next init of its path a first one, which asks nothing.
+const replacedBy = (home: string, project: Project): readonly string[] =>
+  readProjects(home)
+    .filter(({ name, path }) => name === project.name && path !== project.path)
+    .map(({ name, path }) => `replace ${name} at ${printable(path)}`);
+
+const changesOf = (home: string, project: Project): readonly string[] => {
+  const replaced = replacedBy(home, project);
+  const before = registeredAt(home, project.path);
+  if (before === undefined) return replaced;
+  return [...replaced, ...wideningOf(before, project.policy)];
+};
+
 const runInit = async (
   invocation: Invocation,
   args: readonly string[],
 ): Promise<void> => {
   const asked = projectFrom(args, invocation.directory);
-  const policy = await askAtTerminal(invocation, asked.policy);
-  const project = { ...asked, policy: approvalsOf(policy) };
-  init(homeOf(invocation), project);
+  const given = invocation.input.isTTY
+    ? await askAtTerminal(invocation, (ask) => askMissing(ask, asked.policy))
+    : asked.policy;
+  const policy = approvalsOf(given);
+  const project = { ...asked, policy };
+  const home = homeOf(invocation);
+  refuseUnpublishable(policy);
+  await confirmChanges(invocation, changesOf(home, project));
+  init(home, project);
   console.log(LIMIT);
   for (const line of linesToCommit(project)) console.log(line);
 };
@@ -162,9 +216,19 @@ const runRetry = (
   return runStart(invocation, []);
 };
 
+const acceptItem = async (
+  invocation: Invocation,
+  item: string,
+): Promise<void> => {
+  const home = homeOf(invocation);
+  const { name, path } = projectAt(home, invocation.directory);
+  await confirm(invocation, `accept ${item} in ${name}`);
+  appendEvent(journalPath(home), { kind: 'accept', path, item, origin: 'cli' });
+};
+
 const orderItem = (
   invocation: Invocation,
-  kind: 'accept' | 'park' | 'skip',
+  kind: 'park' | 'skip',
   item: string,
 ): void => {
   const home = homeOf(invocation);
@@ -185,13 +249,18 @@ const orderPause = async (
   if (now) await cutRun(invocation.claude, home, project);
 };
 
-const setPolicy = (
-  home: string,
-  project: Project,
+const setPolicy = async (
+  invocation: Invocation,
   entries: readonly string[],
-): void => {
-  const given = { ...project.policy, ...approvalsFrom(entries) };
-  const approvals = approvalsOf(given);
+): Promise<void> => {
+  const home = homeOf(invocation);
+  const before = projectAt(home, invocation.directory);
+  const given = approvalsFrom(entries);
+  const asked = { ...before.policy, ...given };
+  await confirmChanges(invocation, wideningOf(before, asked));
+  // The record may have changed during the answer.
+  const project = projectAt(home, invocation.directory);
+  const approvals = approvalsOf({ ...project.policy, ...given });
   const { path } = project;
   registerProject(home, { ...project, policy: approvals });
   appendEvent(journalPath(home), {
@@ -202,15 +271,13 @@ const setPolicy = (
   });
 };
 
-const runPolicy = (
+const runPolicy = async (
   invocation: Invocation,
   entries: readonly string[],
-): void => {
-  const { directory } = invocation;
-  const home = homeOf(invocation);
-  if (entries.length > 0) setPolicy(home, projectAt(home, directory), entries);
-  for (const entry of entriesOf(projectAt(home, directory).policy))
-    console.log(entry);
+): Promise<void> => {
+  if (entries.length > 0) await setPolicy(invocation, entries);
+  const project = projectAt(homeOf(invocation), invocation.directory);
+  for (const entry of entriesOf(project.policy)) console.log(entry);
   console.log(LIMIT);
   if (entries.length > 0) console.log(NEXT_START);
 };
@@ -222,7 +289,8 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
   if (command === 'init') return runInit(invocation, args);
   if (command === 'policy') return runPolicy(invocation, positionalsOf(args));
   if (command === 'start') return runStart(invocation, args);
-  if (command === 'accept' || command === 'park' || command === 'skip')
+  if (command === 'accept') return acceptItem(invocation, itemFrom(args));
+  if (command === 'park' || command === 'skip')
     return orderItem(invocation, command, itemFrom(args));
   if (command === 'retry') return runRetry(invocation, args);
   if (command === 'pause') return orderPause(invocation, args);
````

### Gate

```
npx tsc --noEmit && npx biome check && npx vitest run test/cli.test.ts test/approvals.test.ts test/guard.test.ts
```

941 tests pass.

### Commit

```
feat: ask the owner for a yes at a terminal before accept, a wider policy or a wider init
```

## Part 2 — A yes before a retry that discards its run

### Context

- `src/retry.ts`. `orderRetry` picks the fresh form when the flag is typed, the run is over, or a discard of it exists. So the question is in
  `orderFresh`, after each refusal of today and right before `appendEvent`. Signatures:

```ts
// today
type Host = { claude; home }                                  // not exported
orderFresh(host, run, message): void
orderRetry(host, project, order): void
// after
export type Host = { claude; home; confirm: (change: string) => Promise<void> }
orderFresh(host, run, message): Promise<void>
orderRetry(host, project, order): Promise<void>
confirmDiscard(host, run): Promise<void>                      // new
```

  `orderContinued` stays synchronous and asks nothing. `linesOf(home, path)`, exported by src/hand-off.ts, gives the journal lines of one project.
- `src/cli.ts`. New `hostOf(invocation): Host`, on the `confirm(invocation, change)` of Part 1. `runRetry` becomes async and awaits
  `orderRetry` before `runStart`: without the await, the start would run during the question.
- `test/cli.test.ts`, `describe('retry')`. `retried` becomes `confirmedOn('blocked')`, and the `dirty` and `forgotten` runs use `confirmedOn` too.
  `confirmedOn`, `answered`, `terminal` and `NOT_YES` come from Part 1. `init` stays with `invoke`.
- `test/changed-hook-copy.test.ts`. The helper `order` returns the promise, and its `confirm` says yes. Six calls and the one of `obey` await it.
  The two tests that use it as `sut` expect a rejection.
- `test/guard.test.ts`: one line in `ORDERS`.

Texts, byte for byte:

```
question  discard toy-T-001-1 and build T-001 again? [y/N] 
refusal   nothing changed: discard toy-T-001-1 and build T-001 again needs your yes at a terminal
refusal   nothing changed: the project went on before your yes, give the order again
```

test/retry.test.ts and test/discard.test.ts do not call `orderRetry`: they do not move.

### TDD steps

Apply the test diff first. 15 tests fail in all.

**Cycle 1, the question.** RED, 14 tests:

- `test/cli.test.ts`, "Given no terminal / a no / an empty answer, When a fresh retry of a blocked item / a plain retry of a run that is over is ordered",
  6 tests: the promise resolves, the run is discarded.
- `test/cli.test.ts`, "Given a terminal, When a fresh retry / a plain retry … is ordered", 2 tests: no question is asked, `[]`.
- `test/changed-hook-copy.test.ts`, "… it is refused before its line" (3) and "… a retry is still refused and the state names skip alone" (3):
  `orderRetry` throws at once, it does not reject.

GUARD:

- "Given no terminal, When a blocked item is retried": a retry that resumes asks nothing, today and after.
- "Given a terminal and a done item / a message on a blocked item": today's refusals. They hold the question after them.
- "Given a line of another project journaled during the answer": today the discard is written with no question. It holds the count to one project.
- The new line of `test/guard.test.ts`, and each test that now says yes: nothing looks at the answer yet.

GREEN: `Host`, `confirmDiscard` with its question only, async `orderFresh` and `orderRetry`, `hostOf`, `runRetry`.

**Cycle 2, a line during the answer.** RED, 1 test:

- "Given a line of the project journaled during the answer": it ends with `ended`, and one discard is written.

GREEN: `confirmDiscard` counts the lines of the project before and after the question.

REFACTOR: none is expected.

The tests:

````diff
diff --git a/test/changed-hook-copy.test.ts b/test/changed-hook-copy.test.ts
index 9d52619..7d105a8 100644
--- a/test/changed-hook-copy.test.ts
+++ b/test/changed-hook-copy.test.ts
@@ -70,9 +70,13 @@ describe('a hook copy that changed', () => {
   const resumes = () =>
     calls(scene.root).filter(({ args }) => args[1] === '--resume');
 
-  const order = (mode: 'continue' | 'fresh', item = 'T-001'): void =>
+  const order = (mode: 'continue' | 'fresh', item = 'T-001'): Promise<void> =>
     orderRetry(
-      { claude: scene.run.claude, home: scene.home },
+      {
+        claude: scene.run.claude,
+        home: scene.home,
+        confirm: async () => undefined,
+      },
       scene.run.project,
       { item, message: undefined, mode },
     );
@@ -106,7 +110,7 @@ describe('a hook copy that changed', () => {
     if (cause === 'discard') {
       await toEnd(start(scene.run));
       scene.answerAs('lost');
-      order('fresh');
+      await order('fresh');
     }
     const end = toEnd(start(scene.run));
     for (let poll = 0; poll < MAX_POLLS && openings().length < 2; poll += 1)
@@ -347,7 +351,7 @@ describe('a hook copy that changed', () => {
     const sut = start;
     scene = openScene('blocked');
     await toEnd(sut(scene.run));
-    order('continue');
+    await order('continue');
     changeCopy();
 
     // Act
@@ -368,7 +372,7 @@ describe('a hook copy that changed', () => {
 
   // What the owner types, then the start that follows.
   const obey = async (given: Order): Promise<string> => {
-    if (given === 'continue' || given === 'fresh') order(given);
+    if (given === 'continue' || given === 'fresh') await order(given);
     else
       scene.append({
         kind: given,
@@ -510,7 +514,7 @@ describe('a hook copy that changed', () => {
       const journaled = scene.journal();
 
       // Act / Assert
-      expect(() => sut(mode)).toThrow(new Error(message));
+      await expect(sut(mode)).rejects.toThrow(new Error(message));
       expect(scene.journal()).toEqual(journaled);
     },
   );
@@ -530,8 +534,8 @@ describe('a hook copy that changed', () => {
       const journaled = scene.journal();
 
       // Act / Assert
-      expect(() => sut('continue')).toThrow(new Error(DONE));
-      expect(() => sut('fresh')).toThrow(new Error(DONE));
+      await expect(sut('continue')).rejects.toThrow(new Error(DONE));
+      await expect(sut('fresh')).rejects.toThrow(new Error(DONE));
       expect(scene.journal()).toEqual(journaled);
       expect(scene.printed()).toContain(
         'toy is halted: T-001: the hook copy of toy-cleanup-T-001-3 changed\n  ends with: craftory skip T-001',
@@ -571,7 +575,7 @@ describe('a hook copy that changed', () => {
       // Arrange
       const sut = start;
       await haltBeforeAnyEvent();
-      order('fresh');
+      await order('fresh');
       for (const kind of orders)
         scene.append(itemOrder(kind, scene.path, 'T-001'));
       const tellings = watchTellings();
@@ -595,7 +599,7 @@ describe('a hook copy that changed', () => {
     // Arrange
     const sut = start;
     await haltBeforeAnyEvent();
-    order('fresh');
+    await order('fresh');
     const tellings = watchTellings();
 
     // Act
@@ -628,8 +632,8 @@ describe('a hook copy that changed', () => {
     // Arrange
     const sut = start;
     await blockBoth();
-    order('fresh');
-    order('continue', 'T-002');
+    await order('fresh');
+    await order('continue', 'T-002');
     const tellings = watchTellings('toy-T-001-2');
 
     // Act
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 91f1409..7d989cd 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -630,7 +630,7 @@ describe('craftory', () => {
     const FIRST_ID = `aaaaaaa1${FULL_ID.slice(8)}`;
     const SECOND_ID = `aaaaaaa2${FULL_ID.slice(8)}`;
     const PULL_REQUEST = MERGED.url;
-    const retried = invokeOn('blocked');
+    const retried = confirmedOn('blocked');
     const journalFile = () => join(home, 'journal');
     const journal = () => readJournal(journalFile());
     const launches = () =>
@@ -914,9 +914,114 @@ describe('craftory', () => {
       },
     );
 
+    const DISCARD = 'discard toy-T-001-1 and build T-001 again';
+    const DISCARDS = [
+      {
+        order: 'a fresh retry of a blocked item',
+        setUp: blockFirstItem,
+        args: ['retry', '--fresh', 'T-001'],
+      },
+      {
+        order: 'a plain retry of a run that is over',
+        setUp: () => endWith(`FINISHED ${PULL_REQUEST}`),
+        args: ['retry', 'T-001'],
+      },
+    ];
+
+    it.each(
+      DISCARDS.flatMap((discard) =>
+        NOT_YES.map((refusal) => ({ ...discard, ...refusal })),
+      ),
+    )(
+      'Given $given, When $order is ordered, Then it throws, journals nothing and calls no claude',
+      async ({ setUp, args, answer }) => {
+        // Arrange
+        const sut = answered;
+        await setUp();
+        const journaled = journal();
+        const called = calls(root);
+
+        // Act / Assert
+        await expect(sut(answer, ...args)).rejects.toThrow(
+          new Error(`nothing changed: ${DISCARD} needs your yes at a terminal`),
+        );
+        expect(journal()).toEqual(journaled);
+        expect(calls(root)).toEqual(called);
+      },
+    );
+
+    it.each(DISCARDS)(
+      'Given a terminal, When $order is ordered, Then one question names the run that goes',
+      async ({ setUp, args }) => {
+        // Arrange
+        const sut = craftory;
+        await setUp();
+        const { input, output, questions } = terminal('y');
+
+        // Act
+        await sut({ ...invocation(...args), input, output });
+
+        // Assert
+        expect(questions).toEqual([`${DISCARD}? [y/N] `]);
+      },
+    );
+
+    it('Given no terminal, When a blocked item is retried, Then its session is resumed', async () => {
+      // Arrange
+      const sut = invokeOn('blocked');
+      await blockFirstItem();
+
+      // Act
+      await sut('retry', 'T-001');
+
+      // Assert
+      expect(resumes()).toHaveLength(1);
+    });
+
+    it.each([
+      {
+        where: 'the project',
+        path: () => checkout,
+        end: 'nothing changed: the project went on before your yes, give the order again',
+        discards: 0,
+      },
+      {
+        where: 'another project',
+        path: () => root,
+        end: 'ended',
+        discards: 1,
+      },
+    ])(
+      'Given a line of $where journaled during the answer, When the owner says yes to a fresh retry, Then it ends with "$end" and $discards discard',
+      async ({ path, end, discards }) => {
+        // Arrange
+        const sut = craftory;
+        await blockFirstItem();
+        const { input, output } = terminal('y');
+        output.prependOnceListener('data', () =>
+          appendEvent(journalFile(), {
+            kind: 'start',
+            path: path(),
+            origin: 'cli',
+          }),
+        );
+        const order = invocation('retry', '--fresh', 'T-001');
+
+        // Act
+        const ended = await sut({ ...order, input, output }).then(
+          () => 'ended',
+          (error: Error) => error.message,
+        );
+
+        // Assert
+        expect(ended).toBe(end);
+        expect(kindsOf('discard')).toHaveLength(discards);
+      },
+    );
+
     it('Given a blocked item whose session is no longer listed, When it is retried, Then only a fresh retry is accepted', async () => {
       // Arrange
-      const sut = invokeOn('forgotten');
+      const sut = confirmedOn('forgotten');
       await blockFirstItem();
 
       // Act
@@ -967,7 +1072,7 @@ describe('craftory', () => {
       // Arrange
       const sut = retried;
       await blockFirstItem();
-      await invokeOn('dirty')('retry', '--fresh', 'T-001');
+      await confirmedOn('dirty')('retry', '--fresh', 'T-001');
 
       // Act
       await sut('retry', 'T-001');
@@ -999,7 +1104,7 @@ describe('craftory', () => {
       // Arrange
       const sut = retried;
       await blockFirstItem();
-      await invokeOn('dirty')('retry', '--fresh', 'T-001');
+      await confirmedOn('dirty')('retry', '--fresh', 'T-001');
       loseTranscript();
 
       // Act
@@ -1199,18 +1304,21 @@ describe('craftory', () => {
         message: 'a new run of T-001 takes no message',
       },
     ])(
-      'Given $refused, When T-001 is retried afresh, Then it throws, journals nothing and calls no claude',
+      'Given a terminal and $refused, When T-001 is retried afresh, Then it throws, asks nothing, journals nothing and calls no claude',
       async ({ setUp, words, message }) => {
         // Arrange
-        const sut = retried;
+        const sut = craftory;
         await setUp();
         const journaled = journal();
         const called = calls(root);
+        const { input, output, questions } = terminal('y');
+        const order = invocation('retry', '--fresh', 'T-001', ...words);
 
         // Act / Assert
-        await expect(
-          sut('retry', '--fresh', 'T-001', ...words),
-        ).rejects.toThrow(new Error(message));
+        await expect(sut({ ...order, input, output })).rejects.toThrow(
+          new Error(message),
+        );
+        expect(questions).toEqual([]);
         expect(journaled).not.toHaveLength(0);
         expect(journal()).toEqual(journaled);
         expect(calls(root)).toEqual(called);
diff --git a/test/guard.test.ts b/test/guard.test.ts
index 26c2bb9..0a283f4 100644
--- a/test/guard.test.ts
+++ b/test/guard.test.ts
@@ -382,6 +382,7 @@ const ORDERS = [
   'craftory accept T-001',
   'npx craftory policy',
   'craftory policy integrate=always',
+  'craftory retry --fresh T-001',
   'node craftory.ts start',
   'npm exec -- craftory start',
   'tsx craftory.ts start',
````

The code, both cycles together:

````diff
diff --git a/src/cli.ts b/src/cli.ts
index 31cf2cb..59a6123 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -22,7 +22,7 @@ import { appendEvent } from './journal.ts';
 import { cutRun } from './pause.ts';
 import { printable } from './printable.ts';
 import { type Project, readProjects, registerProject } from './registry.ts';
-import { orderRetry } from './retry.ts';
+import { type Host, orderRetry } from './retry.ts';
 import { start } from './start.ts';
 
 export type Invocation = {
@@ -195,7 +195,13 @@ const runStart = (
   return start({ claude, gh, home, project: projectAt(home, directory), item });
 };
 
-const runRetry = (
+const hostOf = (invocation: Invocation): Host => ({
+  claude: invocation.claude,
+  home: homeOf(invocation),
+  confirm: (change) => confirm(invocation, change),
+});
+
+const runRetry = async (
   invocation: Invocation,
   args: readonly string[],
 ): Promise<void> => {
@@ -206,9 +212,9 @@ const runRetry = (
   });
   const [item, message, ...others] = positionals;
   if (!item || others.length > 0) throw new Error(USAGE);
-  const home = homeOf(invocation);
-  const project = projectAt(home, invocation.directory);
-  orderRetry({ claude: invocation.claude, home }, project, {
+  const host = hostOf(invocation);
+  const project = projectAt(host.home, invocation.directory);
+  await orderRetry(host, project, {
     item,
     message,
     mode: values.fresh ? 'fresh' : 'continue',
diff --git a/src/retry.ts b/src/retry.ts
index da8ab82..bcb8316 100644
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,6 +1,12 @@
 import { discardOf, pendingDiscard } from './cleanup.ts';
 import { runIdIfAny } from './craft.ts';
-import { isOver, lastRunOf, type Run, unsettledHandOff } from './hand-off.ts';
+import {
+  isOver,
+  lastRunOf,
+  linesOf,
+  type Run,
+  unsettledHandOff,
+} from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { isHookCopyChanged } from './hook-copy.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
@@ -14,7 +20,12 @@ export type RetryOrder = {
   readonly mode: 'continue' | 'fresh';
 };
 
-type Host = { readonly claude: string; readonly home: string };
+export type Host = {
+  readonly claude: string;
+  readonly home: string;
+  // Throws when the owner does not say yes to the change.
+  readonly confirm: (change: string) => Promise<void>;
+};
 
 const RETRY_MESSAGE =
   'The owner has removed what blocked this run. Continue the same run to its end.';
@@ -51,17 +62,32 @@ const refuseSecondDiscard = (home: string, { path, item }: Run): void => {
     );
 };
 
-const orderFresh = (
-  { home }: Host,
+const confirmDiscard = async (
+  { home, confirm }: Host,
+  { name, path, item }: Run,
+): Promise<void> => {
+  const seen = linesOf(home, path).length;
+  await confirm(`discard ${name} and build ${item} again`);
+  // An answer can take hours: a start may have gone on, or ended this run.
+  if (linesOf(home, path).length > seen)
+    throw new Error(
+      'nothing changed: the project went on before your yes, give the order again',
+    );
+};
+
+const orderFresh = async (
+  host: Host,
   run: Run,
   message: string | undefined,
-): void => {
+): Promise<void> => {
+  const { home } = host;
   const { path, item, stateDir } = run;
   if (message !== undefined)
     throw new Error(`a new run of ${item} takes no message`);
   refuseSecondDiscard(home, run);
   // The transcript may be gone since the first discard.
   const runId = discardOf(home, run)?.runId ?? runIdIfAny(home, run);
+  await confirmDiscard(host, run);
   appendEvent(journalPath(home), {
     kind: 'discard',
     path,
@@ -101,11 +127,11 @@ const orderContinued = (
   });
 };
 
-export const orderRetry = (
+export const orderRetry = async (
   host: Host,
   { path }: Project,
   { item, message, mode }: RetryOrder,
-): void => {
+): Promise<void> => {
   const { home } = host;
   refuseBusy(home, path);
   const run = runToRetry(home, path, item);
@@ -114,7 +140,7 @@ export const orderRetry = (
     isOver(run.stateDir) ||
     discardOf(home, run) !== undefined;
   const order = isFresh ? orderFresh : orderContinued;
-  order(host, run, message);
+  await order(host, run, message);
 };
 
 export const isRetryPending = ({ retry, since }: Run): boolean =>
````

### Gate

```
npx tsc --noEmit && npx biome check && npx vitest run test/cli.test.ts test/changed-hook-copy.test.ts test/guard.test.ts
```

Then the phase gate, in the background: `npm test`, 1682 tests.

### Commit

```
feat: ask the owner for a yes at a terminal before a retry discards a run
```
