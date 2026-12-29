# Design — remote-control-on-subscription

> Brief: F-034 (ASK-3, PRJ-4, SES-7). Each session starts with Remote Control on and stays on the subscription.
> Preflight refuses a login other than `claude.ai`, and a settings file that turns the channel off.
> Status: self-reviewed ×2

## Context

- **What exists.** `launchSession` (`src/session-host.ts`) and the check session (`src/cli-check.ts`) each build `--name <name> --settings <json>`.
  `sessionSettings` and `probeSettings` (`src/session-settings.ts`) set one variable, `CRAFT_DRIVER_STATE`. `failuresOf` (`src/preflight.ts`) gives six rows.
- **What is missing.** Remote Control is on only by a setting of the owner. A key held by the supervisor takes a session off the subscription, with no question on the phone (`docs/probes/PB11.md`, F and H).
- **Ruled on 2026-12-29.** Each launch sets `ANTHROPIC_API_KEY` to `""` in the session's settings. Preflight reads `claude auth status` under them and refuses a login other than `claude.ai`.
  This narrows R-053: the env of the settings now holds two names.
- **Settled by `docs/probes/F-034.md`.** The flag `--remote-control`, not the inline setting: a `false` of the repository beats the setting, not the flag.
- **Rulings kept.** R-048 (the launch environment is unchanged), R-262 (`start` runs the checks of the CLI only), R-267 (the check session has no prompt), R-268 (the declared versions), R-274 (the check and the runs share their pieces).
- **Lessons used.** 002: the fixes are written for each state, and what was not tried is said. 006 brings nothing new: no wait is added.

## Requirements

1. R1. Each launch carries `--remote-control`: an item, a cleanup, the check session.
2. R2. Each launch carries `"ANTHROPIC_API_KEY": ""` in the `env` of its settings.
3. R3. An exported key passes preflight.
4. R4. A login other than `claude.ai` fails preflight, with its fix.
5. R5. `disableRemoteControl: true` in a settings file that the session loads fails preflight. The fix names the file and the line.
6. R6. When the answer of `claude auth status` names a login, preflight prints that name alone, never the email beside it.

## Design

```
 launch ──► claude --bg --name toy-T-004-7 --remote-control --settings '{"env":{…,"ANTHROPIC_API_KEY":""},…}' '<prompt>'
 resume ──► claude --bg --resume <id> '<message>'          unchanged: the CLI reuses the saved options

 preflight ─► … the six rows …
        ├─ login     claude --settings '{"env":{"ANTHROPIC_API_KEY":""}}' auth status ─► authMethod is claude.ai?
        ├─ switch    disableRemoteControl: true in one of the three settings files?
        └─ then the check session, which carries the flag
```

### An example

An `apiKeyHelper` in the owner's settings, and Remote Control turned off in the repository's:

```
Remote Control needs the login claude.ai, and claude auth status says api_key_helper
  fix: remove apiKeyHelper, ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_OAUTH_TOKEN and CLAUDE_CODE_USE_* from …, then claude auth login if …
Remote Control is turned off in /toy/.claude/settings.json
  fix: remove this key from each file named
"disableRemoteControl": true
Error: preflight: failed checks: 2
```

### The login, measured on CLI 2.1.358

On 2026-12-29, in throwaway repositories, with `claude --settings '{"env":{"ANTHROPIC_API_KEY":""}}' auth status`. It starts no session and answers in 0.07 s.
The last seven rows ran in a throwaway home with no login.

| State | exit | `authMethod` | Preflight |
|---|---|---|---|
| Subscription login | 0 | `claude.ai` | passes |
| The same, `ANTHROPIC_API_KEY` exported | 0 | `claude.ai` (`api_key` without the settings) | passes |
| The same, `ANTHROPIC_AUTH_TOKEN` or `CLAUDE_CODE_OAUTH_TOKEN` exported | 0 | `oauth_token` | refused |
| The same, `CLAUDE_CODE_USE_BEDROCK=1` exported | 0 | `third_party` | refused |
| The same, `ANTHROPIC_BASE_URL` or `CLAUDE_CODE_DISABLE_FEATURE_FLAGS` exported | 0 | `claude.ai` | **passes**: a limit |
| The same, `disableRemoteControl: true` in the repository | 0 | `claude.ai` | the switch row refuses it |
| The same, `ANTHROPIC_AUTH_TOKEN` in the `env` of `.claude/settings.json`, repository not trusted (2 runs) | 0 | `claude.ai` | **the login check passes**: a limit. The trust check refuses the repository |
| No login | **1** | `none`, in the same JSON | refused |
| A Console key kept by `/login` | 0 | `api_key` | refused |
| `ANTHROPIC_API_KEY` in the `env` of any of the three files | 1 | `none`: the key is emptied | refused, for want of a login |
| `apiKeyHelper` in any of the three files | 0 | `api_key_helper` | refused |
| `ANTHROPIC_AUTH_TOKEN` in the `env` of the owner's file | 0 | `oauth_token` | refused |
| The same in a file of the trusted repository | 1 | `none`: the token is not seen | refused, for want of a login |
| `CLAUDE_CODE_USE_BEDROCK` in the `env` of any of the three files | 0 | `third_party` | refused |

- "No login" exits 1 and still answers. So the login alone decides, whatever the exit is.
- The JSON holds the email of a `claude.ai` login. A problem shows the value of `authMethod` alone. The whole text is shown only when that field is not there.
- The full settings of a session give the same answer as this `env` alone (one run, with a key exported).

### The two rows

```ts
// src/session-settings.ts. The key can also come from the supervisor: only the settings of the session empty it.
export const NO_API_KEY = { ANTHROPIC_API_KEY: '' };
//   env: { [STATE_DIR_VARIABLE]: stateDir, ...NO_API_KEY }     in sessionSettings and in probeSettings

// src/preflight.ts
const LOGIN = /"authMethod":\s*"([^"]*)"/;
const SWITCHED_OFF = /"disableRemoteControl"\s*:\s*true/;

const loginFailure = ({ claude, project }: Preflight): Failure | undefined => {
  const settings = JSON.stringify({ env: NO_API_KEY });
  const answer = answerOf(claude, ['--settings', settings, 'auth', 'status'], project.path);
  const login = LOGIN.exec(answer.stdout)?.[1];
  if (login === SUBSCRIPTION) return undefined;
  …                                        // the two failures below
};
const switchFailure = ({ project, userHome }: Preflight): Failure | undefined => { … }; // textOf on the three files
```

| State | Problem | Fix |
|---|---|---|
| Another login, or none | `Remote Control needs the login claude.ai, and claude auth status says <login>` | `remove apiKeyHelper, ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_OAUTH_TOKEN and CLAUDE_CODE_USE_* from the shell, ~/.claude/settings.json, .claude/settings.json and .claude/settings.local.json, then claude auth login if another login is still named` |
| No `authMethod` in the answer | `claude does not say its login: <its text>` | `claude update, then craftory preflight`, or `install claude` |
| The key in one or more files | `Remote Control is turned off in <file> and <file>` | `remove this key from each file named`, then the line `"disableRemoteControl": true` |

- The three files are `<userHome>/.claude/settings.json`, `<checkout>/.claude/settings.json` and `<checkout>/.claude/settings.local.json`: those SAF-7 names. By the docs, a `true` in any of them wins, whatever the others say.
- `Preflight` gets `userHome`, which `Invocation` already has.
- The two rows come last in `failuresOf`: the order of the others does not move.
- `remoteControlAtStartup: false` is no failure: the flag beats it (`docs/probes/F-034.md`, D).

### The launch

```ts
// src/session-host.ts. Remote Control takes an optional name: an option must follow it, never the prompt.
export const sessionArgs = (name: string, settings: SessionSettings): readonly string[] =>
  ['--name', name, '--remote-control', '--settings', JSON.stringify(settings)];
```

`launchSession` passes `[...sessionArgs(name, launch.settings), prompt]`, the check session passes `sessionArgs(name, settings)`. So the check tries the options of a real launch.
A CLI that refuses the flag fails check 1, `claude starts no background session: <its text>`, whose fix is there already. An unknown option gives exit 1 and `error: unknown option '…'` (seen with `auth status`, not with `--bg`).

| File | Change |
|---|---|
| `src/session-settings.ts` | `NO_API_KEY`, in both settings |
| `src/session-host.ts`, `src/cli-check.ts` | `sessionArgs`, used by both |
| `src/preflight.ts` | `userHome`, `loginFailure`, `switchFailure` |
| `src/cli.ts` | `runPreflight` passes `userHome` |
| `docs/PRD.md`, SAF-7 | One clause: the emptied `ANTHROPIC_API_KEY` is a second exception to "removes none" (ASK-3 already says it) |

`src/estimate-settings.ts` does not change: it holds the estimates of a project and launches nothing.

### The limits

- **A pass does not prove that the channel is on.** The listing does not show it. With no eligible login, the flag starts a session with Remote Control off and no error (docs).
- **Not looked at:** managed settings, the policy of an organisation, `ANTHROPIC_BASE_URL`, and `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, `CLAUDE_CODE_DISABLE_FEATURE_FLAGS` or `DISABLE_GROWTHBOOK`. By the docs, each can turn Remote Control off.
- **`ANTHROPIC_AUTH_TOKEN` and `apiKeyHelper` were not tried in a session.** Preflight refuses what `auth status` names. It reads the shell of preflight, not the supervisor:
  a token that only the supervisor holds passes; one that only the shell holds is refused, though the session may not get it. After the fix, a supervisor that runs keeps its copy until it exits.
- **A token in a settings file of the repository is not seen.** With a `claude.ai` login, the login check passes.
  Measured with `auth status`: with the login, in a repository not trusted; in a trusted one, in a home with no login.
  Not tried: the login and a trusted repository together, and whether a session takes the token. No session was started.
- What a `--bg` launch does under `disableRemoteControl` was not tried. The docs say that the flag is refused.
- The owner's file is looked for in `~/.claude`: a `CLAUDE_CONFIG_DIR` is not followed.
- The switch is found by its text. A key of that name nested elsewhere is a false failure.
- `claude auth login` was not run as a fix. Removing the exported token gives `claude.ai` back.
- `start` does not look at the login (R-262): a login that changes after preflight is not seen.
- A pass kept in `cli-check.json` before this change did not try the flag. `craftory preflight` tries it. Else a CLI that refuses it fails the launch, with its text.
- A session launched before this change keeps its old options when it is resumed.
- By the docs, the commands of a session inherit the empty key. A project whose tests need it must get it another way.
- The check session has Remote Control on for a few seconds: it may show in the Claude app.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | The settings under which preflight reads the login | (a) The shared `env` that empties the key, alone · (b) The whole `sessionSettings` · (c) `probeSettings` | (a) | The rest of the settings is hooks and a state directory, and says nothing of a login; both gave the same answer. (b) and (c) need a directory that preflight does not have. One constant keeps the launch and the check equal. Level: mechanics. Trade-off: settings-of-the-login-check -> shared-env. Basis: BRIEF(under those same settings), DOCTRINE(D-1). |
| C2 | What a refused login shows | (a) The value of `authMethod` and one fix for all · (b) The whole answer · (c) One fix for each login | (a) | (b) can print the email of the owner. (c) is a table for logins never seen in use; the value shown tells which part of the fix to use, as for `gh`. Level: contract. Trade-off: showing-a-refused-login -> its-name-and-one-fix. Basis: PRECEDENT(sign-of-a-login, R-260), DOCTRINE(D-1). |
| C3 | The check of the channel in the settings | (a) `disableRemoteControl: true`, found by an expression in the three files · (b) The same, and the variables that turn the feature off · (c) No check, a stated limit | (a) | The item asks for a failure that names the file and the lines, so (c) fails it. It is the one setting made to turn the flag off. (b) covers part of a list that the shell and the managed settings also feed: none was seen, and they are stated. The cost: preflight can pass with no route. Level: story. Trade-off: channel-turned-off -> one-key-in-three-files. Basis: BRIEF(its fix is the file and the lines to change), PRD(SAF-7), PRECEDENT(reading-one-key, R-259), DOCTRINE(D-1). |
| C4 | The check of the flag | (a) The check session carries it · (b) (a), and `bridgeSessionId` read in `~/.claude/jobs/<id>/state.json` · (c) The text of `claude --help` | (a) | It proves that a `--bg` launch takes the flag. (b) would prove the channel, but rests on an undocumented file: a change of it would refuse each start on a sound CLI. (c) says nothing of `--bg`: the help describes an interactive session. The cost: a flag taken and not obeyed passes. Level: story. Trade-off: sign-of-the-remote-control-flag -> launch-accepts-it. Basis: PRD(SES-7), R-267, DOCTRINE(D-1). |
| C5 | Where the flag is written | (a) `sessionArgs`, shared by the launch and the check · (b) In each of the two lists | (a) | With (b) the check can try other options than the launch. Level: mechanics. Trade-off: session-calls-of-the-cli-probe -> shared-pieces. Basis: R-274. |
| C6 | How the owner's settings file is found | (a) `userHome`, given by the caller · (b) `CLAUDE_CONFIG_DIR`, else the home · (c) `configDirectory` in the answer of `auth status` | (a) | (b) reads a path from the environment. (c) ties the two rows together, and an answer without the field would skip the file in silence. The cost: a moved configuration is not looked at. Level: mechanics. Trade-off: place-of-the-owner-settings -> user-home. Basis: DOCTRINE(D-3), R-062, DOCTRINE(D-1). |
| C7 | `ANTHROPIC_AUTH_TOKEN` and `apiKeyHelper` | (a) Refused by the login row, the rest stated · (b) Emptied at each launch, as the key | (a) | The ruling empties one variable, and an empty value was proven for that one only. The cost: an exported token must be removed even when the session would not get it. Level: story. Trade-off: other-logins-above-the-subscription -> refused-by-preflight. Basis: BRIEF(refuses any login other than claude.ai), DOCTRINE(D-1). |
| C8 | 2.1.356 in the declared versions | (a) It stays · (b) It leaves, since the flag was not tried on it | (a) | It has the proofs that R-268 lists, and that list decides a warning only: the check session tries the flag on it as on any version. The flag was taken with `--bg` on 2.1.337 (the record of PB1) and 2.1.358. Level: contract. Trade-off: declared-cli-versions -> list-with-a-proof. Basis: R-268, DOCTRINE(D-1). |

No row asks the owner.

## Test strategy

Vitest, Given/When/Then, `sut`. Mutation on the changed lines. No live session.
The first red test: a launch whose arguments hold `--remote-control` between the name and `--settings`.

| File | What it proves |
|---|---|
| `test/session-host.test.ts` | The exact arguments of a launch, the flag followed by `--settings`. A resume does not change |
| `test/session-settings.test.ts`, `test/craft.test.ts` | The `env` of both settings, written by hand: the state directory and the empty key, nothing else |
| `test/cli-check.test.ts` | The check session carries the flag; its resume does not |
| `test/preflight.test.ts` | **Login:** `claude.ai` passes. `none` with exit 1, `oauth_token`, `api_key`, `api_key_helper` and `third_party` fail with the exact problem and fix. An unknown command and a JSON with no `authMethod` show the text; no claude gives `install claude` |
| | An email beside another login is not in the failure |
| | The recorded call holds `--settings`, the empty key, `auth` and `status`, in the checkout |
| | **An exported key:** `ANTHROPIC_API_KEY` is stubbed in the environment, and the stub answers `api_key` unless its settings empty the key. Then there is no failure |
| | **Switch:** each of the three files alone, two at once, `false`, another key, no file |
| `test/cli.test.ts` | A file in the user's home that turns the channel off is one row, and its line is printed raw |

**What moves in the test doubles**

- `answerClaude` (`test/claude.ts`) writes its arguments in JSON with no escape: the quotes of `--settings` would break `calls`. Its `args=` line becomes, tried in `sh`:
  `args=$(for word in "$@"; do printf '"%s",' "$(printf %s "$word" | sed 's/["\\]/\\&/g')"; done)`
- Both stubs dispatch on `$1`, which is `--settings` here: the answer key is `'--settings'`. No launch starts with it, they start with `--bg`.
  It is added to `listing` and `listedBy` in `test/preflight.test.ts`, and to `answers` of the preflight block in `test/cli.test.ts`.
- `asked` in `test/preflight.test.ts` gets `userHome`, a folder of its own under the root. The tests that list the calls, or the fixes with no claude, get one more entry.
- `test/claude-stub.ts` and `test/scene.ts` do not change: the name stays at `args[2]`, and `--settings` stays last but one in a check session.

## Out of scope

- Proving that a question reaches the phone: F-041, live.
- The login looked at by `start`: R-262.
- The other causes in the limits: none was seen.
