# Plan — meter-transcript-spend

> Source: design doc `docs/design/meter-transcript-spend.md` · Rulings `R-227 to R-234`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, one after the other, in one working tree and one PR.

```
 Part 1  transcriptOf: craft.ts ─► recorder.ts, undefined when there is none     path of a transcript
 Part 2  journal ─► transcriptOf ─► files ─► turns ─► one row per session        R1 to R6
```

Both parts were built in this order in a throwaway copy, and each red below was seen there. `npm test` then passes: 1708 tests.

Rules, for each part:

- Red test first. Write the tests of the part, see the stated failures, then write the GREEN of each cycle in order.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root.
- Vitest does not check types: the gate does.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- A test has a home of its own in a temp directory. Never start a live session, and never touch the real home.
- Mutation testing comes later: **never run it yourself**.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md or the other docs.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**: `transcriptOf`
(src/recorder.ts), `isOpening` (src/hand-off.ts), `spendOf` and `SessionSpend` (src/meter.ts). No command and no usage text changes.
Nothing in `src` calls `spendOf` yet: the caps come next.

## Part 1 — The path of a transcript comes from the recorder

### Context

- `src/recorder.ts`: `HookPayload` gets `transcript_path`. New `transcriptOf`.
- `src/craft.ts`: its own `transcriptOf` goes. `findRunId` throws, `runIdIfAny` asks `transcriptOf`.
- `test/recorder.test.ts`: a new `describe('transcriptOf')`, last in `describe('recorder')`.
- `test/start.test.ts`: one assertion, in "Given its events are gone, When another item is started twice".

```ts
// today, in src/craft.ts, private
transcriptOf(home: string, fullId: string): string                       // throws when there is none
// after, in src/recorder.ts, exported
transcriptOf(home: string, fullId: string): string | undefined
// unchanged
eventsOf(home: string, fullId: string): readonly RecordedEvent[]         // [] when there is no events file
readEvents(home: string): readonly RecordedEvent[]                       // throws ENOENT when there is no events file
findRunId(home: string, session: LaunchedSession): string | undefined
runIdIfAny(home: string, session: LaunchedSession): string | undefined
```

Facts:

- The error text stays, byte for byte: `no recorded transcript for the session <fullId>`. A test of test/craft.test.ts holds it.
- With no events file, `findRunId` threw `ENOENT`. It now throws the text above. This is the only change of behaviour, and test/start.test.ts moves for it.
- `runIdIfAny` reads the events twice, as today.
- `readEvents` stays exported: test/recorder.test.ts uses it, and `eventsOf` too.

### TDD steps

RED, 3 tests. Apply this diff:

```diff
diff --git a/test/recorder.test.ts b/test/recorder.test.ts
index 13e6fa7..9c3a36f 100644
--- a/test/recorder.test.ts
+++ b/test/recorder.test.ts
@@ -9,7 +9,12 @@ import {
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
-import { eventsOf, readEvents, recordEvent } from '../src/recorder.ts';
+import {
+  eventsOf,
+  readEvents,
+  recordEvent,
+  transcriptOf,
+} from '../src/recorder.ts';
 
 const INSTANT = '2026-12-21T09:30:00.000Z';
 const EARLIER_BYTES = 'earlier bytes\n';
@@ -209,4 +214,39 @@ describe('recorder', () => {
       expect(result).toEqual([]);
     });
   });
+
+  describe('transcriptOf', () => {
+    beforeEach(() => {
+      for (const session of ['s-1', 's-2'])
+        recordEvent(
+          home,
+          JSON.stringify({
+            session_id: session,
+            transcript_path: `/transcripts/${session}.jsonl`,
+          }),
+        );
+    });
+
+    it('Given the events of two sessions, When the transcript of the second is asked, Then its own path is given', () => {
+      // Arrange
+      const sut = transcriptOf;
+
+      // Act
+      const result = sut(home, 's-2');
+
+      // Assert
+      expect(result).toBe('/transcripts/s-2.jsonl');
+    });
+
+    it('Given the events of other sessions, When the transcript of a session with none is asked, Then there is none', () => {
+      // Arrange
+      const sut = transcriptOf;
+
+      // Act
+      const result = sut(home, 's-3');
+
+      // Assert
+      expect(result).toBeUndefined();
+    });
+  });
 });
diff --git a/test/start.test.ts b/test/start.test.ts
index bc6dd3b..6b92c1f 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -404,7 +404,9 @@ describe('start', () => {
       rmSync(join(home, 'events'));
 
       // Act / Assert
-      await expect(sut(next)).rejects.toThrow('ENOENT');
+      await expect(sut(next)).rejects.toThrow(
+        'no recorded transcript for the session',
+      );
       expect(kinds().slice(-2)).toEqual(['stop', 'settled']);
       expect(sessions()).toHaveLength(2);
       await sut(next);
```

- The two tests of `transcriptOf`: `sut is not a function`.
- "Given its events are gone, When another item is started twice": the error is `ENOENT: no such file or directory`.

GUARD: the tests of `recordRunId`, `findRunId` and `runIdIfAny` in test/craft.test.ts. They pass before and after: the text of the error and the answers do not change.

GREEN. Apply this diff:

```diff
diff --git a/src/craft.ts b/src/craft.ts
index bec8eca..41c9f6d 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -4,7 +4,7 @@ import type { Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { copyHooks, hookHash } from './hook-copy.ts';
 import { appendEvent, type Transition } from './journal.ts';
-import { eventsOf, readEvents } from './recorder.ts';
+import { transcriptOf } from './recorder.ts';
 import type { Project } from './registry.ts';
 import { launchSession, nextName } from './session-host.ts';
 import { sessionSettings } from './session-settings.ts';
@@ -74,15 +74,6 @@ export const launchCraft = (launch: CraftLaunch): void => {
   });
 };
 
-const transcriptOf = (home: string, fullId: string): string => {
-  const path = readEvents(home).find(
-    ({ payload }) => payload.session_id === fullId,
-  )?.payload.transcript_path;
-  if (typeof path !== 'string')
-    throw new Error(`no recorded transcript for the session ${fullId}`);
-  return path;
-};
-
 const stdoutOf = (line: string): string => {
   const entry: TranscriptEntry = JSON.parse(line);
   return entry.toolUseResult?.stdout ?? '';
@@ -111,14 +102,19 @@ const runIdIn = (
 export const findRunId = (
   home: string,
   { fullId, at }: LaunchedSession,
-): string | undefined => runIdIn(transcriptOf(home, fullId), at);
+): string | undefined => {
+  const transcript = transcriptOf(home, fullId);
+  if (transcript === undefined)
+    throw new Error(`no recorded transcript for the session ${fullId}`);
+  return runIdIn(transcript, at);
+};
 
 // A session that recorded no event has no transcript to look in.
 export const runIdIfAny = (
   home: string,
   session: LaunchedSession,
 ): string | undefined =>
-  eventsOf(home, session.fullId).length === 0
+  transcriptOf(home, session.fullId) === undefined
     ? undefined
     : findRunId(home, session);
 
diff --git a/src/recorder.ts b/src/recorder.ts
index ea4c1cf..3b2c054 100644
--- a/src/recorder.ts
+++ b/src/recorder.ts
@@ -4,6 +4,7 @@ import { join } from 'node:path';
 export type BackgroundTask = { readonly description: string };
 export type HookPayload = Readonly<Record<string, unknown>> & {
   readonly background_tasks?: readonly BackgroundTask[];
+  readonly transcript_path?: string;
 };
 export type RecordedEvent = {
   readonly at: string;
@@ -45,3 +46,8 @@ export const eventsOf = (
     ({ payload }) => payload.session_id === fullId,
   );
 };
+
+export const transcriptOf = (
+  home: string,
+  fullId: string,
+): string | undefined => eventsOf(home, fullId)[0]?.payload.transcript_path;
```

REFACTOR: none.

### Gate

```sh
npx tsc --noEmit && npx biome check && npx vitest run test/recorder.test.ts test/craft.test.ts test/start.test.ts test/cleanup.test.ts test/hand-off.test.ts test/cli.test.ts
```

267 tests pass.

### Commit

`refactor: read the path of a transcript in the recorder`

## Part 2 — The spend of each session

### Context

- `src/meter.ts`, new: `spendOf`, `SessionSpend`. The rest is private.
- `src/hand-off.ts`: `export` before `const isOpening`, line 28. Nothing else.
- `test/meter.test.ts`, new.
- `docs/probes/F-021/transcripts/`, new: four fixture files, made by the script below.

```ts
// what the meter uses
linesOf(home: string, path: string): readonly JournalEvent[]             // src/hand-off.ts, the lines of one project, [] with no journal
isOpening(event: JournalEvent): event is Opening                         // src/hand-off.ts, a launch or a cleanup line
transcriptOf(home: string, fullId: string): string | undefined           // src/recorder.ts, Part 1
// what the tests use
appendEvent(journal: string, transition: Transition): void               // src/journal.ts
recordEvent(home: string | undefined, payload: string): void             // src/recorder.ts
```

Facts:

- The journal of the run is docs/probes/F-021/journal.jsonl. It exists and does not change. Its project path is a text that starts with `~`:
  give it to `spendOf` as it is, never resolve it.
- It holds four `session` lines, in this order: T-004, its cleanup, T-005, T-006. T-004 has two `resume` lines, which give no row.
- All the lines of one `requestId` hold the usage of the whole turn. The last one of the `Map` is as good as the first.
- A compaction call has no `message`: `attachment.came` holds its `requestId` and its `usage`. A `recap` call has a `came` with no `usage`.
- The lines `<synthetic>` have no `requestId`, and a usage of zeros. They share the entry `undefined` of the `Map`.
- `globSync` gives nothing when its `cwd` does not exist. No check is needed.
- The records of the calls end in `.jsonl.record`, so the glob ends in `*.jsonl*`. It leaves out `agent-*.meta.json`.
- A `cost-state` line has neither `message` nor `requestId`. The meter does not read it. Only a test does.

The numbers, added by hand:

| Session | Turn | input + output + cache read + cache creation | Tokens | Lines |
|---|---|---|---|---|
| cleanup | 1 | 2 + 187 + 21,344 + 24,813 | 46,346 | 1 |
| | 2 | 2 + 416 + 46,157 + 9,934 | 56,509 | 2 |
| | 3 | 2 + 312 + 56,091 + 582 | 56,987 | 3 |
| | | | **159,842** | |
| main thread | 1 | 2 + 235 + 21,344 + 52,911 | 74,492 | 1 |
| | 2 | 2 + 618 + 74,255 + 11,005 | 85,880 | 2 |
| | 3 | 2 + 977 + 85,260 + 4,821 | 91,060 | 4 |
| | | | **251,432** | |
| sub-agent | 1 to 5 | 8,609 + 14,225 + 14,740 + 15,512 + 16,106 | 69,192 | 2 each |
| compaction | 1 | 2,309 + 3,738 + 123,374 + 0 | 129,421 | 1 |
| | | 251,432 + 69,192 + 129,421 | **450,045** | |

### TDD steps

**Step 0, the fixtures.** The source is outside the repository: `<toy transcripts>` is the directory of the toy repository in the projects directory of
Claude Code. Its name ends in `-craftory-toy`. Read it, never write in it. If a file is gone, stop and report it: do not make one up.

| Source file, the same name under the target | Lines kept, from 1 | Bytes made |
|---|---|---|
| abf6f358-ed4a-40f5-834b-338d0704414b.jsonl | 51, 79, 80, 87, 88, 89 (assistant), 97 (the last `cost-state`) | 1,679 |
| f030e2dc-c80a-4272-ba69-f551b3bfc706.jsonl | 10 (user), 59, 85, 86, 102 to 105 (assistant), 741 (`<synthetic>`) | 2,014 |
| f030e2dc-c80a-4272-ba69-f551b3bfc706/subagents/agent-ab35e8ef3ac7a78e6.jsonl | 15, 16, 25, 26, 32, 33, 41, 42, 48, 49 (assistant) | 2,514 |
| f030e2dc-c80a-4272-ba69-f551b3bfc706/subagents/model-calls/calls.jsonl.record | 2 (`compact`, with its usage), 5 (`recap`, with none) | 330 |

The fields kept are those that `strip` names. The `user` line becomes `{"type":"user","message":{}}`.

Write this script as `extract.mjs` in a temp directory **outside the repository**. It is a throwaway: never commit it.

```js
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { argv } from 'node:process';

const [from, to] = argv.slice(2);
const CLEANUP = 'abf6f358-ed4a-40f5-834b-338d0704414b';
const ITEM = 'f030e2dc-c80a-4272-ba69-f551b3bfc706';
const SUB = `${ITEM}/subagents`;
const usageOf = (u) =>
  u && {
    input_tokens: u.input_tokens,
    output_tokens: u.output_tokens,
    cache_read_input_tokens: u.cache_read_input_tokens,
    cache_creation_input_tokens: u.cache_creation_input_tokens,
  };
const modelOf = (m) => ({
  inputTokens: m.inputTokens,
  outputTokens: m.outputTokens,
  cacheReadInputTokens: m.cacheReadInputTokens,
  cacheCreationInputTokens: m.cacheCreationInputTokens,
});
const strip = ({ type, requestId, message, attachment, modelUsage }) => ({
  type,
  requestId,
  message: message && {
    id: message.id,
    model: message.model,
    usage: usageOf(message.usage),
  },
  attachment: attachment && {
    source: attachment.source,
    came: {
      requestId: attachment.came.requestId,
      usage: usageOf(attachment.came.usage),
    },
  },
  modelUsage:
    modelUsage &&
    Object.fromEntries(
      Object.entries(modelUsage).map(([name, m]) => [name, modelOf(m)]),
    ),
});
const KEPT = {
  [`${CLEANUP}.jsonl`]: [51, 79, 80, 87, 88, 89, 97],
  [`${ITEM}.jsonl`]: [10, 59, 85, 86, 102, 103, 104, 105, 741],
  [`${SUB}/agent-ab35e8ef3ac7a78e6.jsonl`]: [
    15, 16, 25, 26, 32, 33, 41, 42, 48, 49,
  ],
  [`${SUB}/model-calls/calls.jsonl.record`]: [2, 5],
};
for (const [file, numbers] of Object.entries(KEPT)) {
  const lines = readFileSync(join(from, file), 'utf8').split('\n');
  const kept = numbers.map((n) => JSON.stringify(strip(JSON.parse(lines[n - 1]))));
  mkdirSync(dirname(join(to, file)), { recursive: true });
  writeFileSync(join(to, file), `${kept.join('\n')}\n`);
}
```

Run it, then the leak check, from the root:

```sh
node <temp directory>/extract.mjs "<toy transcripts>" docs/probes/F-021/transcripts
grep -rnE '/Users|~|content|cwd|text' docs/probes/F-021/transcripts
```

The `grep` must print nothing and exit 1. Then read the four files once: 28 lines, with only ids, model names, types and counts.

**Step 1, the tests.** Write `test/meter.test.ts`, whole:

```ts
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendEvent } from '../src/journal.ts';
import { spendOf } from '../src/meter.ts';
import { recordEvent } from '../src/recorder.ts';

const RECORD = join(import.meta.dirname, '..', 'docs', 'probes', 'F-021');
const TOY = '~/workspace/perso/craftory-toy';
const OTHER = '/work/other';
const BUILD_ID = 'f030e2dc-c80a-4272-ba69-f551b3bfc706';
const CLEANUP_ID = 'abf6f358-ed4a-40f5-834b-338d0704414b';
const FIRST_LAUNCH = {
  kind: 'launch',
  path: OTHER,
  item: 'T-001',
  name: 'other-T-001-1',
  prompt: '/craft:run T-001',
  flags: [],
  approvals: {},
  stateDir: '/runs/run-1',
} as const;
const FIRST_SESSION = {
  kind: 'session',
  path: OTHER,
  name: 'other-T-001-1',
  shortId: 'abf6f358',
  fullId: CLEANUP_ID,
} as const;

// Added by hand, one number for each billed turn: input, output, cache read and cache creation.
//   cleanup      46,346 + 56,509 + 56,987, written on 1, 2 and 3 lines
//   main thread  74,492 + 85,880 + 91,060, written on 1, 2 and 4 lines
//   sub-agent    8,609 + 14,225 + 14,740 + 15,512 + 16,106, each written on 2 lines
//   compaction   129,421
const CLEANUP_TOKENS = 159_842;
const CLEANUP_FIRST_TURN = 46_346;
const MAIN_THREAD_TOKENS = 251_432;
const BUILD_TOKENS = 450_045;
const CLEANUP_ROW = {
  kind: 'cleanup',
  item: 'T-004',
  name: 'craftory-toy-cleanup-T-004-3',
  tokens: CLEANUP_TOKENS,
};
const BUILD_ROW = {
  kind: 'launch',
  item: 'T-004',
  name: 'craftory-toy-T-004-2',
  tokens: BUILD_TOKENS,
};
const UNREAD_ROWS = [
  { kind: 'launch', item: 'T-005', name: 'craftory-toy-T-005-4' },
  { kind: 'launch', item: 'T-006', name: 'craftory-toy-T-006-5' },
].map((row) => ({ ...row, tokens: undefined }));

const recorded = (fullId: string): string =>
  join(RECORD, 'transcripts', `${fullId}.jsonl`);
const CLEANUP_LINES = readFileSync(recorded(CLEANUP_ID), 'utf8').split('\n');
const HALF_LINE = CLEANUP_LINES[1]?.slice(0, 100);
const TORN_TRANSCRIPT = `${CLEANUP_LINES[0]}\n${HALF_LINE}`;

describe('meter', () => {
  let home: string;
  let journal: string;

  const recordTranscript = (fullId: string, path: string): void =>
    recordEvent(
      home,
      JSON.stringify({ session_id: fullId, transcript_path: path }),
    );

  const writeTranscript = (content: string): void => {
    const path = join(home, 'transcript.jsonl');
    writeFileSync(path, content);
    recordTranscript(CLEANUP_ID, path);
  };

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
    journal = join(home, 'journal');
    copyFileSync(join(RECORD, 'journal.jsonl'), journal);
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('Given a cleanup whose turns span several lines, When the spend is read, Then its row counts each turn once', () => {
    // Arrange
    const sut = spendOf;
    recordTranscript(CLEANUP_ID, recorded(CLEANUP_ID));

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual(CLEANUP_ROW);
  });

  it('Given a session that ended, When the spend is read, Then its tokens are the total Claude Code wrote at its end', () => {
    // Arrange
    const sut = spendOf;
    recordTranscript(CLEANUP_ID, recorded(CLEANUP_ID));
    const { modelUsage } = JSON.parse(CLEANUP_LINES.at(-2) ?? '');
    const counts: readonly number[] = Object.values(modelUsage).flatMap(
      (usage) => Object.values(usage as Record<string, number>),
    );

    // Act
    const result = sut(home, TOY);

    // Assert
    const row = result.find(({ kind }) => kind === 'cleanup');
    expect(row?.tokens).toBe(counts.reduce((sum, count) => sum + count, 0));
  });

  it('Given a session with no sub-agent, When the spend is read, Then its row counts its main thread', () => {
    // Arrange
    const sut = spendOf;
    const path = join(home, 'transcript.jsonl');
    copyFileSync(recorded(BUILD_ID), path);
    recordTranscript(BUILD_ID, path);

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual({
      ...BUILD_ROW,
      tokens: MAIN_THREAD_TOKENS,
    });
  });

  it('Given a transcript with no billed turn yet, When the spend is read, Then its tokens are zero', () => {
    // Arrange
    const sut = spendOf;
    writeTranscript('{"type":"user","message":{}}\n');

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual({ ...CLEANUP_ROW, tokens: 0 });
  });

  it('Given no recorded event, When the spend is read, Then the tokens of each session are undefined, not zero', () => {
    // Arrange
    const sut = spendOf;

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toEqual([
      { ...BUILD_ROW, tokens: undefined },
      { ...CLEANUP_ROW, tokens: undefined },
      ...UNREAD_ROWS,
    ]);
  });

  it('Given two launches of one name and one session in another project, When the spend of that project is read, Then there is one row, of that project', () => {
    // Arrange
    const sut = spendOf;
    for (const line of [FIRST_LAUNCH, FIRST_LAUNCH, FIRST_SESSION])
      appendEvent(journal, line);
    recordTranscript(CLEANUP_ID, recorded(CLEANUP_ID));

    // Act
    const result = sut(home, OTHER);

    // Assert
    expect(result).toEqual([
      {
        kind: 'launch',
        item: 'T-001',
        name: 'other-T-001-1',
        tokens: CLEANUP_TOKENS,
      },
    ]);
  });

  it('Given a session with no launch, When the spend is read, Then it throws and names the session', () => {
    // Arrange
    const sut = spendOf;
    appendEvent(journal, FIRST_SESSION);

    // Act / Assert
    expect(() => sut(home, OTHER)).toThrow(
      new Error('no launch line for other-T-001-1'),
    );
  });

  it('Given a build resumed twice, with a sub-agent and a compaction, When the spend is read, Then each session has one row, in order, and the build counts them all', () => {
    // Arrange
    const sut = spendOf;
    recordTranscript(BUILD_ID, recorded(BUILD_ID));
    recordTranscript(CLEANUP_ID, recorded(CLEANUP_ID));

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toEqual([BUILD_ROW, CLEANUP_ROW, ...UNREAD_ROWS]);
  });

  it('Given a transcript that is gone, When the spend is read, Then its tokens are undefined, not zero', () => {
    // Arrange
    const sut = spendOf;
    recordTranscript(CLEANUP_ID, join(home, 'gone.jsonl'));

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual({ ...CLEANUP_ROW, tokens: undefined });
  });

  it('Given a transcript whose last line is half written, When the spend is read, Then the lines before it are counted', () => {
    // Arrange
    const sut = spendOf;
    writeTranscript(TORN_TRANSCRIPT);

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual({
      ...CLEANUP_ROW,
      tokens: CLEANUP_FIRST_TURN,
    });
  });

  it('Given a transcript with a broken line that is ended, When the spend is read, Then it throws', () => {
    // Arrange
    const sut = spendOf;
    writeTranscript(`${TORN_TRANSCRIPT}\n`);

    // Act / Assert
    expect(() => sut(home, TOY)).toThrow(SyntaxError);
  });
});
```

**Cycle 1, one row per session, each turn once.** RED: the file does not load, `Cannot find module '../src/meter.ts'`. Nothing reads the spend.
8 of its 11 tests are for this cycle:

- a cleanup whose turns span several lines: 159,842
- a session that ended: the total of its `cost-state`
- a session with no sub-agent: 251,432
- a transcript with no billed turn yet: 0
- no recorded event: four rows, all `undefined`
- two launches of one name and one session in another project: one row
- a session with no launch: throws
- a transcript with a broken line that is ended: throws

GREEN: export `isOpening`, and write `src/meter.ts`:

```ts
import { readFileSync } from 'node:fs';
import { isOpening, linesOf } from './hand-off.ts';
import { transcriptOf } from './recorder.ts';

type Usage = {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_read_input_tokens: number;
  readonly cache_creation_input_tokens: number;
};

type Billed = {
  readonly requestId?: string | undefined;
  readonly usage?: Usage | undefined;
};

type Entry = {
  readonly requestId?: string;
  readonly message?: Pick<Billed, 'usage'>;
};

export type SessionSpend = {
  readonly kind: 'launch' | 'cleanup';
  readonly item: string;
  readonly name: string;
  // Undefined when there is no transcript to read: that is not zero.
  readonly tokens: number | undefined;
};

const LINE_END = '\n';

const tokensIn = (usage: Usage): number =>
  usage.input_tokens +
  usage.output_tokens +
  usage.cache_read_input_tokens +
  usage.cache_creation_input_tokens;

const entriesOf = (file: string): readonly Entry[] =>
  readFileSync(file, 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map((line): Entry => JSON.parse(line));

const callOf = ({ requestId, message }: Entry): Billed => ({
  requestId,
  usage: message?.usage,
});

// One billed turn spans several lines, each with the usage of the whole turn.
const tokensOf = (transcript: string): number => {
  const turns = new Map(
    entriesOf(transcript)
      .map(callOf)
      .flatMap(({ requestId, usage }) =>
        usage === undefined ? [] : [[requestId, tokensIn(usage)]],
      ),
  );
  return [...turns.values()].reduce((sum, tokens) => sum + tokens, 0);
};

const tokensIfAny = (transcript: string | undefined): number | undefined =>
  transcript === undefined ? undefined : tokensOf(transcript);

// A little under what Claude Code bills: 1.8 % on 21 sessions, 20.8 % on the worst one.
// Some calls are in no file, and the true total is written only when a session stops.
export const spendOf = (
  home: string,
  path: string,
): readonly SessionSpend[] => {
  const lines = linesOf(home, path);
  const openings = lines.filter(isOpening);
  return lines
    .filter((line) => line.kind === 'session')
    .map(({ name, fullId }) => {
      const opening = openings.find((line) => line.name === name);
      if (opening === undefined) throw new Error(`no launch line for ${name}`);
      const tokens = tokensIfAny(transcriptOf(home, fullId));
      return { kind: opening.kind, item: opening.item, name, tokens };
    });
};
```

3 tests still fail, one for each cycle below.

**Cycle 2, sub-agents and compaction.** RED: "Given a build resumed twice, with a sub-agent and a compaction". The build has 251,432 in place of 450,045:
only the main file is read.

GREEN: import `globSync` from `node:fs` and `join` from `node:path`, then

```ts
// in Entry
  // The call that compacts a context has no message.
  readonly attachment?: { readonly came?: Billed };

const TRANSCRIPT_END = '.jsonl';
const SUB_AGENT_FILES = 'subagents/**/*.jsonl*';

// in place of callOf
const callOf = ({ requestId, message, attachment }: Entry): Billed =>
  attachment?.came ?? { requestId, usage: message?.usage };

const filesOf = (transcript: string): readonly string[] => {
  const directory = transcript.slice(0, -TRANSCRIPT_END.length);
  const subAgents = globSync(SUB_AGENT_FILES, { cwd: directory });
  return [transcript, ...subAgents.map((file) => join(directory, file))];
};

// in tokensOf, in place of entriesOf(transcript)
    filesOf(transcript)
      .flatMap(entriesOf)
```

**Cycle 3, a transcript that is gone.** RED: "Given a transcript that is gone". The query throws `ENOENT`: `readFileSync` opens a missing file.

GREEN: import `existsSync`, then

```ts
// Claude Code writes a transcript after the first event, and removes an old one.
const tokensIfAny = (transcript: string | undefined): number | undefined =>
  transcript === undefined || !existsSync(transcript)
    ? undefined
    : tokensOf(transcript);
```

**Cycle 4, a half-written last line.** RED: "Given a transcript whose last line is half written". The query throws `SyntaxError: Unterminated string in JSON`:
the filter keeps the half line.

GREEN, in `entriesOf`: `.slice(0, -1)` in place of `.filter((line) => line !== '')`, and this comment above the function:

```ts
// What follows the last line end is a line that the session still writes.
```

GUARD: "Given a transcript with a broken line that is ended". It passes since cycle 1: `JSON.parse` throws on it. It holds that the slice hides only the last line.

REFACTOR: none. The four cycles give this order in the file: types, constants, `tokensIn`, `entriesOf`, `callOf`, `filesOf`, `tokensOf`, `tokensIfAny`, `spendOf`.

What each test kills:

| Broken code | Seen failing |
|---|---|
| One of the four counts left out of `tokensIn` | 6 tests, for each of the four |
| Each line counted, with no `requestId` | 5 tests |
| The glob with no `**`, with no last `*`, or with only the records | The build of 450,045 |
| No `slice(0, -1)` | 7 tests |
| 0 in place of `undefined` | 3 tests |
| The kind or the item of another launch line | 7 tests |

**Step 2, the check on the real files.** Once, after cycle 4. Nothing of it is committed. Write both scripts in the temp directory outside the repository.

`real.ts` gives the 21 real transcripts to `spendOf`, in a temp home:

```ts
import { appendFileSync, globSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';

const [from = '', meter = ''] = argv.slice(2);
const { spendOf } = await import(pathToFileURL(resolve(meter)).href);
const home = mkdtempSync(join(tmpdir(), 'craftory-real-'));
const path = '/toy';
const add = (file: string, line: object): void =>
  appendFileSync(join(home, file), `${JSON.stringify(line)}\n`);
for (const file of globSync('*.jsonl', { cwd: from }).toSorted()) {
  const name = file.slice(0, -'.jsonl'.length);
  add('journal', { kind: 'launch', path, item: name, name });
  add('journal', { kind: 'session', path, name, fullId: name });
  add('events', { payload: { session_id: name, transcript_path: join(from, file) } });
}
let total = 0;
for (const { name, tokens } of spendOf(home, path)) {
  total += tokens;
  console.log(name, tokens);
}
console.log('total', total);
```

`count.py` counts them again, with no code of craftory:

```python
import json, os, sys
KINDS = ('input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens')
root = sys.argv[1]
total = 0
for main in sorted(f for f in os.listdir(root) if f.endswith('.jsonl')):
    name = main[:-6]
    files = [os.path.join(root, main)]
    for base, _, names in os.walk(os.path.join(root, name, 'subagents')):
        files += [os.path.join(base, f) for f in names if not f.endswith('.meta.json')]
    turns = {}
    for file in files:
        for line in open(file, encoding='utf8'):
            entry = json.loads(line)
            call = (entry.get('attachment') or {}).get('came') or {}
            usage = call.get('usage') or (entry.get('message') or {}).get('usage')
            if usage:
                turns[call.get('requestId') or entry.get('requestId')] = sum(usage[k] for k in KINDS)
    print(name, sum(turns.values()))
    total += sum(turns.values())
print('total', total)
```

```sh
node <temp directory>/real.ts "<toy transcripts>" src/meter.ts > <temp directory>/meter.txt
python3 -I <temp directory>/count.py "<toy transcripts>" > <temp directory>/count.txt
diff <temp directory>/meter.txt <temp directory>/count.txt
```

- `diff` prints nothing. The last line of both is `total 57754364`, on 21 sessions. A new toy session changes the total, never the `diff`.
- Then break the reader on purpose: copy `src` to the temp directory, write `[[Symbol(), tokensIn(usage)]]` in place of `[[requestId, tokensIn(usage)]]`
  in the copy, and give that meter.ts to `real.ts`. `diff` must now print differences, with `total 102931683`. If it prints none, the check proves nothing.
- Report the two totals and the number of sessions. No path.

### Gate

```sh
npx tsc --noEmit && npx biome check && npx vitest run test/meter.test.ts test/recorder.test.ts test/hand-off.test.ts
```

Then `npm test` once, in the background: 1708 tests pass.

### Commit

`feat: read what each session spent from its transcripts`
