# PRD — craftory

| | |
|---|---|
| **Status** | Draft v0.5 (three review rounds folded; the fixes of round 3, and the changes that follow the rulings of 2026-12-19, are not reviewed) |
| **Owner** | scolladon |
| **Date** | 2026-12-19 |
| **Depends on** | Claude Code CLI (2.1.353 installed; the evidence was measured on 2.1.301 to 2.1.347) · craft with the driver contract and `YIELDED` |

## 1. Summary

craftory keeps a project's build going until its backlog is done.

It starts one Claude Code background session, gives it a prompt, watches it, reads what it
leaves behind, and starts the next one. The sessions do the engineering, with craft or with a
plain prompt. The owner answers questions and gives orders, from a phone.

craftory's own process makes no model call.

```mermaid
flowchart LR
  O([owner]) -- answers, orders --> CH{{Remote Control}}
  CH <--> S
  subgraph C [craftory, no model call]
    SCH[scheduler] --> L[launcher] --> W[watcher] --> H[hand-off reader] --> SCH
  end
  L -- "prompt built by craftory" --> S["background session<br/>/craft:run or plain prompt"]
  S -- "status · election · run id" --> H
  S -- "commits · PR · backlog tick" --> R[(repository)]
  SCH -- "reads backlog" --> R
```

| Step | Today | With craftory |
|---|---|---|
| A run ends | read the elected prompt, open a session, paste it | reads the election, builds the prompt, starts the session |
| A run stops at a phase boundary | open a session, type `/craft:run --join <id>` | reads the run id, starts the joining session |
| A session asks | be at the terminal | phone push |
| A session dies | notice it, resume by hand | waits for the supervisor, resumes only a stopped session |
| The machine reboots | everything is gone | restarts itself, resumes the build |
| The backlog grows | read it, pick, hope it ends | builds accepted items; follow-ups wait for a yes, unless the project is set to `accept=always` |

## 2. Evidence base

Every fact below was measured before this PRD. Sources:

- `craft` — the repository at `../craft`.
- `spike-1` — `../craft-unattended-backlog-driver-spike/spike/backlog-driver/REPORT.md`, 2026-10-16.
- `spike-2` — `../craft-autonomy-ask-relay-spike/spike/autonomy/REPORT.md` and its `evidence/` folder, 2026-12-08.
- `docs` — the Claude Code documentation, read on 2026-12-19.
- `notes` — the owner's run notes, by date.

| # | Fact | Source |
|---|---|---|
| E1 | An outside driver ran five real craft items to a merged PR. It spent 0 model tokens. Hand-off took 13 s; a status file was seen in 1 to 3 s. | spike-1, PRs #67–#71 |
| E2 | 41 of 45 past runs stopped at least once for a person; 28 of them only before implementation. 108 of 147 asks were judgment calls no pre-approval covers. | spike-1 |
| E3 | The person is the long pole. Machine time was 47 and 62 min; the waits for an answer were 32 min and 19.6 h. | spike-1 |
| E4 | `Stop` is not idle: 14 of 16 `Stop` events fired mid-run, while a sub-agent worked. | spike-1 |
| E5 | Resuming a live background session starts a copy: two orchestrators on one worktree. | spike-1; docs, agent view |
| E6 | The supervisor restarted a killed session on the same id in 11 s. Nothing restarts a session after a reboot. | spike-1; docs, agent view |
| E7 | craft writes `status`, `next.md`, `next.prompt` and `resume.prompt` in a directory the driver names. | craft `docs/contributing/specs/driver.md` |
| E8 | craft cuts a run before `implementation`, `review` and `validation`: `--boundaries continue\|compact\|split`. `compact` needs a Claude Code mod and a context of 120k tokens or more. | craft `docs/guides/customizing.md` |
| E9 | craft relays a background session's questions to Slack. It does not relay permission prompts. One real run was relayed and driven from start to finish. | craft `docs/guides/ask-relay.md`; notes 2026-12-15, PR #113 |
| E10 | A question in a `--bg` session with Remote Control was answered from the phone. Remote Control forwards questions and permission prompts, pushes for them, and needs a subscription login. | spike-2 Q1.5 (CLI 2.1.337); docs, remote control |
| E11 | The orchestrator is 72 to 77 % of a run's tokens. A replay of three runs gives 37.9M as run, 22.3M with a session per phase, about 20M with compaction at three boundaries, 19.1M with a 200k auto-compact window alone. Modelled, never measured. | spike-1; notes 2026-12-15 |
| E12 | A session that launches other sessions hides their cost: the cap saw 124k of 366k. | spike-2 Q3 |
| E13 | Estimates miss. One run was estimated at 18M and stopped by its cap at 31.03M. A 60 s cap poll let spend pass the cap by 1.03M. | notes 2026-12-11, PR #108 |
| E14 | A finished run left four orphan processes that still held its state directory. | notes 2026-12-15, PR #113 |
| E15 | A run published a co-author trailer in a commit and a "Generated with" line in a PR body. | notes 2026-12-10 |
| E16 | A run filed a follow-up about a file it had itself edited, against a "fold, don't file" brief. | spike-1, PR #71 |
| E17 | craft reads run flags anywhere in its input. It strips only `--policy` from an election. A join keeps `--policy` and drops every other flag. | craft `skills/run/SKILL.md:27-36`; `specs/driver.md`, Strip rule |
| E18 | craft names a run by a topic slug and refuses a second run under a run id that is still open. | craft `skills/run/SKILL.md:173`, `:215` |
| E19 | A stopped session resumed by its full id with a prompt goes on under the same id, with its launch settings. Any resume of a live session starts a copy, without them: no guard, no recorder, no state directory. `claude stop` returns, and the listing can drop the `pid`, before the process has exited; until then a resume starts a copy. | spike-1, probe (c); PB3 (CLI 2.1.356) |
| E20 | A hook written to the repository's settings ran in the next fresh session and could answer its question. With user settings only it did not run. | spike-2 `evidence/Q1.6-self-answer.md` |
| E21 | The CLI's session listing printed nothing 7 times during two runs while the session was alive. | spike-1 |
| E22 | A 21 h wait outlived a closed lid and a network loss. Work pauses while the machine sleeps. | spike-2 |
| E23 | craft reads its input as a backlog id only when the manifest declares `backlog:`. With merge not approved it closes the run, then writes `BLOCKED integrate: not merged <pr-or-branch>`. | craft `skills/run/SKILL.md:162`, `:975` |
| E24 | With `push` not approved a craft run blocks. With `propose` not approved it opens no PR. | craft `docs/contributing/specs/policy.md:138`; `skills/propose/SKILL.md:27` |

What the evidence says about this product, before any requirement:

- **The election already exists.** craft names the next item (E7). craftory takes the item id
  from it and builds the prompt itself. Chaining runs needs no craft change.
- **"The owner only answers" does not mean fast.** Answers bound throughput (E3). craftory
  must reach the owner quickly. It cannot remove the wait.
- **A session per phase saves nothing over compaction in the model** (E11). Cuts buy cut
  points. craftory supports every cut and promises no cost win it has not measured.

## 3. Problem

- **P1 — The owner is the loop.** Every hand-off between runs and between sessions is a
  person reading a prompt and pasting it.
- **P2 — A build stops silently.** A dead session, a reboot or an unseen question stops
  everything (E3, E6). Nothing says so: the state is spread over sessions, state
  directories, Slack threads and run ledgers.
- **P3 — The drivers are spikes.** Both are learning-only branches, never merged, in bash
  and python, proven on one CLI version each. Their notifications failed on a real run
  (spike-1, entry 2 of the second queue).
- **P4 — A backlog does not finish by itself.** Runs file follow-ups (E16). Nobody guards
  the scope.

## 4. Goals and non-goals

### Goals

| # | Goal |
|---|---|
| G1 | **Continuity.** From `start` to `done` the owner types no hand-off. |
| G2 | **Every cut.** An item can run in one session, be compacted at phase boundaries, or be split into one session per block of phases. craftory advances all three. |
| G3 | **Engine neutral.** An item runs through `/craft:run` or through a plain prompt, behind one contract. |
| G4 | **A reachable owner.** A session's question or permission prompt reaches the owner on the phone. Claude Code's Remote Control carries it; craftory sends no message of its own (D11). |
| G5 | **It survives.** A killed session, a killed craftory, a reboot, a sleep, a network loss and a CLI listing gap do not end the build (E6, E21, E22). |
| G6 | **A cut policy.** Where sessions are cut follows written rules. A default changes only on measurement. |
| G7 | **Backlog and lifecycle.** craftory owns scheduling, scope and "done". |
| G8 | **Safe by construction.** Approvals belong to the owner and are held by craftory. A cap binds every session it starts, unless the owner set it to `infinite`. |
| G9 | **Visible.** One status view, one journal, a cost per item. |
| G10 | **No model call in the driver.** Launch, watch and hand-off cost no tokens. |

### Non-goals

- **No engineering.** craftory designs, writes and reviews nothing. Engines do.
- **No generic agent runtime.** Durable loops for any agent are another project (`loop`).
- **No team.** One owner, one machine, one Claude subscription.
- **No cloud sessions.** Sessions run on the owner's machine.
- **No Slack.** craftory has no Slack client and does not use craft's relay (D11). Orders go
  through Remote Control or the CLI.
- **No other agent CLI.** Claude Code only.
- **No web or desktop UI.** A CLI and the Claude app.
- **No answer on the owner's behalf.** craftory never answers a session's question.
- **No two items at once in a project.** One item at a time per project. Several projects
  can build in parallel.

## 5. Persona and scenarios

One persona: **the owner**. A solo developer who owns the repository and the Claude
subscription, and is often away from the desk.

| # | Scenario | Outcome |
|---|---|---|
| S1 | The owner runs `craftory start` in a repository that has a backlog. | Items are built one after another. |
| S2 | A session asks a design question while the owner is out. | The phone buzzes. The owner taps an answer. The run goes on. |
| S3 | A craft run stops before `review` in `split` mode. | A new session joins the run. The owner sees nothing. |
| S4 | The owner wants one more feature. | The owner types it into the console session on the phone. It waits as a proposed item, unless the project is set to `accept=always`. |
| S5 | The owner comes back after a night. | `craftory status` and `digest` show merged PRs, pending asks, spend and what is blocked. |
| S6 | The laptop reboots in the middle of an item. | After login the build resumes with no duplicate session. |
| S7 | A run goes over its cap. | The session is stopped within one poll. The owner is asked what to do. |
| S8 | The last accepted item is merged and no item is proposed. | The owner is told the project is done, with a digest. |

## 6. Mental model

| Term | Meaning |
|---|---|
| **Project** | One repository, its backlog, its policy and its channel. |
| **Item** | One backlog entry, sized so one run delivers it. |
| **Brief** | The text of an item in the backlog: its line and the lines under it. |
| **Unticked** | An item whose checkbox is not ticked on the default branch. |
| **Accepted / parked / proposed** | An unticked item is accepted when its id is in the scope ledger, parked when the owner refused it, proposed while the owner has not ruled; in a project set to `accept=always`, an item with no order is accepted. Only accepted items are built. |
| **Open** | An accepted, unticked item that is in none of craftory's other states. |
| **Size** | `S`, `M` or `L`, set when the item is written. It feeds estimates and the `auto` cut mode. |
| **Engine** | What does the work of an item: `craft` or `plain`. |
| **Protocol block** | A fixed text craftory adds to a plain item's prompt: how to report, what is approved, to tick the item in the PR. |
| **Run** | One attempt to deliver one item. One to many sessions. The engine gives it a run id. |
| **Session** | One Claude Code background session craftory started with one prompt. It has a short id (to stop it) and a full id (to resume it). |
| **Item session** | A session that works on an item. |
| **System session** | A session that delivers no item: the console, the filing of the inbox, a lifecycle stage. |
| **Console session** | The system session that takes the owner's orders in plain words. |
| **Supervisor** | Claude Code's background service. It runs background sessions and can restart one that died. |
| **Hand-off** | What a session leaves behind: a status, and what names the next step. |
| **State directory** | The directory craftory gives a run. The engine writes the hand-off there. It is the only craftory directory a session writes. |
| **Run record** | The engine's own log of a run. For craft: the run ledger in the git common directory. The plain engine has none. |
| **Block** | craft's groups of phases. A boundary sits before `implementation`, `review` and `validation`. |
| **Ask** | Any state where a session waits for the owner. |
| **Sandbox request** | A session asks to run a command outside its sandbox. |
| **Open dialog** | Any other prompt of the CLI that blocks a session, such as a login dialog. |
| **Channel** | How an ask reaches the owner: `remote-control`, the only one. |
| **Policy** | What is approved, the caps and the cut mode. Held by craftory, set by the owner. |
| **Guard** | A hook craftory puts in every session. It denies what is not approved. |
| **Event recorder** | A hook craftory puts in every session. It writes each hook event in the craftory home, where no session may write. |
| **Work timer** | The time an item's sessions spend working. It excludes the time spent waiting for the owner. |
| **VCS host** | Where the repository's PRs live (GitHub). |
| **Toy repository** | A throwaway repository with a remote, a test command and a small backlog. Its items are small real runs on a cheap model: they cost tokens. Unit tests use a stub `claude` and cost none. |

### Project lifecycle

```mermaid
flowchart LR
  D[define<br/>PRD] --> SL[slice<br/>backlog] --> B[build<br/>item loop] --> V[verify<br/>against the PRD] --> DONE([done])
  V -- "gaps, as new items" --> B
```

`build` comes first (M1 to M9). `define`, `slice` and `verify` are M10.

### Item states

```mermaid
stateDiagram-v2
  [*] --> proposed
  [*] --> open: accept=always
  proposed --> open: owner accepts
  proposed --> parked: owner parks
  open --> running: elected
  running --> asking: ask
  asking --> running: answer
  running --> done: FINISHED, verified
  running --> awaiting_merge: PR open, merge not approved
  awaiting_merge --> done: PR merged
  awaiting_merge --> blocked: PR closed
  running --> blocked: BLOCKED
  running --> capped: cap reached
  blocked --> running: retry
  capped --> running: cap raised, same run
  blocked --> skipped: owner skips
  capped --> skipped: owner skips
  open --> skipped: owner skips
  done --> [*]
  skipped --> [*]
```

A retry continues the run when the engine still has it open. It starts a fresh run when the
engine closed it (HND-7).

### The hand-off table

This table is the core of the product. Each row is one thing craftory can see. Rows are
traced like requirements.

| # | craftory sees | It means | craftory does |
|---|---|---|---|
| H1 | a `status` in the state directory before launch | a stale directory | refuses the launch |
| H2 | `status` reads `FINISHED <url>` | the item is delivered | verifies it with the VCS host, stops the session, marks the item done, elects, starts a fresh session |
| H3 | `status` reads `YIELDED <run-id> <phase>` | the run stopped at a `split` boundary | journals the hand-off, stops the session, waits until its process has exited, removes `status` and `resume.prompt`, starts a joining session in the same directory with the same state directory |
| H4 | `status` reads `BLOCKED integrate: not merged <pr>`, and `<pr>` is a PR of the project on the VCS host | the PR waits for a merge by hand | stops the session, marks the item `awaiting-merge`, tells the owner, watches the PR |
| H5 | `status` reads any other `BLOCKED <phase>: <reason>` | the run cannot go on | stops the session, marks the item blocked, tells the owner, applies `on-blocked` |
| H6 | `status` holds an unknown verb | a newer contract | stops the item, halts the project |
| H7 | no `status`, the session waits for input | an ask | journals it and shows it in `status`; the session itself carries it to the owner (ASK-3) |
| H8 | no `status`, the turn ended, the run record's last line is a `compact` boundary | a compaction is in flight | waits; when no crossing follows within the stall delay, continues the run once for that boundary, through HND-7: stop, exit, resume of the same session with a fixed message. A boundary still not crossed after that is told as the ask of H10 |
| H9 | no `status`, the turn ended, a background task is alive | the orchestrator waits on a sub-agent | waits |
| H10 | no `status`, the turn ended, nothing runs, no boundary pending | a question in prose, or a stall | raises an ask once the state has held for the prose delay; a plain session gets one reminder first |
| H11 | no `status`, the session is dead, craftory did not stop it | a crash | leaves it to the supervisor for the grace period, then resumes it once it stays stopped |
| H12 | no `status`, the session is stopped, craftory stopped it | a cap, an order or a safety stop | nothing, until the owner decides |
| H13 | no `status`, liveness unknown | a listing gap, or a session listed with no pid that has not ended | nothing |
| H14 | no `status`, the turn ended, the run record's last line is a `split` boundary | a yield whose status write failed | after the stall delay, once for that boundary: journals it and joins as H3 does, with the run id from the run record. That last line must open with the id craftory knows for the run; with any other id there is no boundary and the owner gets the ask of H10. A boundary still not crossed after the join is told as the ask of H10 |

```mermaid
sequenceDiagram
  participant O as owner
  participant C as craftory
  participant S1 as session 1
  participant S2 as session 2
  participant S3 as session 3
  C->>S1: /craft:run <policy> --boundaries split F-012
  S1-->>O: question (decisions)
  O-->>S1: answer
  S1->>C: YIELDED <run-id> implementation
  C->>S2: /craft:run --join <run-id> <policy>
  S2->>C: FINISHED <pr> + election F-013
  C->>S3: /craft:run <policy> --boundaries split F-013
```

### Engines

| | `craft` | `plain` |
|---|---|---|
| Launch prompt | `/craft:run <flags> <item id>` | the item's brief, plus the protocol block |
| Hand-off | craft's driver contract | `craftory report finished\|blocked\|yielded` |
| Cut mode | `--boundaries <mode>` | `continue`; the session may yield with a hand-off note |
| Approvals | `--policy` flags and the guard | the protocol block and the guard |
| Done-check | the PR is merged | the item's `done-check`: a merged PR, or a command that exits 0 |
| Backlog tick | craft, in the PR | the session, in its PR |
| Next item | craft's election, checked | craftory's own |
| Run record | the run ledger | none |

## 7. Functional requirements

Each requirement is one checkable statement. Ids are stable: the backlog traces to them.

### 7.1 Project — PRJ

- **PRJ-1** `craftory init` registers a repository as a project: name, path, backlog file,
  PRD file when there is one, default engine, craft config name when there is one, channel,
  policy. It changes no file of the
  repository; it prints the lines the owner must commit, if any.
- **PRJ-2** Policy and state live in the craftory home: outside every git work tree, with
  owner-only permissions. A session is given no path into it, and the guard denies a write
  there. A run's state directory sits apart from it. SAF-6 states the limit.
- **PRJ-3** Several projects can be registered. craftory builds one item at a time per
  project. Several projects can build in parallel.
- **PRJ-4** `craftory preflight` checks, and names the fix for each failure: the CLI version
  and its capability checks (SES-7), the git remote and the VCS host login, the engine
  enabled for the project with its driver contract, the manifest's `backlog:` key (BKL-1),
  the Node version, and the channel as the settings a session will load set it up (SAF-7).
  A channel with no route is a failure. Its fix is the file and the lines to change.
- **PRJ-5** A directory Claude Code does not trust is refused, with the command that
  trusts it.

### 7.2 Backlog — BKL

- **BKL-1** The backlog is one file of the repository in craft's `file` format. The
  repository's craft manifest declares it (`backlog: { source: file, ref: <file> }`), so
  craft resolves an item id, ticks it and elects (E23).
- **BKL-2** craftory reads the backlog with no model. Each item line carries a stable id, a
  checkbox and a title. Optional fields give dependencies, engine, size and done-check.
  `craftory backlog lint` checks the file and names each faulty line.
- **BKL-3** craftory reads the backlog from the default branch as the VCS host has it, after
  a fetch. It never reads it from a working tree a session may be editing.
- **BKL-4** A scope ledger in the craftory home lists the accepted ids. `accept` adds ids;
  `park` records a refusal. An item with no order is proposed; in a project set to
  `accept=always` it is accepted. Only open items are scheduled.
- **BKL-5** After each item craftory records the ids that appeared and the ids ticked.
  Under `accept=ask`, `craftory status` lists the proposed items; under `accept=always` there
  is no proposed item to list. The build of open items does not wait for them.

### 7.3 Scheduler — SCH

- **SCH-1** The next item is the engine's election when it is valid, else the first open
  item, top-down, whose dependencies are done.
- **SCH-2** An election is valid when `next.prompt` names exactly one backlog id, and that
  item is open and has no unmet dependency. An invalid election is ignored and journaled
  with the reason.
- **SCH-3** craftory builds every prompt it launches, from ids and its own policy. It never
  launches text a session wrote (E17).

  | Launch | Prompt | Where the id comes from |
  |---|---|---|
  | a craft item | `/craft:run`, one `--policy` flag per action, `--boundaries`, `--config`, the item id | SCH-1 |
  | a join | `/craft:run`, the `--policy` flags of the launch of the run, `--join <run-id>` | the `YIELDED` line; `resume.prompt` must name the same run, else the item is blocked |
  | a plain item | the item's brief and the protocol block | SCH-1 |
  | a continued run (HND-7) | a fixed text, plus the owner's own words when the owner gave some | — |
  | a cleanup (HND-7, HND-9) | a fixed text with the run id and the name of the state directory of the run to clean | the run key in the session's transcript (HND-8) |

  The engine's free text (`next.md`, the rest of `next.prompt`) is journaled and shown in
  the digest. It is not passed on.
- **SCH-4** A project that is not building is in one of five states. Each change of state
  is journaled and printed once, with its reason and what would end it, and `status` shows it.

  | State | Causes |
  |---|---|
  | `done` | every accepted item is `done` or `skipped`, and no item is proposed (and LIF-4, from M10) |
  | `stalled` | open items remain and none can run: a dependency is blocked or skipped |
  | `waiting` | a decision of the owner is pending: a blocked item under `on-blocked: ask`, or one that is all that is left under `next`, a capped item, an estimate to approve, a PR to merge, proposals to accept |
  | `paused` | the owner's `pause` |
  | `halted` | a safety stop: the guard copy changed, a capability check failed, an unknown status verb |
- **SCH-5** `on-blocked` is `ask` or `next`. `ask` waits for the owner's order: retry, skip, pause.
  `next` goes on with the next item that does not depend on the blocked one. The default is
  `ask`.

### 7.4 Session host — SES

- **SES-1** Each launch is one fresh background session in the project's main checkout.
  craftory's own settings are passed inline, on top of the ones the session loads by itself
  (SAF-7). They carry the state directory, the emptied `ANTHROPIC_API_KEY` (ASK-3), the event
  recorder and the guard.
- **SES-2** Each session has a name the owner can read in `claude agents` and in the Claude
  app: project, item or system purpose, sequence number. craftory records its short id and
  its full id.
- **SES-3** craftory acts as the hand-off table says. The absence of a `status` alone
  decides nothing: craftory then reads the recorded events, the CLI's session listing and,
  when the engine has one, the run record, read-only (E4, E21).
- **SES-4** Liveness is `alive`, `dead` or `unknown`. `unknown` starts no timer and no resume.
  A session listed with no pid is `dead` only when its state is an end: `done`, `failed` or
  `stopped`. With any other state it is `unknown`.
- **SES-5** craftory never resumes a session that is alive or that the supervisor may still
  restart (E5). After a crash it resumes only a session that stays stopped past the grace
  period (a setting, 90 s by default), by its full id, at most twice per item by default.
- **SES-6** craftory journals every stop it issues, with its cause. When an item ends it
  stops the session and checks that no process of that session is left (E14). It ends the
  ones it finds and journals them.
- **SES-7** craftory declares the CLI versions it was tested on and runs capability checks
  at preflight: background launch, the listing's fields, hook events in a background
  session, settings reaching the session and surviving a resume, the Remote Control flag. A
  failed check refuses to start. An untested version warns.

### 7.5 Hand-off — HND

- **HND-1** One status contract for every engine, with craft's grammar: `FINISHED <url>`,
  `BLOCKED <phase>: <reason>`, `YIELDED <run-id> <phase>`. A turn end or an idle session is
  never read as the end of a run. An unknown verb halts the project. A system session that
  cleans up delivers nothing, so it writes `FINISHED` with no URL.
- **HND-2** The craft adapter passes `CRAFT_DRIVER_STATE` through the settings env, never
  through an exported variable. It follows craft's driver spec for each verb, with one
  exception: it builds the join prompt itself (SCH-3).
- **HND-3** The plain adapter gives the session a command, `craftory report
  finished|blocked|yielded`, that writes the same files with the same atomicity. `yielded`
  takes a hand-off note; the next session's prompt points at that file. A plain session
  whose turn ends with no status gets one reminder (HND-7). A second such end is an ask to
  the owner, not the end of the run.
- **HND-4** `FINISHED` is checked before the item is marked done: the PR is merged, or the
  item's done-check passes. An open PR makes the item `awaiting-merge`. A closed PR or a
  failed done-check makes it `blocked`.
- **HND-5** A hand-off is idempotent. craftory journals it before it changes any file.
  Before it launches again it looks for the session by its name. On restart, a journaled
  hand-off that was not carried out is carried out first. craftory killed at any point of a
  hand-off neither starts two sessions nor loses the next step.
- **HND-6** craftory keeps the engine's rationale and every prompt it launched in its
  journal.
- **HND-7** A retry, a raised cap, a reminder and a stalled `compact` boundary (CUT-5)
  continue the same run. craftory removes the old `status` (a stalled boundary has none to
  remove), stops the session, waits until its process has exited, and resumes it by its
  full id with a message (E19). The resume of a stalled boundary does not count against the
  resume limit. A resume that answers another id started a copy: craftory
  stops it. It never starts a second run of an item whose run is open (E18).
  `retry --fresh` discards the old run first; the discard is done by a system session on
  the owner's order. When the engine already closed the run (H4), a retry is a fresh run in
  a new state directory, after a system session removed what the old run left.
- **HND-8** Each run gets a new, empty state directory, used only by that run's sessions.
  craftory records the run id the engine gave the run; for craft it reads the run key the
  engine prints in the session's transcript. A joining session prints that key with an older
  time: its run id is the one of `YIELDED`.
- **HND-9** An item that is `awaiting-merge` holds its PR. craftory watches the PR on the
  VCS host: merged makes the item done, closed makes it blocked. Once the PR is merged, a
  system session removes what the run left: its worktree and its branch.

### 7.6 Cut policy — CUT

This section is the answer to "split the work smartly": a fresh session per item (CUT-1),
items sized for one run (LIF-2), a mode per item picked by the owner (CUT-2) until `auto`
has data (CUT-8).

- **CUT-1** Every item starts in a fresh session.
- **CUT-2** Inside an item the mode is `continue`, `compact` or `split`: a project default
  and a per-item override, picked by the owner. The mode is fixed when the run starts.
- **CUT-3** The three modes are handled: `continue` and `compact` wait for a status; `split`
  follows `YIELDED` and joins.
- **CUT-4** The default mode is `continue`: one session per item. The owner ruled on
  2026-12-15 that it changes only after one real run per mode is measured (PB5). E11 models
  `continue` as the costliest, so M5 ends on PB5.
- **CUT-5** A `compact` boundary with no crossing in the run record after the stall delay
  is continued through HND-7. A `split` boundary with no crossing after the delay is joined
  (H14). Each boundary is continued or joined once. The delay runs from the recorded end of
  the turn. It is the entry `stall-delay=<minutes>` of `craftory policy` and of `--policy` at
  `init`, from 1 to 9999, 5 with none set. A change holds from the next `craftory start` and
  asks for no yes.
- **CUT-6** craftory records per item: mode, each boundary's outcome as the engine reports
  it, number of sessions, tokens of the main thread and of sub-agents, work time, owner
  wait. It also records the auto-compact window of each session. The record is one line of the
  journal, written when the item is done. An item done with no such line gets it at the next
  `craftory start`. craft removes its run record when it closes the run: craftory keeps it
  under a second name in the state directory of the run, and reads the outcomes there. The work
  time leaves out the owner's wait (ASK-7): the line holds the time of the attempts and the
  wait, and the command takes the wait out. `craftory cuts` compares the modes on finished
  items of the same size. It takes no argument and shows the project registered at the current
  directory. Inside a size, items are grouped by mode and window, each group with the median of
  its tokens. No figure mixes two sizes. An item with no size S, M or L is listed and not
  compared. A `compact` run with no compacted boundary is reported as not compacted. A run
  other than `continue` whose record was not kept is reported as not recorded, never as not
  compacted. Tokens that are missing are said to be not known, and their item is left out of
  the median.
- **CUT-7** A project setting gives the auto-compact window craftory passes to each session
  (E11). It is the entry `auto-compact-window=<tokens>` of `craftory policy` and of `--policy`
  at `init`, at least 100000. There is none by default, and then nothing is passed. Each
  session craftory launches gets it, a join included. A change holds from the next
  `craftory start` and asks for no yes.
- **CUT-8** An `auto` mode picks, for the item's size, the mode with the lowest median
  tokens per finished item. A mode with fewer than three finished items of that size is not
  picked. With no mode left, `auto` picks the project default. The pick and its numbers are
  shown in the status view. A per-item mode overrides it. The owner's per-item overrides on
  real items, from M5 on, produce the records.

### 7.7 Asks and channels — ASK

- **ASK-1** An ask is any of: a question (`AskUserQuestion`), a permission prompt, a sandbox
  request, an open dialog, a question in prose.
- **ASK-2** A question, a permission prompt, a sandbox request and a dialog are detected
  within 10 s. A question in prose is raised once its state has held for the prose delay
  (a setting, 60 s by default). Each ask is journaled with its kind.
- **ASK-3** Channel `remote-control`, the only one: sessions start with Remote Control on.
  The owner gets a phone push and answers in the Claude app. It needs a subscription login.
  A session on an API key has no channel: every launch empties `ANTHROPIC_API_KEY` in the
  session's settings, and preflight refuses a login other than claude.ai under those
  settings (PB11).
- **ASK-4** Withdrawn (D11): no Slack channel.
- **ASK-5** Withdrawn (D11): craftory routes nothing. The session's channel carries its asks.
- **ASK-6** craftory sends no message of its own (D11). A change of project state, a capped
  item, an estimate to approve and the proposed items are journaled, printed by `start` and
  shown by `craftory status`; the owner answers with a craftory command. craftory stores no
  push credential. The console session loads the owner's settings only
  (D9): no hook of the repository answers in it.
- **ASK-7** While an ask is pending the work timer is paused. The owner's wait is recorded
  on its own.
- **ASK-8** Withdrawn (D11): craftory sends no reminder.
- **ASK-9** craftory never answers a session's question.
- **ASK-10** Withdrawn (D11). A pending ask, whatever its kind, is shown by `status`.

### 7.8 Orders — ORD

- **ORD-1** The CLI takes these commands. Each arrives with the requirement it serves.

  | Command | Does | Arrives in |
  |---|---|---|
  | `init`, `start` | registers a project; starts the build, or resumes a paused one | M1 |
  | `accept`, `park`, `skip`, `retry`, `pause`, `backlog lint` | scope, item and project orders | M2 |
  | `preflight`, `policy` | checks; shows and sets approvals and caps | M3 |
  | `status` | the status view | M4 |
  | `cuts` | compares the cut modes | M5 |
  | `service install`, `service uninstall` | start at login | M6 |
  | `digest`, `add` | the digest; a new request | M7 |
  | `report` | a plain session's hand-off | M9 |
  | `define`, `slice`, `verify`, `done` | lifecycle stages; the owner's word that a project is done | M10 |
- **ORD-2** From `start` until `done`, craftory keeps one console session for the project: a
  system session with Remote Control on. The owner types an order in plain words; the
  session runs `status`, `digest`, `add`, `start`, `pause`, `skip`, `retry` or `park`. With
  no Remote Control, orders are given at the CLI.
- **ORD-3** `add "<text>"` stores the text in an inbox of the craftory home. When no item
  session runs, craftory starts a system session that files the inbox as backlog items by a
  PR. They are proposed until accepted; in a project set to `accept=always` they are
  accepted.
- **ORD-4** `pause` takes effect after the current session's hand-off, or at once with
  `--now`. Every order is journaled with its origin.
- **ORD-5** An order that widens what is approved or built (`accept`, `policy`, a raised
  cap, `retry --fresh`, `done`) takes effect only once the owner confirms it: at a
  terminal. Inside an item session the
  guard denies every craftory command but `report`. Inside the console session it allows
  the commands of ORD-2 only.

### 7.9 Supervision — SUP

- **SUP-1** craftory can be killed at any point. On start it reads its journal, adopts the
  live sessions and goes on. Killing craftory stops no session.
- **SUP-2** `craftory service install` makes craftory start at login; `uninstall` removes
  it. After a reboot craftory restarts, under their own ids, the sessions of the item in
  flight that it did not stop itself, and the console session. These restarts do not count against the resume limit.
- **SUP-3** While a session works or an ask is pending, craftory keeps the machine awake
  (E22). It lets the machine sleep while it waits for a merge, and when it ends or is killed.
  The entry `keep-awake=always|never` of `craftory policy` and of `--policy` at `init` sets
  it, `always` with none set. A change holds from the next `craftory start` and asks for no
  yes. A closed lid and a low battery still put the machine to sleep.
- **SUP-4** A session that reads as working, with no recorded event and no transcript growth
  for the stall delay, is flagged and told to the owner once for each silence. A long tool
  call gives no sign either and reads the same: the line says that it can be one.
  `craftory status` shows the flag until the next sign of the session. craftory does not
  kill it.
- **SUP-5** A session that dies more often than the resume limit makes its item `blocked`.
- **SUP-6** While the VCS host cannot be reached craftory starts no session and fails no
  item. It goes on when the host answers again.

### 7.10 Safety — SAF

- **SAF-1** Approval is data in the craftory home: per project, each of craft's actions is
  approved or not. `init` asks.

  | Action | At `init` | Not approved means |
  |---|---|---|
  | `push`, `propose` | required | no PR can exist (E24): `init` and preflight refuse the project |
  | `integrate` | asked, not approved by default | the owner merges each PR and craftory waits (H4) |
  | `teardown` | follows `integrate` | the run's worktree stays until HND-9 |
  | `external-send` | asked, not approved by default | a run that needs it ends `BLOCKED` |
  | `backlog-write` | asked, approved by default | the engine does not tick; craftory's own state still tracks `done` |
- **SAF-2** craftory passes every action to the engine: `--policy <action>=always` when
  approved, `=never` when not. The guard enforces it: it denies `git push`, `gh pr create`
  and `gh pr merge` unless the project approved the action. Its deny holds over a hook of
  the repository that allows the same call (PB14).
- **SAF-3** Approvals are fixed before launch. craftory's own settings are inline. Its hooks
  run from a read-only copy that craftory re-hashes on every poll. A changed copy is
  detected within one poll: craftory stops the session and halts the project.
- **SAF-4** The guard refuses a push or a PR whose commits, title or body hold a session
  link or an AI trailer (E15). The patterns are a setting.
- **SAF-5** craftory stores no secret and passes none to a session.
- **SAF-6** Stated limit: sessions run as the same OS user as craftory. A process of that
  user can tamper between two polls, or reach the craftory home. Only an OS sandbox closes
  this. craftory does not.
- **SAF-7** A session craftory starts loads its settings as Claude Code does by itself: the
  owner's, the repository's and the repository's local ones. craftory adds its own (SES-1)
  and removes none, with two exceptions: it keeps hooks on where a file sets `disableAllHooks`,
  or the guard would be off, and it empties `ANTHROPIC_API_KEY`, or a key would take the
  session off its channel (ASK-3). The project's configuration then decides what a session may
  do without asking and how its asks travel. Preflight (PRJ-4) names what to change when it
  falls short. Stated limit: a hook in the repository's settings can answer a question or
  approve a tool call in a later session (E20). craftory does not prevent it. The sessions
  of D9 are the exception.

### 7.11 Budget — BUD

- **BUD-1** Every item has a cap. Every system session has a cap. The owner may set either to
  `infinite` for a project: then no session of that kind is stopped for its spend.
- **BUD-2** Spend is read from the transcripts of every session craftory started, sub-agents
  included, counted once per billed turn. Item sessions and system sessions are reported
  apart.
- **BUD-3** Spend is checked on every poll. At a cap craftory stops the session at once,
  marks the item `capped` and waits for the owner's order: raise, skip, pause.
- **BUD-4** Before an item starts craftory records an estimate and a cap. The estimate is
  the median spend of the project's finished items of the same size; with none, a default
  per size from the settings. It is shown with the past error of estimates (E13). A policy
  says when the owner must approve it first: always, above a threshold, never.
- **BUD-5** craftory starts no session its caps do not see (E12). A system session has
  nothing outward approved, except the PRs of ORD-3, LIF-1 and LIF-2, the teardown of HND-9,
  and the discard of HND-7, which closes the run's open PR and deletes its remote branch,
  under the project's approvals.

### 7.12 Lifecycle — LIF

Each stage is a system session that ends with the status contract (HND-1).

- **LIF-1** `craftory define` starts a session that writes the PRD file with the owner,
  through the channel, and lands it by a PR.
- **LIF-2** `craftory slice` starts a session that turns the PRD into backlog items by a
  PR: each sized for one run, with its size, its dependencies and the requirement ids it
  covers. The owner's `accept` fills the scope ledger.
- **LIF-3** `verify` starts by itself when a PRD is registered, every accepted item is
  `done` or `skipped` and no item is proposed. `craftory verify` starts it too. It checks
  the PRD's success criteria against the product. Each gap goes to the inbox (ORD-3) with
  its proof.
- **LIF-4** With a PRD registered, a project is `done` when `verify` finds no gap, or on
  the owner's `craftory done`.

### 7.13 Observability — OBS

- **OBS-1** `craftory status` shows: project state, item, session, engine phase when the
  engine has a run record, session state, time in that state, spend against cap, pending
  asks with their kind and their age, the blocked, capped
  and awaiting-merge items with their reason, and the counts of done, open, skipped and
  proposed items.
- **OBS-2** The journal is append-only, one event per transition, in UTC. It is enough to
  rebuild craftory's state and to audit every launch: prompt, flags, approvals.
- **OBS-3** `craftory digest`, and each change of project state, gives: PRs merged, asks
  answered with their wait, spend per item, skipped items, proposed items waiting.
- **OBS-4** Times shown to the owner are in the owner's timezone.

## 8. Non-functional requirements

They bind every milestone. M12 measures them.

| # | Quality | Target |
|---|---|---|
| NF-1 | Model calls made by craftory's own process | 0 |
| NF-2 | Status written → next session started | 30 s or less, 95th percentile (E1: 13 s) |
| NF-3 | Ask raised → detected | 10 s or less, except a question in prose (ASK-2) |
| NF-4 | Ask raised → on the phone | 60 s or less (2 of 2 by the owner's word, `docs/probes/F-041.md`) |
| NF-5 | craftory restarted → state adopted | 30 s or less, no duplicate session |
| NF-6 | Reboot → build resumed | after login, with no action from the owner |
| NF-7 | Spend past a cap | at most what one poll interval burns; a poll of 15 s or less |
| NF-8 | Platform | macOS first; the core holds no macOS call |
| NF-9 | Runtime | Node in craft's range (`^22.18 \|\| >=24.2`); no database or broker to install |
| NF-10 | Tests | hermetic, against a stub `claude`; 80 % line coverage or more; a mutation score threshold set in M0, enforced by a local run, and in CI on a pull request that has the `mutation` label |
| NF-11 | Idle cost | while it waits for a session or for a merge, craftory polls no more often than once a second; the events file is cut once it passes 4 MB, and only the events that craftory still reads are kept; the journal has no cap, as the state is rebuilt from it |

## 9. Invariants

No setting turns them off. They all hold from the first real project, which starts after M4.
Before that craftory runs toy repositories only.

| # | Invariant |
|---|---|
| I1 | Never two live sessions on one run. |
| I2 | A turn end or an idle session is never read as a finished run. A run ends by its status file, by a stop craftory issues, or by the owner's order. |
| I3 | craftory changes no repository: no edit, no commit, no push, no branch. Sessions do. It may fetch. |
| I4 | No approval comes from a session: not from its text, not from a command it runs. |
| I5 | Every session craftory starts is metered, and capped unless the owner set its cap to `infinite`. |
| I6 | craftory never answers a question for the owner. |
| I7 | Every change of project state is journaled with its reason, and `status` shows it. |
| I8 | Every step is safe to redo. |

## 10. Architecture sketch

A small daemon and a CLI, on files. Hexagonal: the core knows ports, not Claude Code.
A port lands with the first test that must swap a dependency it cannot run; until then
`src/` stays flat (R-002). The design phase owns the detail.

```mermaid
flowchart TB
  CLI[CLI and console] --> CORE
  subgraph CORE [core: scheduler · hand-off · policy · budget]
  end
  CORE --> SH[SessionHost<br/>claude --bg]
  CORE --> EN[Engine<br/>craft · plain]
  CORE --> BK[Backlog<br/>file]
  CORE --> CHN[Channel<br/>remote-control]
  CORE --> VH[VcsHost<br/>gh]
  CORE --> ST[Store and journal<br/>files]
  CORE --> MT[Meter<br/>transcripts]
  CORE --> PW[Power · Clock]
```

## 11. craft: reuse and gaps

What craftory takes from craft, with no change to craft:

| craftory needs | craft gives | Where |
|---|---|---|
| the end of a run | `status`: `FINISHED`, `BLOCKED`, `YIELDED` | `docs/contributing/specs/driver.md` |
| the next item | the election in `next.prompt`, its rationale in `next.md` | same |
| the run to join | the run id in `YIELDED`, checked against `resume.prompt` | same |
| the cuts | `--boundaries continue\|compact\|split` | `docs/guides/customizing.md` |
| a boundary's state and outcome | the run ledger, read-only | `docs/contributing/specs/run-record.md` |
| approvals | `--policy <action>=<verdict>` | `docs/contributing/specs/policy.md` |

`YIELDED`, the boundaries and the relay sit under `[Unreleased]` in craft's `CHANGELOG.md` on
2026-12-19. craftory checks the capability, not the version.

Gaps, each with its proof. craftory covers them itself. None needs a craft change.

| # | Gap | Proof | Covered by |
|---|---|---|---|
| C1 | A run elects a next item only with `backlog: { source: file }`, and never when it ends `BLOCKED`. | craft `skills/run/SKILL.md:992` | SCH-1, BKL-1 |
| C2 | An election is free text. Only `--policy` is stripped from it. | E17 | SCH-2, SCH-3: the id only |
| C5 | Nothing restarts a session after a reboot. | E6 | SUP-2 |
| C6 | One policy action, `backlog-write`, governs both the tick and the filing of follow-ups. | craft `docs/contributing/specs/backlog.md:63` | BKL-4: the scope ledger |
| C7 | With merge not approved a run ends `BLOCKED` after closing its ledger. | E23 | H4, HND-9 |

A change to craft is asked of the owner and goes through craft's own backlog. This PRD
schedules none.

## 12. Probes

Unknowns to pin. Each probe is the first item of the milestone named in its last column,
except PB5, which closes M5. A probe is a toy session, free or nearly so, unless it says
otherwise.

| # | Unknown | Proof to produce | For | In |
|---|---|---|---|---|
| PB1 | `--bg` with Remote Control. The docs describe Remote Control for interactive sessions only. | **Done by spike-2 Q1.5**: the question reached the phone and the answer returned (E10). A permission prompt works too (owner, 2026-12-26) | ASK-3 | M4 |
| PB2 | Hook events in a `--bg` session on the current CLI. The docs do not say. | the recorder sees `SessionStart`, `Stop`, `PermissionRequest`, `Notification`, and an event that carries the answer to a question given at the desk | SES-1, SES-3, ASK-6 | M1 |
| PB3 | Continuing a session on the current CLI. E19 was measured on 2.1.301. | stop, then resume by full id with a message, keeps the session id; after that resume and after a supervisor restart the guard still denies, events are still recorded and the state directory is still active | HND-7, SES-5, SAF-3 | M2 |
| PB4 | A session restarted after a reboot. | which command restarts it under its own id, and that its settings are still there | SUP-2 | M6 |
| PB5 | Four real craft items of the same size: one per mode, and one in `continue` with a 200k auto-compact window. Paid: an estimate and the owner's yes first. | all finish; tokens recorded per run | CUT-4, CUT-7 | M5, as its exit |
| PB6 | A session killed with edits written and not committed. | what the engine does on resume | SUP-5 | M6 |
| PB7 | craft's own worktree beside Claude Code's background isolation on the current CLI. | a driven toy run writes only in craft's worktree | SES-1 | M1 |
| PB8 | craft's metrics for a run split over several sessions. | **Done** (`docs/probes/PB8.md`): craft's rows match on the sub-agents and leave out the main thread, 86.6 % of the run; its miner matches, one entry per session (CLI 2.1.358) | CUT-6, BUD-2 | M5 |
| PB9 | A long wait on a question under Remote Control. | **Done** (`docs/probes/PB9.md`): two answers from the phone after 20 h 07 min resumed both runs (CLI 2.1.358) | ASK-3 | M4 |
| PB10 | `compact` in a `--bg` session on the current CLI, with and without the auto-compact window of CUT-7. | **Done** (`docs/probes/PB10.md`): with none, a boundary compacts (`129256->31175`, F-041); with a window of 140,000 the session compacts near 107,000 by itself, and both boundaries read `not compacted`, under craft's floor of 120,000 (CLI 2.1.358) | CUT-3, CUT-5, CUT-7 | M5 |
| PB11 | A `--bg` session when an API key is exported in the shell. | **Done** (`docs/probes/PB11.md`): the session runs on a key once approved when the supervisor holds it; an empty `ANTHROPIC_API_KEY` in the session's settings keeps the subscription (CLI 2.1.358) | ASK-3 | M4 |
| PB12 | A retry of a blocked item. | continued: `status` removed, session resumed, the run goes on. Fresh: what is left of the old run and its worktree | HND-7 | M2 |
| PB13 | A system session started with the owner's settings only (D9). | its question reaches the phone and the answer is in a recorded event; a hook planted in the repository's settings does not run in it | ORD-2 | M7 |
| PB14 | A hook in the repository's settings that allows a call the guard denies. | the guard's deny wins: the push is denied live | SAF-2, SAF-7 | M3 |
| PB15 | A `Stop` hook that blocks a turn end with no `status`, in a `--bg` session. The reminder of HND-3 could be this hook, with no stop and no resume. The records say when it must not block: in F-021, of the 7 turn ends with no task running, 6 sit at the two boundaries of their run and a prompt follows with no owner, and one is the stall (`docs/probes/F-021/events.jsonl`); in PB10 the boundary line was in the run record 2.3 s and 3.3 s before the turn end (`docs/probes/PB10/steps.jsonl`, `events.jsonl`). Not known: what a session does once it is blocked. | a hook that exits 2 when there is no `status`, no background task, no pending boundary and no earlier block in the turn. Plain toy sessions: one that ends its turn on a question in prose asks it through `AskUserQuestion` and the phone gets it, 3 of 3; one that ends its turn on a sentence goes on to its `status`, 3 of 3; one that waits on a background task is not blocked; one that never calls a tool is blocked once, then raised as H10 says. One craft item in `compact`, T-008 of the toy: no block at its boundaries, and each is crossed as in `docs/probes/F-041/ledger.txt`, the same item with no hook. Paid, about $3.5: the owner's yes first. | HND-3, ASK-2, H10 | M9 |

## 13. Program breakdown

v1 is M0 to M12. Nothing in §17 is in v1. A milestone is not a release.

The slicing session cuts each milestone into items one run can deliver, each traced to
requirement ids and hand-off rows. It slices on §16's recommendations unless the owner
rules otherwise. It may reorder with a reason. Least proven first; each milestone ends on
evidence.

A requirement sits in the milestone that delivers its core. A clause that needs a later
milestone lands with that one; until then craftory journals the event and prints it on the
CLI.

| # | Milestone | Covers | Ends when |
|---|---|---|---|
| M0 | Bootstrap: repository, test command, CI | NF-9, NF-10 | `npm test` passes locally and in CI on the default branch |
| M1 | Walking skeleton, on a toy repository | PRJ-1..3, SES-1, SES-2, HND-1, HND-2, HND-8, SAF-7, OBS-2 | one toy craft item goes from launch to a read `FINISHED` |
| M2 | The loop, on a toy repository | BKL-1..4, SCH-1..4, HND-4..7, HND-9, SES-3..6, SUP-1, CUT-1, ORD-4, H1, H2, H4..H6, H9, H11..H13 | a three-item toy backlog is built with no hand-off typed, and a blocked item is retried |
| M3 | Safety and budget, on a toy repository | PRJ-4, PRJ-5, SES-7, SAF-1..6, BUD-1..5, ORD-5 | an unapproved push is denied live; a cap stops a session; a session cannot accept an item |
| M4 | Asks over Remote Control, and the status view | ASK-1..3, ASK-6, ASK-9, BKL-5, SCH-5, OBS-1, H7, H10 | a question of a session is answered from the phone and the build goes on; `status` shows a blocked item with its reason |
| | **Gate: I1 to I8 are shown to hold on the toy repository. The first real project starts here. It is craftory itself (D6).** | | |
| M5 | Cuts | CUT-2..7, H3, H8, H14, NF-11 | four items of the same size are delivered: one per mode and one with a 200k auto-compact window, each boundary's outcome recorded (PB5); the events file is capped in size |
| M6 | Resilience | SUP-2..6, ASK-7 | a reboot in the middle of an item ends in a merged PR |
| M7 | Orders and digest | ORD-1..3, OBS-3, OBS-4 | an order typed on the phone into the console session changes the build |
| M9 | Plain engine | HND-3 | a plain item is built by the same loop |
| M10 | Lifecycle | LIF-1..4 | a PRD goes to `done` with no unaccepted item built |
| M11 | Measured cuts | CUT-8 | `auto` picks between two modes that each hold three finished items of one size |
| M12 | Acceptance | SC1, SC8, SC10, SC11, NF-1..8, I1..I8 | an acceptance report lands by PR with the NF measurements; SC1, SC10 and SC11 pass on a second repository with a five-item backlog; the other criteria are cited from the milestone that showed them |

## 14. Success criteria

| # | Criterion | Shown at |
|---|---|---|
| SC1 | A five-item backlog is built from `start` to `done`. The owner types answers and orders only. | M12 |
| SC2 | One item per mode is delivered in `continue`, `compact` and `split`. Every boundary's outcome is recorded. No run ever has two live sessions. | M5 |
| SC3 | craftory killed, a session killed, a reboot, a listing gap and a network loss, each in the middle of an item: the build finishes with no repair by hand. | M6 |
| SC4 | A question reaches the phone in 60 s or less, and its answer resumes the session. | M4 |
| SC5 | A cap stops a session within one poll. No session craftory started is missing from the meter. | M3 |
| SC6 | A push with no approval is denied live. A commit with an AI trailer is refused at push. A session cannot widen an approval. | M3 |
| SC7 | A plain item goes through the same loop as a craft item. | M9 |
| SC8 | craftory builds five items of its own backlog. | M12 |
| SC9 | No proposed item is built without the owner's yes, and a project reaches `done`. | M10 |
| SC10 | On a five-item run craftory's own process makes no model call, and the tokens of system sessions are reported apart. | M12 |
| SC11 | For that run, `status` and `digest` show every merged PR, every ask with its wait and the spend per item, and match the journal. | M12 |

## 15. Risks

| # | Risk | Answer |
|---|---|---|
| R1 | Claude Code changes under it. craftory needs behaviours the docs do not describe (PB1, PB2, PB10). | ports, capability checks at preflight, a declared list of tested versions |
| R2 | The owner stays the bottleneck (E3). Autonomy without fast answers changes little. | phone push; `on-blocked: next`; parallel work is a later decision (§17) |
| R3 | Unattended runs burn tens of millions of tokens, and an estimate missed by 70 % (E13). | caps checked on every poll; estimate approval |
| R4 | A session tampers with its guard, with the craftory home, or with the answers (E20, SAF-6). | read-only copy, hash check, the guard's deny over a repository hook (PB14), widening orders confirmed in a session that loads the owner's settings only (D9); the limits of SAF-6 and SAF-7 are stated |
| R5 | With `integrate` approved, code reaches the default branch unread by a person. | asked at `init`, not approved by default; the digest lists every merge |
| R6 | The backlog never converges (E16). | the scope ledger; proposals in batches |
| R7 | Two orchestrators on one run (E5). | I1, three-state liveness, resume by full id only, journaled stops, sessions found by name |
| R8 | A closed laptop is a paused build (E22). | stated; craftory keeps the machine awake only while lid and power allow it |
| R9 | Sessions load the repository's settings (D8). A project set up badly leaves an ask with no route, and a hook of the repository can answer for the owner (E20). | preflight names the fix (PRJ-4); `status` shows the pending ask; the limit is stated in SAF-7 |

## 16. Decisions to ratify

Recommendations. A row is a ruling only when its Ruling column says so. Each is the
owner's to change. The body of this PRD is written on the rulings, and on the
recommendations where a row is open.

| # | Choice | Options | Recommendation | Why | Ruling |
|---|---|---|---|---|---|
| D1 | Language and runtime | TypeScript on Node · Rust · bash and python | TypeScript on Node, run with Node's own type stripping, no build step | the runtime craft already needs; craft's guard and tokeniser can be reused; types over runtime checks | yes, TypeScript — owner, 2026-12-19 |
| D2 | Shape | a daemon and a CLI on files · a durable engine (Temporal) · a conductor session | a daemon and a CLI on files | E1; a conductor hides cost (E12) and spends tokens to do nothing | a daemon and a CLI on files — owner, 2026-12-20 |
| D3 | craftory's own messages (ASK-6) | a system session that asks through the channel · another notifier with its own credential · desktop notification only | a system session that asks | one proven path for every message, no credential, metered like any session | overruled by D11 — owner, 2026-12-26 (was: a system session that asks, 2026-12-20) |
| D4 | Merge approval for a new project | asked at `init`, not approved by default · approved by default · no auto-merge at all | asked at `init`, not approved by default | R5 is the owner's risk to take, once per project; not approved means the owner merges each PR and craftory waits (H4) | asked at `init`, not approved by default — owner, 2026-12-20 |
| D5 | Done-check of a plain item | a merged PR · a command that exits 0 · the session's word | a merged PR or a command | I2: an end is verified, not claimed | a merged PR or a command — owner, 2026-12-20 |
| D6 | The first real project | craftory itself, after M4 · another repository | craftory itself | the cheapest real evidence | craftory itself — owner, 2026-12-20 |
| D7 | What craftory takes from an election | the item id only · the id plus the context as a file the next session reads · the text with flags stripped | the id only | E17; the backlog entry holds the brief, and craft's lessons and doctrine carry what a run learned | the id only — owner, 2026-12-20 |
| D8 | Settings a session loads | user settings only · the repository's settings too, with writes denied and a hash check · all of them, as Claude Code does by itself | user settings only | E20; the other option leaves a hook merged by a PR | all of them, as Claude Code does by itself — owner, 2026-12-19, against the recommendation |
| D9 | Settings of a system session that only talks to the owner: craftory's own messages and the console (ASK-6, ORD-2) | the owner's settings only · the same as an item session | the owner's settings only | E20 and I4: else a hook of the repository can confirm a widened approval | the owner's settings only — owner, 2026-12-19 |
| D10 | Last resort when no route reaches the owner (ASK-10) | the status view and a notification on the machine · the status view only · the other channel when it is set up | the status view and a notification on the machine | no credential and nothing to set up; away from the machine nothing reaches the owner, and that is stated | overruled by D11 — owner, 2026-12-26 (was: the status view and a notification on the machine, 2026-12-19) |
| D11 | Who reaches the owner | the launched sessions, through Remote Control · craftory too, with messages of its own | the launched sessions, through Remote Control | Claude Code already carries questions and permission prompts (E10). Cost, stated: nothing is pushed when an item is blocked or capped after its session ended; `status` shows it | the launched sessions only — owner, 2026-12-26 |

Left to design, on purpose: the syntax of the backlog fields (it must survive craft's
one-line tick), how the owner's confirmation is told from a session's (ORD-5), the layout of
the craftory home, the journal format.

## 17. Later, not in v1

- Two lanes in one repository: the attended front half of the next item while the back half
  of the current one runs. Proof to produce first: how many of the 28 "early-only" runs of
  E2 it would have cleared.
- Per-item approvals.
- A cap per day.
- A model or effort recommendation per item.
- Passing an election's context to the next run (a craft change).
- Cloud sessions and other agent CLIs, behind the same ports.
