# Plan — no-pid-not-ended-is-unknown

> Source: design doc `docs/design/no-pid-not-ended-is-unknown.md` · Rulings `R-418 to R-423`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.

Three parts, one after the other, in one working tree and one PR.

```
 Part 1  silenceOf takes the listed entry        same behaviour: no pid is still dead
 Part 2  livenessOf reads the state              no pid and no end is unknown: no resume
 Part 3  the line of such a session, the proof   "… shows it with no process", 57 looks through start; the PRD

 entry { sessionId, state: 'blocked' }, no pid
   today         dead       "is dead, with no status"     resumed at look 19
   after Part 2  unknown    "… does not show it"          left alone
   after Part 3  unknown    "… shows it with no process"  left alone
```

Why three: the change touches 14 files, and a part holds 6 at most. The order is forced. The fixtures of today list dead sessions with no
state, or with `working`: each of them must say `failed` or `stopped` before `livenessOf` changes, or in the same commit. So the four test files
that list one by hand are spread over Parts 1 and 2, and the stub changes in Part 2. The text comes last, as no session can reach it before Part 2.

Two things follow. Between the last two commits the line says "does not show it" for a session that is listed. And the proof through `start` is in Part 3, so
there its "not resumed" holds already. It was run against the `livenessOf` of today too: 2 resumes.

The three parts were built in this order in a throwaway copy, from the diffs below. Each red was seen there, for the reason that its table gives.
The three gates passed. 15 mutants of the new lines, and of the lines they feed, were set by hand on the code after Part 3: all were killed. Stryker was not run.

The whole suite ran once on the code of the three parts: type check and lint pass, 68 files, 3,148 of 3,148 tests, 219 s.
The diffs were then taken out of this page with the command below and applied to the branch: they give that same code.

Read down to the end of this head, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- Each diff has a name, in the comment above it. Take it out with the command below, and do not retype it.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does. Between a RED and its GREEN, the type check may fail.
- **The trap.** No fixture lists a session with no pid and no state, but the one row of `livenessOf` that tests it, and the decoys, which are other sessions. After Part 2 such a fixture reads `unknown`, and a test that says "not resumed" passes for the wrong reason.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no type escape, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Tests run on the stubs, in a temp home. Never start a live session, never run a craftory command, and never touch the real home.
- Never touch src/processes.ts.
- Run the gate of the part, not `npm test` nor the mutation tests: the session runs them after the last part. The gate has no `--coverage`. Give it a timeout of 10 minutes.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, docs/RULINGS.md, docs/lessons or the design. docs/PRD.md changes in Part 3 only, by its diff.

```sh
# the diff named 1-red, into a file outside the working tree, then applied from the root
name=1-red; out="$(mktemp -d)/$name.diff"
awk -v m="<!-- diff $name -->" '$0==m{f=1;next} f&&/^```$/{exit} f&&!/^```diff$/' docs/plan/no-pid-not-ended-is-unknown.md > "$out"
git apply "$out"
```

Public surface: no new exported symbol. The package is private, with no barrel, API report or README. `ListedSession` gets an optional
field, `state`, and `silenceOf` another first parameter: both stay **internal**. What the owner reads is public: the new line, in `start`
and in `craftory status`, and SES-4 and H13 in docs/PRD.md, all in Part 3. `Liveness` keeps its three values: no switch changes.

Where each clause is proven:

| Requirement | Test |
|---|---|
| R1, no pid and no end is `unknown` | Part 2, test/session-host.test.ts: `blocked`, `working`, no state, a word nobody knows; test/session-state.test.ts: "has no process and has not ended" |
| R1, `status` says so | Part 3, test/status-view.test.ts: "a session with no process that has not ended", its two exact lines |
| R2, no resume, however long it looks | Part 3, test/start.test.ts: "When start looks for three grace periods", 57 looks. The code of today resumes at looks 19 and 38. Part 2 holds the cause, `livenessOf`. Also `no pid: working` inside the grace period: the count starts again |
| R3, `failed`, `stopped` or `done` is `dead`, and resumed | Part 2, test/session-host.test.ts, three rows; Part 3, test/start.test.ts: "When the grace period is over, Then it is resumed once", none at look 18, one at look 19 |
| R4, a pid is `alive` | Part 2, test/session-host.test.ts: the two rows of today, and one with a pid and the state `done` |
| R5, two cases, two lines | Part 3, test/silence.test.ts, test/start.test.ts and test/status-view.test.ts |

**For the session, after the last part: the lessons.** No line cited by `evidence:` moves. Each cited line of a file that the plan changes was
compared, before and after:

| Lesson | Cites, all with no change |
|---|---|
| 001 | src/start.ts:239, 599, 710 |
| 006 | test/claude-stub.ts:61. It names src/session-host.ts as a subject, with no line |
| 008 | src/start.ts:749 |
| 009 | src/status-view.ts:133, test/status-view.test.ts:404, 446, 766, 948 |
| 010 | src/start.ts:532 |
| 012 | test/events-cut.test.ts:587, 611 |

No symbol that they name is renamed or removed.

## Part 1 — The silence of a session is read from its listed entry

### Context

**What it gives.** `silenceOf` takes the entry of the listing in place of the liveness, and reads the liveness from it, as `sessionStateOf` of
src/session-state.ts does. Nothing that the owner sees changes. Part 3 needs the entry for its text.

**Files to edit**, these six and no other:

- `src/silence.ts`: `silenceOf`, its first parameter. The import of `Liveness` becomes the one of `livenessOf`.
- `src/start.ts`: the call in `tellLook`. `livenessOf` is still used there by `canAsk` and `handedOff`: its import stays.
- `src/status-view.ts`: `silenceLines` takes `listed`, and its call in `sessionLines` hands it on. `sessionLine` and `askLines` keep the liveness.
- `test/silence.test.ts`: the 13 calls pass an entry: `LIVE_ENTRY`, `DEAD_ENTRY` or undefined.
- `test/status-view.test.ts`: the four sessions listed with no pid get `state: 'failed'`.
- `test/restart.test.ts`: the three `dead` listings get `"state":"failed"`.

**Signatures.**

```ts
// src/silence.ts, as it stands
export const silenceOf = (liveness: Liveness, home: string, session: Session): string | undefined
// after this part
export const silenceOf = (listed: ListedSession | undefined, home: string, session: Session): string | undefined
// src/session-host.ts, unchanged here: no entry is unknown, no pid is dead, a pid is alive
export const livenessOf = (session: ListedSession | undefined): Liveness
```

**What to know.**

- `ListedSession` has no `state` yet: Part 2 adds it. `DEAD_ENTRY` is a constant that also holds `sessionId`, so the type check passes.
- The states of the last two files change nothing today. They keep those sessions dead once Part 2 reads the state.

### TDD steps

**1. RED** — `1-red`. Run test/silence.test.ts, test/status-view.test.ts and test/restart.test.ts: 6 of 145 fail, all in test/silence.test.ts.
`silenceOf` compares the entry with the words `dead` and `unknown`: neither matches, so it reads each session as alive.

| Test | What it gives instead |
|---|---|
| "Given a dead session whose last turn end holds a live task" and "Given an empty listing whose …" | `toy-T-003-1 waits on a background task: …` |
| "Given a dead session with 1 resumes in the journal", and with 2 | undefined |
| "Given a session that was flagged, When it is dead" and "not listed" | `toy-T-003-1 gives no sign of work: …` |

The same diff holds the **GUARD** tests. They pass before and after: the rows of a live session in test/silence.test.ts, as an entry is not `dead`; and
test/status-view.test.ts and test/restart.test.ts, as nothing reads `state` yet.

<!-- diff 1-red -->
```diff
diff --git a/test/restart.test.ts b/test/restart.test.ts
index 2851169..21050b1 100644
--- a/test/restart.test.ts
+++ b/test/restart.test.ts
@@ -406,7 +406,7 @@ describe('a restart', () => {
     const crashed = follow(sut(run));
     await pass(0);
     const claude = stubClaude(root, 'ok', FULL_ID, undefined, NEXT_VERSION);
-    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}"}]`;
+    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}","state":"failed"}]`;
     const stub = readFileSync(claude, 'utf8');
     writeFileSync(
       claude,
@@ -434,7 +434,7 @@ describe('a restart', () => {
     await pass(0);
     const { path } = run.project;
     append({ kind: 'resume', path, fullId: WORKING_ID, cause: 'crash' });
-    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}"}]`;
+    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}","state":"failed"}]`;
     answerBefore(
       stubClaude(root, 'ok', FULL_ID, undefined, NEXT_VERSION),
       root,
@@ -457,7 +457,7 @@ describe('a restart', () => {
     const { path } = run.project;
     for (let resume = 0; resume < 2; resume += 1)
       append({ kind: 'resume', path, fullId: WORKING_ID, cause: 'crash' });
-    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}"}]`;
+    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}","state":"failed"}]`;
     answerBefore(
       stubClaude(root, 'ok', FULL_ID, undefined, NEXT_VERSION),
       root,
diff --git a/test/silence.test.ts b/test/silence.test.ts
index 2ff189d..398d953 100644
--- a/test/silence.test.ts
+++ b/test/silence.test.ts
@@ -23,6 +23,8 @@ const SESSION = {
   shortId: '0a8cdda2',
   fullId: FULL_ID,
 };
+const LIVE_ENTRY = { sessionId: FULL_ID, pid: 4343 };
+const DEAD_ENTRY = { sessionId: FULL_ID, state: 'failed' };
 const WAIT = `${NAME} waits on a background task: Design capitalize function`;
 const DEAD = `${NAME} is dead, with no status`;
 const UNKNOWN = `${NAME} may be alive or dead: the session listing does not show it`;
@@ -122,7 +124,7 @@ describe('silenceOf', () => {
       recordUpTo(line);
 
       // Act
-      const result = sut('alive', home, SESSION);
+      const result = sut(LIVE_ENTRY, home, SESSION);
 
       // Assert
       expect(result).toBe(WAIT);
@@ -142,7 +144,7 @@ describe('silenceOf', () => {
       recordUpTo(line);
 
       // Act
-      const result = sut('alive', home, SESSION);
+      const result = sut(LIVE_ENTRY, home, SESSION);
 
       // Assert
       expect(result).toBeUndefined();
@@ -152,23 +154,23 @@ describe('silenceOf', () => {
   it.each([
     {
       given: 'a dead session',
-      liveness: 'dead',
+      listed: DEAD_ENTRY,
       expected: DEAD,
     },
     {
       given: 'an empty listing',
-      liveness: 'unknown',
+      listed: undefined,
       expected: UNKNOWN,
     },
-  ] as const)(
+  ])(
     'Given $given whose last turn end holds a live task, When its silence is read, Then the task is not named',
-    ({ liveness, expected }) => {
+    ({ listed, expected }) => {
       // Arrange
       const sut = silenceOf;
       recordUpTo(LINE_OF.stopWithTask);
 
       // Act
-      const result = sut(liveness, home, SESSION);
+      const result = sut(listed, home, SESSION);
 
       // Assert
       expect(result).toBe(expected);
@@ -191,7 +193,7 @@ describe('silenceOf', () => {
         appendEvent(join(home, 'journal'), { kind: 'resume', path, fullId });
 
       // Act
-      const result = sut('dead', home, SESSION);
+      const result = sut(DEAD_ENTRY, home, SESSION);
 
       // Assert
       expect(result).toBe(expected);
@@ -205,7 +207,7 @@ describe('silenceOf', () => {
     for (const payload of DENIED_CALL) recordEvent(home, payload);
 
     // Act
-    const result = sut('alive', home, SESSION);
+    const result = sut(LIVE_ENTRY, home, SESSION);
 
     // Assert
     expect(result).toBeUndefined();
@@ -218,7 +220,7 @@ describe('silenceOf', () => {
     recordEvent(home, IDLE_PROMPT);
 
     // Act
-    const result = sut('alive', home, SESSION);
+    const result = sut(LIVE_ENTRY, home, SESSION);
 
     // Assert
     expect(result).toBe(WAIT);
@@ -231,7 +233,7 @@ describe('silenceOf', () => {
     recordEvent(home, PAYLOADS[LINE_OF.compaction - 1] ?? '');
 
     // Act
-    const result = sut('alive', home, SESSION);
+    const result = sut(LIVE_ENTRY, home, SESSION);
 
     // Assert
     expect(result).toBe(WAIT);
@@ -244,7 +246,7 @@ describe('silenceOf', () => {
     recordStop(FULL_ID, 'Design');
 
     // Act
-    const result = sut('alive', home, SESSION);
+    const result = sut(LIVE_ENTRY, home, SESSION);
 
     // Assert
     expect(result).toBe(`${NAME} waits on a background task: Design`);
@@ -257,7 +259,7 @@ describe('silenceOf', () => {
     recordStop(OTHER_ID, 'Design');
 
     // Act
-    const result = sut('alive', home, SESSION);
+    const result = sut(LIVE_ENTRY, home, SESSION);
 
     // Assert
     expect(result).toBeUndefined();
@@ -269,7 +271,7 @@ describe('silenceOf', () => {
     recordStop(FULL_ID, '\u001b[31mDesign\r\nit\u009b0m', 'Plan');
 
     // Act
-    const result = sut('alive', home, SESSION);
+    const result = sut(LIVE_ENTRY, home, SESSION);
 
     // Assert
     expect(result).toBe(`${NAME} waits on a background task: [31mDesign it 0m`);
@@ -360,7 +362,7 @@ describe('silenceOf', () => {
         flag(since);
 
         // Act
-        const result = sut('alive', home, SESSION);
+        const result = sut(LIVE_ENTRY, home, SESSION);
 
         // Assert
         expect(result).toBe(FLAGGED);
@@ -413,7 +415,7 @@ describe('silenceOf', () => {
         arrange();
 
         // Act
-        const result = sut('alive', home, SESSION);
+        const result = sut(LIVE_ENTRY, home, SESSION);
 
         // Assert
         expect(result).toBeUndefined();
@@ -421,18 +423,18 @@ describe('silenceOf', () => {
     );
 
     it.each([
-      { liveness: 'dead', expected: DEAD },
-      { liveness: 'unknown', expected: UNKNOWN },
-    ] as const)(
-      'Given a session that was flagged, When it is $liveness, Then it is "$expected"',
-      ({ liveness, expected }) => {
+      { given: 'dead', listed: DEAD_ENTRY, expected: DEAD },
+      { given: 'not listed', listed: undefined, expected: UNKNOWN },
+    ])(
+      'Given a session that was flagged, When it is $given, Then it is "$expected"',
+      ({ listed, expected }) => {
         // Arrange
         const sut = silenceOf;
         recordAt(FIRST_AT);
         flag(FIRST_AT);
 
         // Act
-        const result = sut(liveness, home, SESSION);
+        const result = sut(listed, home, SESSION);
 
         // Assert
         expect(result).toBe(expected);
diff --git a/test/status-view.test.ts b/test/status-view.test.ts
index 4b04a11..48452fb 100644
--- a/test/status-view.test.ts
+++ b/test/status-view.test.ts
@@ -407,7 +407,7 @@ describe('statusView', () => {
       const sut = view;
       open();
       append(...events());
-      const listing = [{ sessionId: 'full-T-001' }];
+      const listing = [{ sessionId: 'full-T-001', state: 'failed' }];
       const { home } = scene.run;
       const project = { ...scene.run.project, ...settings };
       const claude = answerClaude(scene.root, {
@@ -1170,7 +1170,7 @@ describe('statusView', () => {
       },
       {
         given: 'a session with no process',
-        session: { sessionId: FULL_ID },
+        session: { sessionId: FULL_ID, state: 'failed' },
         lines: [
           `  session: ${NAME}, dead`,
           `  silence: ${NAME} is dead, with no status`,
@@ -1205,7 +1205,7 @@ describe('statusView', () => {
       const sut = view;
       openRun();
       append(asked('question'));
-      listed({ sessionId: FULL_ID });
+      listed({ sessionId: FULL_ID, state: 'failed' });
 
       // Act
       const result = sut();
@@ -1340,7 +1340,7 @@ describe('statusView', () => {
         // Arrange
         const sut = view;
         openRun();
-        listed({ sessionId: FULL_ID });
+        listed({ sessionId: FULL_ID, state: 'failed' });
         end();
 
         // Act
```

**2. GREEN** — `1-green`. The 145 tests pass.

<!-- diff 1-green -->
```diff
diff --git a/src/silence.ts b/src/silence.ts
index 2213392..2560991 100644
--- a/src/silence.ts
+++ b/src/silence.ts
@@ -5,7 +5,7 @@ import { appendEvent, readJournalSoFar } from './journal.ts';
 import { printable } from './printable.ts';
 import { type BackgroundTask, eventsOf, lastOfMainThread } from './recorder.ts';
 import type { Project } from './registry.ts';
-import type { ListedSession, Liveness } from './session-host.ts';
+import { type ListedSession, livenessOf } from './session-host.ts';
 import { stallDelayMsOf } from './stall-delay.ts';
 
 type Session = {
@@ -69,11 +69,12 @@ export const recordSilence = (
 
 // Undefined when no sign says more: the absence of a status alone decides nothing.
 export const silenceOf = (
-  liveness: Liveness,
+  listed: ListedSession | undefined,
   home: string,
   session: Session,
 ): string | undefined => {
   const { name, shortId, fullId } = session;
+  const liveness = livenessOf(listed);
   if (liveness === 'dead') return deadLine(home, session);
   if (liveness === 'unknown')
     return `${name} may be alive or dead: the session listing does not show it`;
diff --git a/src/start.ts b/src/start.ts
index 22b2035..7fc8731 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -478,7 +478,7 @@ const tellLook = (
 ): Told => {
   const isOpen = canAsk(run, open, listed);
   if (isOpen) recordSilence(run.home, run.project, open, listed);
-  const silence = silenceOf(livenessOf(listed), run.home, open);
+  const silence = silenceOf(listed, run.home, open);
   if (silence !== undefined && silence !== told.silence) console.log(silence);
   if (!isOpen) return { ...told, silence };
   recordAsks(run.home, open, listed);
diff --git a/src/status-view.ts b/src/status-view.ts
index d009608..4e2bfe5 100644
--- a/src/status-view.ts
+++ b/src/status-view.ts
@@ -203,9 +203,13 @@ const sessionLine = (
 };
 
 // A session that wrote its status ends: its silence means nothing.
-const silenceLines = (home: string, run: Run, liveness: Liveness): Lines => {
+const silenceLines = (
+  home: string,
+  run: Run,
+  listed: ListedSession | undefined,
+): Lines => {
   if (isClosed(home, run) || holdsStatus(run.stateDir)) return [];
-  const silence = silenceOf(liveness, home, run);
+  const silence = silenceOf(listed, home, run);
   return silence === undefined ? [] : [`  silence: ${silence}`];
 };
 
@@ -219,7 +223,7 @@ const sessionLines = (
   const state = sessionStateOf(listed, { events, asks: asksOf(home, run) });
   return [
     sessionLine(run, liveness, state),
-    ...silenceLines(home, run, liveness),
+    ...silenceLines(home, run, listed),
     ...phaseLines(home, run),
   ];
 };
```

**3. GUARD** — test/start.test.ts, test/stall.test.ts and test/silent-session.test.ts pass with no edit: `start` prints the same lines.

**4. REFACTOR** — none.

### Gate

```sh
npx tsc --noEmit && npx biome check src/silence.ts src/start.ts src/status-view.ts test/silence.test.ts test/status-view.test.ts test/restart.test.ts && npx vitest run test/silence.test.ts test/status-view.test.ts test/restart.test.ts test/start.test.ts test/stall.test.ts test/silent-session.test.ts
```

Seen in the throwaway copy: exit 0, 6 files, 255 tests, 59 to 96 s.

### Commit

`refactor: read the silence of a session from its listed entry`

## Part 2 — A session with no pid is dead only when its state is an end

### Context

**What it gives.** `livenessOf` answers `dead` for a session listed with no pid only when its state is `done`, `failed` or `stopped`. With any other
state, or none, it answers `unknown`. `start` then starts no timer and resumes nothing, with no change in src/start.ts: `handedOff` already
counts only the looks that are `dead`, and sets the count back to 0 at any other.

**Why.** The listing of Claude Code can lose the pid of a session that lives. Such a session was seen with the state `blocked`. A resume of it starts a copy
with no guard.

**Files to edit**, these six and no other:

- `src/session-host.ts`: the field `state` of `ListedSession`, the constant `ENDED`, `livenessOf`.
- `src/session-state.ts`: `sessionStateOf`. It goes from "not dead" to "alive" today: left so, `craftory status` would show `idle` or `alive`.
- `test/claude-stub.ts`: each entry holds the state that the CLI gives it. `hasProcess` becomes `processOf`, which answers the state and the pid.
- `test/session-host.test.ts`: the table of `describe('livenessOf')`.
- `test/session-state.test.ts`: the table of `sessionStateOf`.
- `test/events-cut.test.ts`: the third entry of `LISTED`.

**Signatures as they stand**, and they stay:

```ts
// src/session-host.ts
export type Liveness = 'alive' | 'dead' | 'unknown';
export const livenessOf = (session: ListedSession | undefined): Liveness
// src/session-state.ts
export const sessionStateOf = (listed: ListedSession | undefined, read: Read): SessionState   // { state, since }
// test/claude.ts: writes the stub at <root>/claude, which answers as its mode says
export const stubClaude = (root: string, mode: string, fullId: string, pid?, version?): string
```

**What to know.**

- The pid comes first: a live session between two turns is `done` with a pid.
- `readonly unknown[]` is the form of `TURN_ENDS` in src/session-state.ts: `includes` then takes a missing state with no cast.
- The test on `listed` in `sessionStateOf` is there for the type of its last line.
- The stub, mode by mode: `exited` and `copied` list `failed`. In the `faithful` family a session is `working` with a pid, `stopped` once stopped; `crashed` lists its cleanup as `failed`, and `late` its first listing as `working` with no pid.
- test/pause.test.ts, test/crash.test.ts and test/session-host.test.ts use `exited` for a dead session: right again with `failed`, no edit for it.
- The line that `start` prints for such a session still ends with "does not show it". Part 3 changes it, and holds the tests through `start`.

### TDD steps

**1. RED** — `2-red`. Run test/session-host.test.ts, test/session-state.test.ts and test/events-cut.test.ts: 5 of 88 fail.

| Test | Why it fails |
|---|---|
| `livenessOf`, 4 rows: the states blocked and working, no state, a state nobody knows | no pid is `dead`, whatever the state |
| `sessionStateOf`, "Given a session that has no process and has not ended" | it gives `dead`, with a time |

The type check fails at this step: `state` is not in `ListedSession` (test/events-cut.test.ts, line 96).

The same diff holds the **GUARD** tests. They pass before and after:

| Test | Why it passes now |
|---|---|
| `livenessOf`: no pid and the states failed, stopped, done | no pid is `dead` already |
| `livenessOf`: a pid and the state done | a pid is `alive` already. It holds the order of the two tests |
| `sessionStateOf`, the two rows "a session that failed"; test/events-cut.test.ts | no pid is `dead` already |

<!-- diff 2-red -->
```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index ab3aca6..9e862c1 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -116,10 +116,11 @@ const isCheck = (launch: readonly string[]): boolean =>
 const listings = (): number =>
   recorded().filter(([command]) => command === 'agents').length;
 
-const hasProcess = (launch: readonly string[], id: string): boolean => {
-  if (mode === 'late' && listings() === 1) return false;
-  if (mode === 'crashed' && isCleanup(launch)) return false;
-  return !isStopped(id);
+const processOf = (launch: readonly string[], id: string): object => {
+  if (mode === 'late' && listings() === 1) return { state: 'working' };
+  if (mode === 'crashed' && isCleanup(launch)) return { state: 'failed' };
+  if (isStopped(id)) return { state: 'stopped' };
+  return { state: 'working', pid: Number(pid) };
 };
 
 // The session of a cleanup runs one of the two report commands that end its prompt.
@@ -151,7 +152,7 @@ const sessionAt = (launch: readonly string[], index: number): object => ({
   id: idAt(index),
   sessionId: fullIdAt(index),
   name: launch[2],
-  ...(hasProcess(launch, idAt(index)) ? { pid: Number(pid) } : {}),
+  ...processOf(launch, idAt(index)),
 });
 
 // craft refuses to write a status over another one: the flag fails when the old one is still there.
@@ -253,9 +254,9 @@ const LIVE = { pid: Number(pid), status: 'busy' };
 // A listed session keeps its entry after its process ended, without these two.
 // Just after a restart of the supervisor, a live session has no status yet.
 const PROCESS_BY_MODE: Readonly<Record<string, object>> = {
-  exited: {},
+  exited: { state: 'failed' },
   idle: { ...LIVE, status: 'idle' },
-  copied: {},
+  copied: { state: 'failed' },
   restarted: { pid: LIVE.pid },
 };
 // Mode `waiting: <prompt>`: the session waits on that prompt.
diff --git a/test/events-cut.test.ts b/test/events-cut.test.ts
index f63d615..d9a4c32 100644
--- a/test/events-cut.test.ts
+++ b/test/events-cut.test.ts
@@ -93,7 +93,7 @@ const WRITE = { tool_name: 'Write', tool_input: { file_path: '/work/a' } };
 const LISTED: readonly ListedSession[] = [
   { pid: 4343, status: 'busy' },
   { pid: 4343, status: 'idle' },
-  {},
+  { state: 'failed' },
 ];
 
 // All that craftory reads from the events of a session.
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index 8e276c3..ef7d591 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -425,10 +425,45 @@ describe('livenessOf', () => {
       expected: 'alive',
     },
     {
-      given: 'a session listed without a pid',
-      session: {},
+      given: 'a session listed with a pid and the state done',
+      session: { pid: 4343, state: 'done' },
+      expected: 'alive',
+    },
+    {
+      given: 'a session listed without a pid and with the state failed',
+      session: { state: 'failed' },
+      expected: 'dead',
+    },
+    {
+      given: 'a session listed without a pid and with the state stopped',
+      session: { state: 'stopped' },
+      expected: 'dead',
+    },
+    {
+      given: 'a session listed without a pid and with the state done',
+      session: { state: 'done' },
       expected: 'dead',
     },
+    {
+      given: 'a session listed without a pid and with the state blocked',
+      session: { state: 'blocked' },
+      expected: 'unknown',
+    },
+    {
+      given: 'a session listed without a pid and with the state working',
+      session: { state: 'working' },
+      expected: 'unknown',
+    },
+    {
+      given: 'a session listed without a pid and with no state',
+      session: {},
+      expected: 'unknown',
+    },
+    {
+      given: 'a session listed without a pid and with a state nobody knows',
+      session: { state: 'napping' },
+      expected: 'unknown',
+    },
     {
       given: 'a session the listing lacks',
       session: undefined,
diff --git a/test/session-state.test.ts b/test/session-state.test.ts
index 2e2f11b..52f916f 100644
--- a/test/session-state.test.ts
+++ b/test/session-state.test.ts
@@ -137,17 +137,23 @@ describe('sessionStateOf', () => {
       expected: { state: 'napping [2J', since: undefined },
     },
     {
-      given: 'a session with no process',
-      listed: { status: 'idle' },
+      given: 'a session that failed',
+      listed: { status: 'idle', state: 'failed' },
       events: upTo('SubagentStop'),
       expected: { state: 'dead', since: SUBAGENT_STOP_AT },
     },
     {
-      given: 'a session with no process and no event',
-      listed: {},
+      given: 'a session that failed, with no event',
+      listed: { state: 'failed' },
       events: [],
       expected: { state: 'dead', since: undefined },
     },
+    {
+      given: 'a session that has no process and has not ended',
+      listed: { status: 'idle', state: 'blocked' },
+      events: upTo('SubagentStop'),
+      expected: { state: 'unknown', since: undefined },
+    },
     {
       given: 'a session that the listing does not show',
       listed: undefined,
```

**2. GREEN** — `2-green`. The 88 tests pass.

<!-- diff 2-green -->
```diff
diff --git a/src/session-host.ts b/src/session-host.ts
index 37a2394..78c7672 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -39,12 +39,15 @@ export type ListedSession = {
   readonly status?: string;
   // What a session whose status is `waiting` waits for.
   readonly waitingFor?: string;
+  // The work, not the process: a live session can be `done`.
+  readonly state?: string;
 };
 
 const FIRST_SEQUENCE = 1;
 const NAME_SEPARATOR = '-';
 const BACKGROUNDED = /backgrounded · (\S+)/;
 const LISTING = ['agents', '--json', '--all'];
+const ENDED: readonly unknown[] = ['done', 'failed', 'stopped'];
 
 const nextSequence = (journal: string): number =>
   readJournalSoFar(journal).filter(({ kind }) => kind === 'session').length +
@@ -152,7 +155,9 @@ export const pidOf = (claude: string, fullId: string): number | undefined =>
 
 export const livenessOf = (session: ListedSession | undefined): Liveness => {
   if (session === undefined) return 'unknown';
-  return session.pid === undefined ? 'dead' : 'alive';
+  if (session.pid !== undefined) return 'alive';
+  // The listing can lose the pid of a live session: a resume would start a copy of it.
+  return ENDED.includes(session.state) ? 'dead' : 'unknown';
 };
 
 export const stopSession = (
diff --git a/src/session-state.ts b/src/session-state.ts
index 7498b63..1138ad9 100644
--- a/src/session-state.ts
+++ b/src/session-state.ts
@@ -52,8 +52,10 @@ export const sessionStateOf = (
   listed: ListedSession | undefined,
   read: Read,
 ): SessionState => {
-  if (listed === undefined) return { state: 'unknown', since: undefined };
-  if (livenessOf(listed) === 'dead')
+  const liveness = livenessOf(listed);
+  if (listed === undefined || liveness === 'unknown')
+    return { state: 'unknown', since: undefined };
+  if (liveness === 'dead')
     return { state: 'dead', since: read.events.at(-1)?.at };
   return aliveState(listed, read);
 };
```

**3. GUARD** — the other test files of the gate pass with no edit: they list their sessions through the stub. In test/start.test.ts a dead session is
resumed at look 19 and not before, as today.

**4. REFACTOR** — none.

**Set by hand in the throwaway copy**, on the code after Part 3, one at a time:

| Mutant | Tests that fail |
|---|---|
| `ENDED` with `done` emptied; `failed`; `stopped` | 1; 1; 1, in test/session-host.test.ts |
| The line of the pid taken out | 3, same file |
| `'dead'` whatever the state; a missing state reads as `dead` | 4; 1, same file |
| `sessionStateOf` with `liveness === 'unknown'` taken out | 1, test/session-state.test.ts |
| `sessionStateOf` with the test on `dead` always false | 2, same file |

### Gate

```sh
npx tsc --noEmit && npx biome check src/session-host.ts src/session-state.ts test/claude-stub.ts test/session-host.test.ts test/session-state.test.ts test/events-cut.test.ts && npx vitest run test/session-host.test.ts test/session-state.test.ts test/start.test.ts test/events-cut.test.ts test/crash.test.ts test/pause.test.ts test/cli-check.test.ts test/restart.test.ts test/status-view.test.ts test/cleanup.test.ts test/retry.test.ts test/discard.test.ts test/stall.test.ts
```

Seen in the throwaway copy: exit 0, 13 files, 460 tests, 124 s.

### Commit

`fix: never resume a session listed with no pid that has not ended`

## Part 3 — A session listed with no process has its line, and start leaves it alone

### Context

**What it gives.** `start` and `craftory status` say what the listing shows of a session whose liveness is `unknown`:

```
not listed                    toy-T-001-1 may be alive or dead: the session listing does not show it
listed, no pid and no end     toy-T-001-1 may be alive or dead: the session listing shows it with no process
```

Before this part the first line is printed for both, and it is false for the second. The part also proves, through `start`, that such a
session is never resumed, and that one whose state is an end is resumed as before.

**Files to edit**, these six and no other:

- `src/silence.ts`: `unknownLine`, not exported, and its call in `silenceOf`.
- `test/claude-stub.ts`: a new mode, `no pid: <state>`, lists the session in that state with no process. `PROCESS` becomes the function `processIn`.
- `test/silence.test.ts`: a row in the table of a live task, and one in the table of a flagged session.
- `test/status-view.test.ts`: a row in the table "and nothing recorded"; the test of a pending ask that is still shown becomes a table of two.
- `test/start.test.ts`: in `describe('a session that dies')`, with its helpers `lookTimes(mode, looks)` and `resumes()`, the three grace periods, a table of the three ends, and a mode in the table "inside the grace period"; in `describe('a session that asks')`, a row in "no ask is raised and none ends".
- `docs/PRD.md`: SES-4, and the cause in the row H13 of the hand-off table.

**Signatures as they stand**, and they stay:

```ts
// src/silence.ts: livenessOf(undefined) is unknown, and so is an entry with no pid whose state is not an end
export const silenceOf = (listed: ListedSession | undefined, home: string, session: Session): string | undefined
```

**What to know.**

- `start` prints a silent row when its text changes. The text holds no state: a session that goes from `working` to `blocked` with no pid is said once.
- The order of the rows in `silenceOf` stays: dead, unknown, flagged, background task.
- `start` looks each 5 s. `GRACE_LOOKS` is 18: a dead session is resumed at look 19, and a second time at look 38. So 57 looks, `3 * (GRACE_LOOKS + 1)`, hold both.
- `stubClaude(root, mode, fullId)` of test/claude.ts writes the stub, which answers as its mode says. `calls(root)` gives what it was asked.

### TDD steps

**1. RED** — `3-red`. Run test/silence.test.ts, test/status-view.test.ts and test/start.test.ts: 5 of 187 fail, each one because the line ends with
"does not show it".

| File | Test |
|---|---|
| test/silence.test.ts | "Given a session listed with no process and no end whose last turn end holds a live task" |
| test/silence.test.ts | "Given a session that was flagged, When it is listed with no process" |
| test/status-view.test.ts | "Given a session with no process that has not ended and nothing recorded" |
| test/start.test.ts | "Given a session listed as blocked with no process, When start looks for three grace periods" |
| test/start.test.ts | "Given a session that is listed with no process, When a question comes or is answered" |

In the fourth one, the three assertions before the line hold already: no resume, only listings, and a journal that does not change.

The same diff holds the **GUARD** tests. They pass before and after:

| Test | Why it passes now |
|---|---|
| start, "Given a session listed as done with no process, When the grace period is over, Then it is resumed once", and failed, stopped | these three states are `dead` since Part 2 |
| start, "Given a dead session listed as no pid: working inside the grace period" | that look is `unknown` since Part 2, and sets the count back to 0 |
| status, "Given a pending ask of a session that has no process and has not ended" | only the asks of a dead session are hidden |

Run against the `livenessOf` of today, in the throwaway copy: the test of the three grace periods finds 2 resumes, and the one of `no pid: working` finds 1.

<!-- diff 3-red -->
```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index 9e862c1..e7bea22 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -265,9 +265,13 @@ const WAITING_FOR = {
   status: 'waiting',
   waitingFor: mode.slice(WAITING.length),
 };
-const PROCESS = mode.startsWith(WAITING)
-  ? { ...LIVE, ...WAITING_FOR }
-  : (PROCESS_BY_MODE[mode] ?? LIVE);
+// Mode `no pid: <state>`: the session is listed in that state, with no process.
+const NO_PID = 'no pid: ';
+const processIn = (): object => {
+  if (mode.startsWith(WAITING)) return { ...LIVE, ...WAITING_FOR };
+  if (mode.startsWith(NO_PID)) return { state: mode.slice(NO_PID.length) };
+  return PROCESS_BY_MODE[mode] ?? LIVE;
+};
 
 const listing = (): string =>
   JSON.stringify([
@@ -283,7 +287,7 @@ const listing = (): string =>
             id: shortId,
             state: 'working',
             sessionId: fullId,
-            ...PROCESS,
+            ...processIn(),
           },
         ]),
   ]);
diff --git a/test/silence.test.ts b/test/silence.test.ts
index 398d953..4d37cfd 100644
--- a/test/silence.test.ts
+++ b/test/silence.test.ts
@@ -25,9 +25,11 @@ const SESSION = {
 };
 const LIVE_ENTRY = { sessionId: FULL_ID, pid: 4343 };
 const DEAD_ENTRY = { sessionId: FULL_ID, state: 'failed' };
+const LOST_ENTRY = { sessionId: FULL_ID, state: 'blocked' };
 const WAIT = `${NAME} waits on a background task: Design capitalize function`;
 const DEAD = `${NAME} is dead, with no status`;
 const UNKNOWN = `${NAME} may be alive or dead: the session listing does not show it`;
+const NO_PROCESS = `${NAME} may be alive or dead: the session listing shows it with no process`;
 const FLAGGED = `${NAME} gives no sign of work: it is stuck or in a long call, claude attach 0a8cdda2 opens it`;
 const FIRST_AT = '2026-12-22T14:02:10.000Z';
 const LATER_AT = '2026-12-22T14:02:11.000Z';
@@ -162,6 +164,11 @@ describe('silenceOf', () => {
       listed: undefined,
       expected: UNKNOWN,
     },
+    {
+      given: 'a session listed with no process and no end',
+      listed: LOST_ENTRY,
+      expected: NO_PROCESS,
+    },
   ])(
     'Given $given whose last turn end holds a live task, When its silence is read, Then the task is not named',
     ({ listed, expected }) => {
@@ -425,6 +432,11 @@ describe('silenceOf', () => {
     it.each([
       { given: 'dead', listed: DEAD_ENTRY, expected: DEAD },
       { given: 'not listed', listed: undefined, expected: UNKNOWN },
+      {
+        given: 'listed with no process',
+        listed: LOST_ENTRY,
+        expected: NO_PROCESS,
+      },
     ])(
       'Given a session that was flagged, When it is $given, Then it is "$expected"',
       ({ listed, expected }) => {
diff --git a/test/start.test.ts b/test/start.test.ts
index a7ba7d6..f326224 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -52,6 +52,8 @@ const GRACE_LOOKS = 18;
 const SEARCH_MS = 10 * POLL_MS;
 const UNSEEN =
   'toy-T-001-1 may be alive or dead: the session listing does not show it';
+const NO_PROCESS =
+  'toy-T-001-1 may be alive or dead: the session listing shows it with no process';
 const DEAD = 'toy-T-001-1 is dead, with no status';
 const ESTIMATE =
   'T-001: no estimate: its size in the backlog is not S, M or L; cap 20000000 tokens; no past error yet';
@@ -874,7 +876,50 @@ describe('start', () => {
         await finish(ended);
       });
 
-      it.each(['ok', 'gap', 'unlisted'])(
+      it.each(['done', 'failed', 'stopped'])(
+        'Given a session listed as %s with no process, When the grace period is over, Then it is resumed once',
+        async (state) => {
+          // Arrange
+          const sut = start;
+          const ended = sut(run);
+          await launched();
+
+          // Act
+          await lookTimes(`no pid: ${state}`, GRACE_LOOKS);
+          const inGrace = resumes().length;
+          await lookTimes(`no pid: ${state}`, 1);
+
+          // Assert
+          expect(inGrace).toBe(0);
+          expect(resumes()).toHaveLength(1);
+          await finish(ended);
+        },
+      );
+
+      it('Given a session listed as blocked with no process, When start looks for three grace periods, Then it is not resumed and start says it once', async () => {
+        // Arrange
+        const sut = start;
+        const ended = sut(run);
+        await launched();
+        const journaled = journal();
+        const looks = 3 * (GRACE_LOOKS + 1);
+
+        // Act
+        await lookTimes('no pid: blocked', looks);
+
+        // Assert
+        expect(resumes()).toEqual([]);
+        expect(commands()).toEqual([
+          '--bg',
+          ...Array.from({ length: looks + 1 }, () => 'agents'),
+        ]);
+        expect(journal()).toEqual(journaled);
+        expect(printed()).toEqual([ESTIMATE, NO_PROCESS]);
+        await finish(ended);
+        expect(kinds()).toContain('done');
+      });
+
+      it.each(['ok', 'gap', 'unlisted', 'no pid: working'])(
         'Given a dead session listed as %s inside the grace period, When it is dead again, Then the grace period starts again',
         async (between) => {
           // Arrange
@@ -1144,6 +1189,11 @@ describe('start', () => {
       it.each([
         { given: 'dead', mode: 'exited', line: DEAD },
         { given: 'not listed', mode: 'gap', line: UNSEEN },
+        {
+          given: 'listed with no process',
+          mode: 'no pid: working',
+          line: NO_PROCESS,
+        },
       ])(
         'Given a session that is $given, When a question comes or is answered, Then no ask is raised and none ends',
         async ({ mode, line }) => {
diff --git a/test/status-view.test.ts b/test/status-view.test.ts
index 48452fb..2ffccc0 100644
--- a/test/status-view.test.ts
+++ b/test/status-view.test.ts
@@ -1176,6 +1176,14 @@ describe('statusView', () => {
           `  silence: ${NAME} is dead, with no status`,
         ],
       },
+      {
+        given: 'a session with no process that has not ended',
+        session: { sessionId: FULL_ID, state: 'blocked' },
+        lines: [
+          `  session: ${NAME}, unknown`,
+          `  silence: ${NAME} may be alive or dead: the session listing shows it with no process`,
+        ],
+      },
       {
         given: 'a session that is not listed',
         session: {},
@@ -1218,19 +1226,28 @@ describe('statusView', () => {
       ]);
     });
 
-    it('Given a pending ask of a session that is not listed, When the view is read, Then the ask is still shown', () => {
-      // Arrange
-      const sut = view;
-      openRun();
-      append(asked('question'));
-      listed({});
+    it.each([
+      { given: 'is not listed', session: {} },
+      {
+        given: 'has no process and has not ended',
+        session: { sessionId: FULL_ID, state: 'blocked' },
+      },
+    ])(
+      'Given a pending ask of a session that $given, When the view is read, Then the ask is still shown',
+      ({ session }) => {
+        // Arrange
+        const sut = view;
+        openRun();
+        append(asked('question'));
+        listed(session);
 
-      // Act
-      const result = sut();
+        // Act
+        const result = sut();
 
-      // Assert
-      expect(result).toContain(QUESTION);
-    });
+        // Assert
+        expect(result).toContain(QUESTION);
+      },
+    );
 
     it('Given an idle session with a background task, When the view is read, Then the task it waits on is shown', () => {
       // Arrange
```

**2. GREEN** — `3-green`. The 187 tests pass. The diff holds docs/PRD.md.

<!-- diff 3-green -->
```diff
diff --git a/docs/PRD.md b/docs/PRD.md
index 440d42c..55c103f 100644
--- a/docs/PRD.md
+++ b/docs/PRD.md
@@ -239,3 +239,3 @@ traced like requirements.
 | H12 | no `status`, the session is stopped, craftory stopped it | a cap, an order or a safety stop | nothing, until the owner decides |
-| H13 | no `status`, liveness unknown | a listing gap | nothing |
+| H13 | no `status`, liveness unknown | a listing gap, or a session listed with no pid that has not ended | nothing |
 | H14 | no `status`, the turn ended, the run record's last line is a `split` boundary | a yield whose status write failed | after the stall delay, once for that boundary: journals it and joins as H3 does, with the run id from the run record. That last line must open with the id craftory knows for the run; with any other id there is no boundary and the owner gets the ask of H10. A boundary still not crossed after the join is told as the ask of H10 |
@@ -358,2 +358,4 @@ Each requirement is one checkable statement. Ids are stable: the backlog traces
 - **SES-4** Liveness is `alive`, `dead` or `unknown`. `unknown` starts no timer and no resume.
+  A session listed with no pid is `dead` only when its state is an end: `done`, `failed` or
+  `stopped`. With any other state it is `unknown`.
 - **SES-5** craftory never resumes a session that is alive or that the supervisor may still
diff --git a/src/silence.ts b/src/silence.ts
index 2560991..b21e158 100644
--- a/src/silence.ts
+++ b/src/silence.ts
@@ -23,6 +23,15 @@ const deadLine = (home: string, session: Session): string => {
   return `${line}, after ${RESUME_LIMIT} resumes: claude attach ${session.shortId} opens it, craftory pause --now cuts it`;
 };
 
+const unknownLine = (
+  { name }: Session,
+  listed: ListedSession | undefined,
+): string => {
+  const shown =
+    listed === undefined ? 'does not show it' : 'shows it with no process';
+  return `${name} may be alive or dead: the session listing ${shown}`;
+};
+
 const taskInFlight = (
   home: string,
   fullId: string,
@@ -76,8 +85,7 @@ export const silenceOf = (
   const { name, shortId, fullId } = session;
   const liveness = livenessOf(listed);
   if (liveness === 'dead') return deadLine(home, session);
-  if (liveness === 'unknown')
-    return `${name} may be alive or dead: the session listing does not show it`;
+  if (liveness === 'unknown') return unknownLine(session, listed);
   if (isFlagged(home, fullId, lastSign(home, fullId)))
     return `${name} gives no sign of work: it is stuck or in a long call, claude attach ${shortId} opens it`;
   const task = taskInFlight(home, fullId);
```

**3. REFACTOR** — none.

**Set by hand in the throwaway copy**, on the code after Part 3, one at a time:

| Mutant | Tests that fail |
|---|---|
| `unknownLine` always "does not show it"; always "shows it with no process" | 2; 2, in test/silence.test.ts |
| The line of `unknown` taken out of `silenceOf` | 4, same file |
| `silenceLines` hands undefined to `silenceOf` | 12, in test/status-view.test.ts |
| `tellLook` of src/start.ts hands undefined to `silenceOf` | 20, in test/start.test.ts |
| `ENDED` with `done` emptied; `failed`; `stopped` | 1; 5; 1, in "a session that dies" of test/start.test.ts |
| `handedOff` of src/start.ts counts each look that is not `alive` | 4, same group |
| `handedOff` keeps its count at a look that is not `dead`, in place of 0 | 4, in test/start.test.ts |

### Gate

```sh
npx tsc --noEmit && npx biome check src/silence.ts test/claude-stub.ts test/silence.test.ts test/status-view.test.ts test/start.test.ts && npx vitest run test/silence.test.ts test/status-view.test.ts test/start.test.ts test/silent-session.test.ts
```

Seen in the throwaway copy: exit 0, 4 files, 203 tests, 74 s. Biome does not read docs/PRD.md.

### Commit

`fix: say that a session is listed with no process`
