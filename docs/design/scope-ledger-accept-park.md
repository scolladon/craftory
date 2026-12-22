# Design — scope-ledger-accept-park

> Brief: F-010 (BKL-4). `accept` and `park` record the owner's word on a backlog item. An unticked
> item is accepted, parked or proposed. Only an open item may be scheduled.
> Status: self-reviewed ×2

## Context

- **What exists.** `readItems(text)` gives the items of a backlog text. `projectAt(home, directory)`
  gives the project registered at the current directory; `itemFrom(args)` takes exactly one item.
  `appendEvent(journal, transition)` stamps and appends one line; `readJournalSoFar(journal)` gives
  the events, or none when the file is absent. Nothing records what the owner accepted.
- **The live case.** `BACKLOG.md` has 60 items, 49 of them unticked. M5 to M12 are among the 49 and
  look open: no dependency, no size.
- **Rules that bind it.** D-1 (smallest code), D-2 (a command returns nothing), R-002 (flat `src`),
  R-010 (no fold until an item derives a value from the journal: this one does), R-013 (a `kind` on
  each event), R-020 (one journal for all projects), R-072 (the project at the current directory).
- **The scheduler does not exist** (F-011). This item gives it one query, the open items.

## Requirements

1. R1. `craftory accept <item>` and `craftory park <item>` each add one event to the journal, with
   the project and the item. They print nothing.
2. R2. An unticked item is `accepted` or `parked` by the last order on it, else `proposed`.
3. R3. The open items are the accepted, unticked ones, in the order of the file.
4. R4. An order given for one project changes nothing in another.
5. R5. An order given while an item builds changes nothing for that run: its status is still
   journaled, and a second `start` is still refused.

## Design

The design below assumes the recommended option of each candidate (C1 to C6).

```
~/toy $ craftory accept T-001        ~/.craftory/journal
~/toy $ craftory accept T-002        {"kind":"accept","path":"<toy>","item":"T-001","at":…}
~/toy $ craftory park T-002     ──►  {"kind":"accept","path":"<toy>","item":"T-002","at":…}
                                     {"kind":"park","path":"<toy>","item":"T-002","at":…}

backlog            last order       standing      open
- [ ] **T-001**    accept           accepted      yes
- [ ] **T-002**    park             parked        no
- [ ] **M5**       none             proposed      no
- [x] **T-000**    accept           (ticked)      no
```

### What an order does

| Case | Result |
|---|---|
| `park` after `accept` | parked |
| `accept` after `park` | accepted |
| The same order twice | Two events, the same standing |
| An id the backlog does not hold | Journaled. It gives no open item, since the open items are taken from the backlog. If the id is added later, the order holds for it |
| A ticked id | Journaled. The item is not open |
| No item, or two | The usage is thrown, nothing is journaled |
| A directory with no registered project | `no project is registered at <dir>`, nothing is journaled |
| `park` on the item that builds | The run goes on |
| One directory registered under two names | Both names share the orders |

### `src/journal.ts`

`Transition` gains one member:

```ts
  | {
      readonly kind: 'accept' | 'park';
      readonly path: string; // the path of the registered project
      readonly item: string;
    };
```

### `src/scope.ts` (new)

```ts
export type Standing = 'accepted' | 'parked' | 'proposed';

export const standingOf = (
  events: readonly JournalEvent[],
  path: string,
  id: string,
): Standing => {
  const order = events.findLast(
    (event) =>
      (event.kind === 'accept' || event.kind === 'park') &&
      event.path === path &&
      event.item === id,
  );
  if (order?.kind === 'accept') return 'accepted';
  if (order?.kind === 'park') return 'parked';
  return 'proposed';
};

export const openItems = (
  events: readonly JournalEvent[],
  path: string,
  items: readonly Item[],
): readonly Item[] =>
  items.filter(
    ({ done, id }) => !done && standingOf(events, path, id) === 'accepted',
  );
```

Two pure queries. `standingOf` is about the orders only; it does not know the checkbox. F-011 calls
`openItems` with `readJournalSoFar` and `readItems`. Until then only tests call it.

`open` in the PRD also excludes craftory's other states (running, blocked, awaiting merge). None is
recorded yet, so an accepted item whose PR waits for a merge is still in this list. The item that
adds a state takes it out.

### `src/cli.ts`

```ts
  if (command === 'accept' || command === 'park') {
    const item = itemFrom(args);
    const { path } = projectAt(home, directory);
    return appendEvent(journalPath(home), { kind: command, path, item });
  }
```

`USAGE` gains `craftory accept <item>` and `craftory park <item>`, above `craftory backlog lint`: a
test pins that line as the last one.

### `src/start.ts`: an order must not end a run

`openRun` says that an item builds when the **last line** of the journal is a `session` (R-064).
`start` waits in the foreground for the whole build, so an order comes from another terminal, after
that line.

```
journal: launch  session  accept          the item still builds
today:   last line = accept   ──► "nothing builds"
           ├ the status is written: recordEnd returns, no status event, no run event, exit 0
           └ a second start: launched beside the first
fixed:   last of session|status = session ──► "an item builds"
```

The smallest fix is one expression:

```ts
-  const last = events.at(-1);
+  const last = events.findLast(
+    (event) => event.kind === 'session' || event.kind === 'status',
+  );
```

It gives the same answer as today on each journal `start` writes:

| Journal ends with | Today | Fixed |
|---|---|---|
| `launch` (refused) | not building | not building |
| `launch session` | building | building |
| `launch session status`, with or without `run` | not building | not building |
| `… status run launch` (refused) | not building | not building |
| `launch session accept` | **not building** | building |

No other reader depends on the last line. `nextSequence` in `src/session-host.ts` counts the
`session` events. `src/craft.ts` only appends; `recordRunId` reads the hook events, a separate file.
A `run` event still belongs to the last `session` above it (R-058), with an order between them or not.

### Proved in a throwaway copy

The code above was built there. Type check and lint pass.

| Probe | Without the fix | With the fix |
|---|---|---|
| `accept` while an item builds, then the status is written | journal stays `launch session accept` | `launch session accept status run` |
| `park` while an item builds, then a second `start` | a second session is launched | `an item is building` |
| The existing tests | pass | pass |

On this repository's `BACKLOG.md`, with F-011 accepted, F-012 accepted then parked, F-013 parked then
accepted twice, the ticked F-009 and the unknown F-999 accepted, and M5 accepted for another path: the
open items are F-011 and F-013, and M5 is proposed.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Where the ledger lives | (a) `accept` and `park` events in the journal; the ledger is derived from them · (b) A file in the home, plus the two events | (a) | The evidence asks for the events anyway, so (b) stores the same fact twice and the two can differ. An append from two terminals keeps both orders; a file rewritten whole can lose one. The cost: each query reads the whole journal, as each launch does today |
| C2 | How an order names its project | (a) The project's `path` · (b) The project's `name` · (c) Both, read by path | (a) | **Re-opens R-069** for its words "no journal event holds a project"; its refusal, a field on launch or session, stands. The CLI picks the project by path. The default name is the directory's: with (b), a second `api` directory replaces the first record and inherits its accepted ids, so an item nobody accepted is open. With (a), a moved checkout loses its orders and all its items are proposed: nothing is built by mistake. (b) reads better and matches the session names |
| C3 | An unknown or a ticked id | (a) Taken as is · (b) Refused, after a fetch of the default branch | (a) | D-1. Neither can make a wrong item open. (b) costs a fetch (1.6 s, measured for F-009), fails with no network, and refuses an item whose PR is not merged yet. The cost of (a): a typo is silent. `park F-10` for F-010 leaves an accepted F-010 open, and no command shows the ledger before `status` (M4) |
| C4 | Ids per call | (a) One · (b) One or more, one event each | (a) | `itemFrom` exists. The event holds one id either way, so (b) can come later with no change of format. The cost: a shell loop to accept the 40 or so items of this backlog |
| C5 | How `openRun` ignores an order | (a) The last `session` or `status` event decides · (b) The last event that is neither `accept` nor `park` decides · (c) An order is refused while an item builds | (a) | **Re-opens R-064** for its words "the last line of the journal". (b) breaks again with the next kind of event. (c) blocks the owner for the length of a build |
| C6 | `start <item>` on an item that is not open | (a) Allowed, as today · (b) Refused | (a) | The owner names the item by hand; nothing schedules it. (b) adds a fetch to `start` and asks for an `accept` before each one. F-011 is what elects, from the open items only |

## Test strategy

Vitest, Given/When/Then, `sut`, no network.

- **`test/scope.test.ts`** (new), pure, on event literals and `readItems` of a short text:
  - no order: proposed, and not in the open items;
  - accepted: open; parked: not open;
  - park after accept, accept after park, accept twice;
  - accepted and ticked: not open; accepted and not in the backlog: not open;
  - an order for another path, and one for another item, change nothing;
  - two open items come in the order of the file, not of the orders;
  - this repository's `BACKLOG.md` with no order: M5 is proposed, and no item is open.
- **`test/cli.test.ts`**:
  - `init`, `accept T-001`, `park T-001`: the journal holds the two events, with the checkout's path;
  - `accept` and `park` with no item and with two throw the usage: four rows in the existing table;
  - `accept` in a directory that is not registered throws, and no journal exists.
- **`test/start.test.ts`**, both red without the fix:
  - an order lands while an item builds, then the status is written: `launch session accept status run`;
  - an order lands while an item builds, then a second `start`: it throws, nothing is launched.
- **`test/journal.test.ts`**: nothing to add. The line format is pinned there, and the CLI test reads
  the new events back.
- **Property lens.** Not added: no parser and no round trip.

Code context: `test/start.test.ts` has `run`, `kinds()`, `nextPoll()`, `endTurn` and `writeStatus`;
`test/cli.test.ts` has `invoke(...args)`, `home` and `checkout`.

## Out of scope

- The election, dependencies and prompts: F-011.
- The owner's confirmation of `accept`, and keeping a session from giving one: F-026.
- The origin of an order (ORD-4): F-014. Until then each order comes from the CLI.
- A list of the proposed or accepted items: no command needs it before `status` (M4).
- `skip`, `retry`, `pause`, and every state after `open`.
