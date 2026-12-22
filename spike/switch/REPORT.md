# Spike — Switch as craftory's session host and team channel

2026-12-22. A reading spike: Switch's code and docs were read, nothing was run. It changes no
code of craftory.

| Source | Pinned at |
|---|---|
| Switch | <https://github.com/sandbox-quantum/switch> at `b5bcb80f4d14695824d2375f6a370710273171b9` |
| Switch docs | <https://docs.switchagents.ai/llms-full.txt>, read on 2026-12-22 |
| craft | `../craft` at `24e8996` |
| craftory | `main` at `d04cd3c` |

A path with no prefix is in the Switch repository. Three files are cited often:

| Alias | File |
|---|---|
| `skill` | `console/packages/plugins/src/switch-skill/SKILL.md` |
| `adapter` | `console/packages/agent-providers/src/claude/claude-adapter.ts` |
| `sdk` | `console/docs/sdk-sessions.md` |

## Answer

**Switch does not replace craftory. It can replace craftory's two edges: the session host and
the channel to the person. The step from one owner to a team is there.**

Not shown: anything live. Five unknowns are under "Not proven"; S1 to S3 decide.

```text
             craftory + craft        Switch
           ┌──────────────────────┐ ┌──────────────────────────────────┐
decides    │ backlog · election   │ │ nothing deterministic:           │
the work   │ scope · done-check   │ │ an LLM agent or a person         │
           ├──────────────────────┤ ├──────────────────────────────────┤
moves the  │ hand-off H1..H14     │ │ no end-of-run contract           │
build on   │ caps in flight · I1-8│ │ budgets after the fact           │
           ├──────────────────────┤ ├──────────────────────────────────┤
hosts the  │ claude --bg          │ │ controller + SDK, leases, epochs │
session    │ 1 machine            │ │ N machines, a system service     │
           ├──────────────────────┤ ├──────────────────────────────────┤
reaches    │ Remote Control       │ │ rooms in Slack · Teams · Discord │
the person │ 1 owner, 1 phone     │ │ identities · who may answer      │
           └──────────────────────┘ └──────────────────────────────────┘
             strong: top two rows     strong: bottom two rows
```

## Verdicts

| # | Question | Verdict | Why |
|---|---|---|---|
| Q1 | Can Switch replace craftory? | NO | No backlog, no status contract, no done-check, no cap in flight. Its loop would be an LLM "manager" agent (`README.md`, Level 2): the conductor D2 refused, against NF-1. |
| Q2 | Can Switch replace craft's ask port? | YES when the session runs under Switch. POOR VALUE as one more `AskPort` adapter. | Questions and permission prompts reach the room as cards. |
| Q3 | Can Switch take this to a team? | YES, its real gain | Identities, who may address an agent, who may answer, leases, an audit log. |
| Q4 | A factory where a person only unblocks? | PLAUSIBLE, not proven | craftory keeps the loop, Switch takes the edges. S1 to S3 decide. |

What blocks a team today is not craftory's loop. It is Remote Control (one login), one machine,
and approvals held by one owner (PRD non-goal "No team").

## What Switch is

```mermaid
flowchart TB
  P([people<br/>Slack · Teams · Discord<br/>Telegram · Mattermost]) --> CB
  subgraph CORE [switch-core, one service]
    CB[collaboration bridge]
    AB[agent bridge<br/>HTTP · WebSocket]
    GW[gateway<br/>operator API]
  end
  CORE --> PG[(PostgreSQL<br/>message bus · state<br/>row-level security)]
  AB <--> CT[agent controller or Console<br/>one per machine]
  CT --> SH[session host<br/>one per session]
  SH --> CC[Claude Code through the Agent SDK<br/>+ Switch tools over loopback MCP]
```

| Fact | Where |
|---|---|
| A room is a chat channel. A message is a row in PostgreSQL. | `CLAUDE.md`, Architecture |
| Claude Code runs through the Agent SDK `^0.3.260`, with no terminal. | `console/packages/agent-providers/package.json:42`, `adapter:588` |
| A session loads the user's and the project's settings: plugins, skills, agents. | `adapter:554` |
| A headless controller runs agents on a machine as a service. On Linux each agent can be its own user. | `console/packages/agent-controller/README.md` |
| A message that addresses an agent with no live session starts one. | docs, `internals/switch-console` |
| A role is a named instruction bundle. An exclusive role is a lease with a heartbeat. Only agents take roles. | `skill:1837`, `skill:1865`; docs, `building/index` |
| A schedule posts a message on a cron rule, at most once every five minutes. | `skill:1553` |
| The addressing policy says who may make an agent act. A new agent admits its owner and its owner's agents only. | docs, `internals/identity-and-access` |
| A workspace is isolated by row-level security. | docs, `internals/identity-and-access` |

## Evidence: craftory + craft against Switch

| Need | craftory + craft | Switch | Where |
|---|---|---|---|
| A loop with no model call | yes (NF-1, G10) | no: an LLM agent runs the loop | `README.md`, Level 2 |
| A verified end of run | `status`, then the PR is merged (HND-4) | none | — |
| A cap that stops a run in flight | yes, within one poll (BUD-3) | no: it stops the next piece of work | `core/switch_core/budgets.py:11` |
| A question reaches a person | Remote Control, or the Slack relay | a card with buttons, five chat apps | `skill:637` |
| A permission prompt reaches a person | not relayed (C3) | relayed | `skill:648`, `adapter:594` |
| Who may answer | an allow-list in a file | the addressing policy, on the server | `skill:654` |
| An open question survives a restart | no (C4) | yes, a row in the database | `core/switch_core/session_activity/service.py:907` |
| Never two sessions on one piece of work | I1, by the journal | leases, epochs, fencing | `sdk:118` |
| The user's plugins load | yes | yes, as a code comment says | `adapter:554` |
| Restart after a reboot | SUP-2, planned for M6 | the controller is a service | `console/packages/agent-controller/README.md` |
| Several machines, several people | non-goal | yes | docs, `deploy/host-remotely` |
| A database or a broker to install | none (NF-9) | PostgreSQL and a server | `CLAUDE.md`, Architecture |

## The ask path

```mermaid
sequenceDiagram
  participant S as session
  participant H as session host
  participant C as switch-core
  participant R as room thread
  participant P as people
  S->>H: AskUserQuestion or a permission, through canUseTool
  H->>C: open a request
  C->>R: a card with buttons
  P->>R: a click
  R->>C: the answer, and who gave it
  C->>C: may this person answer? the first answer wins
  C->>H: the outcome
  H->>S: the tool result
```

craft's `AskPort` maps onto Switch's room tools:

| `AskPort` | Switch |
|---|---|
| `post` | `post_message` with a `ui` card and its buttons |
| `candidates` | the click comes back as an addressed message (`skill:2061`) |
| `settle` | the card freezes and names who chose |
| `notice` | `post_message` in the thread |
| `botId` | the id of the registered agent |

Two ways to use it:

- **The session runs under Switch.** The relay is not needed. `AskUserQuestion` and permission
  prompts go through `canUseTool` (`adapter:594`) and come out as cards.
- **The session stays `claude --bg`.** A `switch` adapter beside `slack`, whose three files
  hold 396 lines. Gain: five chat apps. Cost: a server and PostgreSQL to carry one question,
  and a raw agent client, which Switch does not support as a path (`CLAUDE.md:122`). Poor
  value for one owner.

| Limit of craft's relay | Under Switch |
|---|---|
| Permission prompts are not relayed (C3; `../craft/docs/contributing/specs/relay.md:131`). | Relayed as approval cards (`skill:648`). |
| A restart forgets every open question (C4). | A request is a row in the database. |
| A second person answering was never tried live. | First-answer arbitration on the server (`sdk:133`). |
| Questions go to a public channel. | A room is public or private, inside one workspace. |

## Target: a person only unblocks

```mermaid
flowchart LR
  P([team<br/>Slack · Teams]) <--> SC[switch-core<br/>PostgreSQL]
  CF[craftory<br/>no model call] -- "item F-012" --> SC
  SC --> CT[controller<br/>build box]
  CT --> S[Claude session<br/>+ craft]
  S -- "question · permission" --> SC
  S -- "status FINISHED" --> CF
  S -- "PR" --> R[(repository)]
  CF -- "reads the backlog" --> R
```

| Who | Does |
|---|---|
| craftory | reads the backlog, elects, posts the item, reads `status`, verifies the PR, caps |
| Switch | hosts the session on a build box, carries asks to the room, decides who may answer |
| craft | does the engineering and writes `status` |
| people | answer a card, merge, accept proposals |

## Team: what changes

| | Today | With Switch |
|---|---|---|
| Who is asked | one owner, one phone | a room: whoever the addressing policy admits |
| Who may answer | the holder of the Claude login | a Switch user linked to a chat account |
| Where sessions run | the owner's laptop | a build box under a controller, or each person's machine |
| Isolation | one OS user (SAF-6) | on Linux, one user per agent |
| Record | craftory's journal | plus the room's history and an audit log |

Still craftory's, and Switch has no answer: the election and the scope, the done-check, a cap
in flight, the AI-trailer guard (SAF-4), one item at a time per repository.

What craftory's model must grow: I4, I6 and ORD-5 say "the owner". With several people, "who
may order" and "who may answer" become data.

## Not proven

| # | Unknown | Proof to produce |
|---|---|---|
| S1 | craft under a Switch session. | A toy item ends `FINISHED`, with the craft plugin loaded. |
| S2 | How long a question waits. The docs say 30 minutes, then an interrupt (`sdk:134`). The server caps a request at 24 h (`core/switch_core/session_activity/service.py:120`) and the host sends no deadline (`console/packages/agent-providers/src/host/session-host.ts:2046`). The owner's measured waits were 32 min and 19.6 h (E3). | An answer given after 2 h, then after a night, resumes the run. |
| S3 | A deterministic launch. A room message reaches the session wrapped in a `[Switch]` line (docs, `internals/connectors-and-runtime`), not as `/craft:run`. The model must pick the skill. | The launched run carries the exact flags craftory built (SCH-3). |
| S4 | craftory's guard and recorder in an SDK session. | Both hooks fire; a denied push is denied. |
| S5 | The fixed cost. `skill` is 140 426 bytes, appended to the system context of every Claude session. Tokens not measured. | The tokens of one toy item, with and without Switch. |

## Recommendation

```mermaid
flowchart TD
  A[finish M2] --> B[probe S1 · S2 · S3<br/>toy repository, local Switch]
  B --> C{all three pass?}
  C -- yes --> D[reopen the non-goal No team<br/>a SessionHost and a Channel for Switch, PRD §10]
  C -- no --> E[keep claude --bg<br/>Switch as a team channel only, or nothing]
```

1. Change nothing in craftory now. R-002: a port appears when a test needs it.
2. Probe S1 to S3 on the toy repository.
3. On a pass, reopen "No team" in the PRD, then write the two adapters behind the ports of §10.
4. On a fail of S2 or S3, keep `claude --bg`.

## Risks of the dependency

| Risk | Fact |
|---|---|
| Young and moving fast | Created on 2026-07-16. 561 open issues and PRs. The controller is at dev build 1033. `CHANGELOG.md` is 793 766 bytes. |
| License | Apache 2.0 with the Commons Clause: internal use yes, selling no. |
| Weight | PostgreSQL and a server, against NF-9. |
| Telemetry | Console: on by default, one toggle turns it off. Server: off by default. |
| A raw client is off the supported path | Routes exist (`core/switch_core/bridges/agent/api/handlers.py:211`, `operations.py:433`), but "no connector plugins and no standalone runtime" (`CLAUDE.md:122`). |
| A shared login | Whose Claude login a shared build box uses was not checked. Proof to produce: read Anthropic's terms for the Agent SDK. |

## To take without adopting Switch

1. **Relay permission prompts.** The recorder already sees `PermissionRequest` in a `--bg`
   session (R-034). The relay's wire has a `kind` field held to `question`
   (`../craft/docs/contributing/specs/relay.md:73`). The autonomy spike passed this path with
   canned answers (its Q1.4). Closes C3.
2. **Journal the relay's open questions.** Closes C4.
3. **Orders as room commands.** Switch answers `!usage` on the server, without reaching the
   session (`skill:2066`). craftory's console session (ORD-2) is an LLM session; a command
   parser costs no token.
4. **Split "who may order" from "who may answer".** I4 and ORD-5 assume one owner.
5. **Property tests on H1 to H14.** Switch checks leases and retries with state machines, and
   counts a checker only once it has failed on a planted bug (`CLAUDE.md`, Testing).
