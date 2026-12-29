# PB8 — craft's metrics for a run split over several sessions

Verdict: **a split loses nothing, but the rows craft writes are not the run's total.** One toy item was
built by three sessions, joined by hand twice. craft's rows cover the sub-agents of all three, to the
token. They leave out the main thread: 86.6 % of the run. craft's miner (`usage-mine`) holds
everything, but as three runs of one session each. craftory's meter gives the same total as the transcripts.

Run on 2026-12-29, 22:08 to 22:16 UTC (23:08 to 23:16 in Paris). craftory at `d58edcc`, craft at
`0ef0c5de` (4.3.1), Claude Code 2.1.358, macOS (Darwin 27.3.0), Sonnet 5.6, craft's agents on Haiku 5.5.
Spend: $2.12, for a cap of $3.50.

```text
 session 1                 session 2             session 3
 workspace, design,        implementation        documentation,
 planning                                        propose, integrate
     │                      ▲       │             ▲       │
     └► YIELDED … ─ join ───┘       └► YIELDED … ─┘       └► BLOCKED integrate:
        implementation                 documentation          not merged …
 $0.78                     $0.57                 $0.77
```

Two joins and not three: the toy skips review and validation, so craft's last two cuts both land before
`documentation` (`ledger-1:14`).

## The totals

`x:n` is line n of the file x of `PB8/`.

| Tokens | Session 1 | Session 2 | Session 3 | Run | Against the transcripts |
|---|---|---|---|---|---|
| **Transcripts**, sub-agents included | 2,447,554 | 1,581,254 | 2,609,738 | **6,638,546** | |
| of them, sub-agents | 584,934 | 171,166 | 133,861 | 889,961 | 13.4 % |
| craft's rows (`emit-metrics`, `craft-rows:1–4`) | 584,934 | 171,166 | 133,861 | 889,961 | −86.6 %; 0 on the sub-agents |
| craft's miner (`usage-mine.jsonl`) | 2,447,554 | 1,581,254 | 2,609,738 | 6,638,546 | 0 |
| craftory's meter (`spendOf`) | 2,447,554 | 1,581,254 | 2,609,738 | 6,638,546 | 0 |
| Claude Code's own total (`cost-state`) | 2,568,602 | 1,690,859 | 2,609,738 | 6,869,199 | +230,653: the transcripts are 3.4 % under |

- **craft's rows follow the split.** The last session wrote a row for each phase, from the three
  sessions named by the `SESSION:` lines of the run record. No row says which session it comes from.
- **The miner does not know the run.** Its `run` is the id of a session: the three have to be summed by
  whoever knows them. It gives no dollars either: `priced` is null on every line, because craft's price
  table has neither Sonnet 5.6 nor Haiku 5.5.
- **The gap with the bill is in the two sessions that yielded**, 121,048 and 109,605 tokens. It is 0 in the
  third. The missing Sonnet tokens, 116,989 and 109,605, are close to the size of the last context of each
  session, 116,215 and 108,690. That looks like one call in no file. Which one is not known.

## What a yield leaves

`state-1-status.txt` and `state-1-resume.prompt.txt`, whole, one line each:

```text
YIELDED swap-case-text implementation
/craft:run --join swap-case-text
```

The second yield has the same `resume.prompt`, and `documentation` as its phase. Neither names a flag.

The run record is only ever appended to: `ledger-1.txt` is the start of `ledger-2.txt`, itself the start of
`ledger-3.txt`.

| | Last line before the join | First three lines after it |
|---|---|---|
| Join 1 | `ledger-1:28` `BOUNDARY(implementation): split` | `ledger-2:29–31` `BOUNDARY-CROSSED(implementation): joined`, `RESOLVE: …`, `SESSION: …` |
| Join 2 | `ledger-2:36` `BOUNDARY(documentation): split` | `ledger-3:37–39`, the same three |

- The join prompt held the `--policy` flags and `--join`, with no `--boundaries`. craft took `split` back
  from the first `RESOLVE:` line, and the run yielded again: the mode is fixed for the run (CUT-2).
- craft removed the run record when it closed the run. `ledger-3.txt` was kept through a hard link made
  while the run was open.

## What F-045 and F-048 have to know

- **craftory finds no run id in a joining session.** The join prints the key of the run with the time it
  was first opened, 22:09:03. `findRunId` (`src/craft.ts`) drops a key older than the launch of the session:
  it finds the run in session 1 and nothing in sessions 2 and 3 (`run-ids:1–3`). F-045 takes the id from
  `YIELDED`, and has to journal it for the join itself.
- **`status` comes before the end of the turn**: 4.9, 8.7 and 8.2 s before the last `Stop`. The hand-off here
  waited for the session to be idle.
- **A session that yielded is listed as `idle`, with the state `blocked`.** The third one, which ended
  `BLOCKED`, is listed as `done`. The state of the listing says nothing of the run.
- **The process exits about 1 s after `claude stop`** (`steps:13–14, 28–29`).
- **A join starts from about 63,400 tokens of context**, against 116,215 and 108,690 at the yield. Its first
  call writes 42,000 of them to the cache: $0.17 for each join. The first phase starts 27 and 25 s after the launch.
- craft's rows cannot give the tokens of the main thread that CUT-6 asks for. The meter can.

## How it ran

- `session.ts` launches one session through craftory's own `launchSession`, `sessionSettings` and
  `copyHooks`, with a throwaway home, and watches it until its `status`. It built the prompts: craftory
  has no `--boundaries` yet. `handoff.sh` is the hand-off of H3, by hand: `claude stop`, wait until the
  process has exited, then remove `status` and `resume.prompt`.
- The policy: `push=always`, `backlog-write=always`, the rest `never`.
- `remote.origin.pushurl` of the toy pointed to a local bare repository, which got the branch. So no PR
  could exist, `propose` was `never`, and the run ends `BLOCKED` by design. T-007 is still open.
- At the end the worktree, the branch, its tracking ref and the `pushurl` were removed, and the two
  untracked craft files put back. The refs, the index, the checkout and the remote are the same
  (`toy-before.txt`, `toy-after.txt`). What differs is 21 loose git objects and the marker files of
  the owner's `security-guidance` plugin. The real craftory home has the same checksums.

## Files

- `state-*`: the state directory at each stop. `ledger-*.txt`: the run record before join 1, before join 2,
  and at its last line.
- `craft-rows.txt`: the rows craft added to its metrics file. `usage-mine.jsonl`: the groups of its miner.
- `totals.jsonl`: each session read by `totals.ts`. `run-ids.jsonl`: what `runid.ts` found.
- `steps.jsonl`, `journal.jsonl`: what the scripts did, and craftory's journal. `events.jsonl`: the
  recorded events, cut down to the time, the session, the event, its source, the tool and the agent.
- `session.ts`, `handoff.sh`, `totals.ts`, `runid.ts`: the scripts. They were formatted after the run, and
  types were added to `totals.ts`; it gives the same totals.

The home path is replaced by `~`, the probe's directory by `<probe>`.

## Limits

- One machine, one run, one small item. The cost of `split` against the other modes is not measured
  here: that is PB5.
- No session compacted, and none was resumed. A run that does either was not compared.
- The hand-offs were made by hand: 27 and 19 s from the `status` to the next session.
