# Plan — remote-control-on-subscription

> Source: design doc `docs/design/remote-control-on-subscription.md` · Rulings `R-306 to R-314`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree and one PR.

```
Part 1  NO_API_KEY in the env of both settings                      R2
Part 2  sessionArgs, with --remote-control, for launch and check    R1
Part 3  preflight: the login row, the switch row, cli.ts, the PRD   R3 to R6
```

The launch is two parts, not one: it edits seven files, and the ceiling is six.
The code below was built in a throwaway copy, in this order. Each RED reason is the one observed.

Rules, for each part:

- Write the RED tests of a cycle, see each stated failure, then write its GREEN. A `GUARD` passes already.
- Vitest does not check types: at a RED the type check can fail. The gate runs at the end of the part.
- Never run the real `claude` or `gh`, nor `craftory.ts` by hand. No live session.
- No backlog, ruling, phase or probe number in code, comments, test titles or the commit.
  Ids as fixture data are fine. No suppression comment, no `any`.
- A function has at most 20 lines, a nesting of at most 2, and no boolean parameter. A comment only says why.
- Titles are Given/When/Then, the body is AAA, the subject is `sut`.
- Every new export is **internal**: the package is private and has no barrel. No surface gate to pay.
- Stage the files of the part by name. The commit is one line, with no body and no trailer.
- Two `Error:` texts in the output of test/cli.test.ts (`no project is registered at …`, `nothing changed: …`)
  are printed by present tests. They are no failure.

## Part 1 — each launch empties the API key

### Context

- `src/session-settings.ts`: `probeSettings` (line 71) and `sessionSettings` (line 80) each build
  `env: { [STATE_DIR_VARIABLE]: … }` (lines 75 and 94). `SessionSettings.env` is a record of strings: no type changes.
- `test/session-settings.test.ts`: the exact env at line 144 (`describe('sessionSettings')`), the names at
  line 198 (same block, "craftory's additions only"), the exact env at line 458 (`describe('probeSettings')`).
- `test/craft.test.ts`: the exact env at line 236, in the `it.each(LAUNCHES)` "the settings hold the state directory…".
- No other test holds the env to one name (grep of `CRAFT_DRIVER_STATE` in test). The stubs read that one key.
- src/estimate-settings.ts does not change: it launches nothing. The launch environment does not change either.
- `NO_API_KEY` is exported since preflight uses it in Part 3. Internal.

### TDD steps

1. RED — change the four present expectations, by hand, with no import of the constant:
   - lines 144 and 458: `env: { CRAFT_DRIVER_STATE: STATE_DIR, ANTHROPIC_API_KEY: '' }`, and the same with `DIRECTORY`.
   - line 198: `toEqual(['CRAFT_DRIVER_STATE', 'ANTHROPIC_API_KEY'])`.
   - test/craft.test.ts line 236: `toEqual({ CRAFT_DRIVER_STATE: launch.stateDir, ANTHROPIC_API_KEY: '' })`.

   Expected: 6 tests fail (3 and 3), since the env holds `CRAFT_DRIVER_STATE` alone.
2. GREEN — in src/session-settings.ts, after `STATE_DIR_VARIABLE`:

   ```ts
   // The key can also come from the supervisor: only the settings of the session empty it.
   export const NO_API_KEY = { ANTHROPIC_API_KEY: '' };
   ```

   then `env: { [STATE_DIR_VARIABLE]: directory, ...NO_API_KEY }` in `probeSettings`
   and `env: { [STATE_DIR_VARIABLE]: stateDir, ...NO_API_KEY }` in `sessionSettings`.
3. REFACTOR — none.

### Gate

Run the three in parallel. All must pass.

```
npm run typecheck
npm run lint
npx vitest run test/session-settings.test.ts test/craft.test.ts
```

### Commit

`feat: launch each session with no API key`

## Part 2 — each launch carries the flag

### Context

- `src/session-host.ts`: `launchSession` (line 176) builds `['--name', name, '--settings', settings, prompt]`
  (lines 179 and 180). `resumeSession` (line 163) does not change: the CLI reuses the saved options.
- `src/cli-check.ts`: `launch` (line 159) builds `['--name', name, '--settings', JSON.stringify(settings)]`
  (line 166). Its import from ./session-host.ts is at line 9.
- `test/session-host.test.ts`: `describe('launchSession')`, the exact arguments at lines 145 to 152.
- `test/cli-check.test.ts`: the exact calls at line 153, in the `it.each(['faithful', 'late'])` "Given a sound CLI in mode %s".
- The flag takes an optional name: with the prompt just after it, the prompt would be that name.
- test/claude-stub.ts, test/scene.ts and test/session.ts do not change: the name stays at `args[2]`, the
  settings are found by `indexOf('--settings')`, and `--settings` stays last but one in a check session.
- No other test holds the arguments of a launch (grep of `'--bg'` and `'--settings'` in test). The other lists are resumes.
- `sessionArgs` is exported for src/cli-check.ts. Internal.

### TDD steps

1. RED — add `'--remote-control',` between the name and `'--settings'` in both lists:
   test/session-host.test.ts after `FIRST_NAME,`, test/cli-check.test.ts after `'toy-check'`.
   Expected: 3 tests fail (1 and 2), since the call has no `--remote-control`.
2. GUARD — the resumes at test/session-host.test.ts line 284 and test/cli-check.test.ts line 155 hold their
   exact arguments with no flag. They pass before and after: do not touch them.
3. GREEN — in src/session-host.ts, above `launchSession`:

   ```ts
   // Remote Control takes an optional name: an option must follow it, never the prompt.
   export const sessionArgs = (
     name: string,
     settings: SessionSettings,
   ): readonly string[] => [
     '--name',
     name,
     '--remote-control',
     '--settings',
     JSON.stringify(settings),
   ];
   ```

   In `launchSession`, the lines `const settings` and `const args` become
   `const args = [...sessionArgs(name, launch.settings), prompt];`.
   In `launch` of src/cli-check.ts, `const args` goes away, and the `try` returns
   `background(claude, project.path, sessionArgs(name, settings))`. Keep the comment on the missing prompt above the `try`.
4. REFACTOR — none.

### Gate

Run the three in parallel. All must pass.

```
npm run typecheck
npm run lint
npx vitest run test/session-host.test.ts test/cli-check.test.ts test/cleanup.test.ts test/craft.test.ts
```

### Commit

`feat: launch each session with Remote Control on`

## Part 3 — preflight checks the login and the channel

### Context

- `test/claude.ts`: `answerClaude` (line 67). Its `args=` line (71) writes each word in JSON with no escape: the
  quotes of a `--settings` value break `calls`. The stub dispatches on `$1`, so the answer key of the login is `'--settings'`.
- `test/preflight.test.ts`: `listing` (62), `answers` (66), `asked` (71), `beforeEach` (82), the order of the
  checks (110), the calls in the checkout (136), the calls with another engine (291), `listedBy` (294), the fixes
  with no claude (353). `describe('trust')` goes through `listing`, so it gets the login from there.
- `src/preflight.ts`: `Preflight` (8), the constants (39 to 50), `answerOf` (67), `fixOf` (81), `textOf` (189), `failuresOf` (216).
- `src/cli.ts`: `runPreflight` (262). `Invocation.userHome` is there already (66).
- `test/cli.test.ts`: `describe('preflight')` (2178), its `answers` (2179). `invocation` gives `userHome: root`,
  and the entry runs with `HOME: root`.
- `docs/PRD.md`: SAF-7, lines 526 to 534.
- `NO_API_KEY` comes from src/session-settings.ts (Part 1).
- `Preflight` has one caller in src, `runPreflight`. The new field is internal.
- `claude auth status` exits 1 with no login and still prints its JSON: read `authMethod` whatever the exit is.
  The answer can hold the email of the owner: a refused login shows the value of `authMethod` alone.

### TDD steps

**Cycle 1, the login**

1. The double, first, with no new test. In `answerClaude`, the `args=` line becomes:

   ```ts
   // A word can be a JSON text: its quotes are escaped in the record.
   String.raw`args=$(for word in "$@"; do printf '"%s",' "$(printf %s "$word" | sed 's/["\\]/\\&/g')"; done)`,
   ```

   GUARD: test/preflight.test.ts, test/cli-check.test.ts and test/status-view.test.ts pass before and after.
2. RED — in test/preflight.test.ts, import `readFileSync` too, and add above `DRIVER_CONTRACT`:

   ```ts
   const LOGIN = '--settings';
   const SUBSCRIPTION = '{"loggedIn":true,"authMethod":"claude.ai"}\n';
   const NO_KEY = '{"env":{"ANTHROPIC_API_KEY":""}}';
   const LOGIN_CALL = [LOGIN, NO_KEY, 'auth', 'status'];
   const LOGIN_FIX = '…'; // the text of USE_SUBSCRIPTION below, written by hand in full
   ```

   Give the login to the sound doubles: `[LOGIN]: { text: SUBSCRIPTION }` in `listing`, and in `listedBy` just
   before `...answered`. Then change four present tests:

   | Test | One more entry, last | Fails since |
   |---|---|---|
   | the order of the checks (110) | `"claude does not say its login: error: unknown command '--settings'\n"` | 6 problems, not 7 |
   | the calls in the checkout (136) | `{ args: LOGIN_CALL, cwd: checkout }` | 2 calls, not 3 |
   | another engine (291) | `LOGIN_CALL` | 1 call, not 2 |
   | no claude on the machine (353) | `'install claude'` | 2 fixes, not 3 |

   Add this block before `describe('remote')`. Its first two `it.each` fail (6 and 2 cases): the failures are `[]`.
   The last test, on the exported key, is a GUARD: with no login row there is no failure. After the GREEN,
   it fails if the settings do not empty the key.

   ```ts
   describe('login', () => {
     const answeredBy = (login: Answers): Preflight => ({
       ...asked(),
       claude: answerClaude(root, {
         [TRUST]: { text: TRUSTED },
         plugin: { text: JSON.stringify([plugin()]) },
         ...login,
       }),
     });

     it.each([
       { login: 'none', status: 1 },
       { login: 'oauth_token', status: 0 },
       { login: 'api_key', status: 0 },
       { login: 'api_key_helper', status: 0 },
       { login: 'third_party', status: 0 },
       { login: 'claude.ai', status: 1 },
     ])(
       'Given a claude that exits $status on the login $login, When the project is checked, Then the failure names that login alone',
       ({ login, status }) => {
         // Arrange
         const sut = failuresOf;
         const text = JSON.stringify(
           { email: 'owner@example.test', authMethod: login },
           undefined,
           2,
         );

         // Act
         const failures = sut(answeredBy({ [LOGIN]: { text, status } }));

         // Assert
         expect(failures).toEqual([
           {
             problem: `Remote Control needs the login claude.ai, and claude auth status says ${login}`,
             fix: LOGIN_FIX,
           },
         ]);
       },
     );

     it.each([
       {
         given: 'an unknown command',
         answers: {},
         text: "error: unknown command '--settings'\n",
       },
       {
         given: 'a JSON with no login',
         answers: { [LOGIN]: { text: '{"loggedIn":true}' } },
         text: '{"loggedIn":true}',
       },
     ])(
       'Given a claude that answers $given, When the login is checked, Then the failure shows its text',
       ({ answers, text }) => {
         // Arrange
         const sut = failuresOf;

         // Act
         const failures = sut(answeredBy(answers));

         // Assert
         expect(failures).toEqual([
           {
             problem: `claude does not say its login: ${text}`,
             fix: 'claude update, then craftory preflight',
           },
         ]);
       },
     );

     it('Given an exported API key, When the login is asked under settings that empty it, Then there is no failure', () => {
       // Arrange
       const sut = failuresOf;
       vi.stubEnv('ANTHROPIC_API_KEY', 'exported');
       const order = answeredBy({
         [LOGIN]: { text: '{"authMethod":"api_key"}' },
       });
       const emptied = `[ "$ANTHROPIC_API_KEY" = exported ] && [ "$2" = '${NO_KEY}' ] && echo '{"authMethod":"claude.ai"}' && exit 0`;
       const stub = readFileSync(order.claude, 'utf8');
       writeFileSync(
         order.claude,
         stub.replace('#!/bin/sh', () => `#!/bin/sh\n${emptied}`),
       );

       // Act
       const failures = sut(order);

       // Assert
       expect(failures).toEqual([]);
     });
   });
   ```

   In test/cli.test.ts, `answers` of the preflight block gets `'--settings': { text: '{"authMethod":"claude.ai"}' }`.
   It changes nothing yet. Without it, the GREEN breaks that block.
   Expected in all: 12 tests fail.
3. GREEN — in src/preflight.ts, import `NO_API_KEY` from `./session-settings.ts`, add the constants, then the
   function above `failuresOf`, and `loginFailure(asked)` last in `failuresOf`:

   ```ts
   const SUBSCRIPTION = 'claude.ai';
   const LOGIN = /"authMethod":\s*"([^"]*)"/;
   const USE_SUBSCRIPTION =
     'remove apiKeyHelper, ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_OAUTH_TOKEN and CLAUDE_CODE_USE_* from the shell, ~/.claude/settings.json, .claude/settings.json and .claude/settings.local.json, then claude auth login if another login is still named';

   const loginFailure = ({ claude, project }: Preflight): Failure | undefined => {
     const settings = JSON.stringify({ env: NO_API_KEY });
     const args = ['--settings', settings, 'auth', 'status'];
     const answer = answerOf(claude, args, project.path);
     const login = LOGIN.exec(answer.stdout)?.[1];
     if (login === undefined)
       return {
         problem: `claude does not say its login: ${answer.text}`,
         fix: fixOf(answer, 'claude', UPDATE_CLAUDE),
       };
     if (answer.succeeded && login === SUBSCRIPTION) return undefined;
     // The login alone: the whole answer can hold the email of the owner.
     return {
       problem: `Remote Control needs the login ${SUBSCRIPTION}, and claude auth status says ${login}`,
       fix: USE_SUBSCRIPTION,
     };
   };
   ```

**Cycle 2, the switch**

4. RED — in test/preflight.test.ts:
   - Above `DRIVER_CONTRACT`: `const SWITCHED_OFF = '{\n  "disableRemoteControl": true\n}\n';`
   - `asked` gets `userHome: folder('user'),` before `...changed`. `beforeEach` makes `join(folder('user'), '.claude')`, recursive.
   - Above `writeManifest`:

     ```ts
     const settingsFiles = () => ({
       owner: join(folder('user'), '.claude/settings.json'),
       repository: join(checkout, '.claude/settings.json'),
       local: join(checkout, '.claude/settings.local.json'),
     });
     ```

   - The order of the checks (110): write `SWITCHED_OFF` in `settingsFiles().local` in the Arrange, and expect one
     more problem, last: `` `Remote Control is turned off in ${settingsFiles().local}` ``.
   - This block before `describe('remote')`. The first two `it.each` fail (4 and 2 cases): the failures are `[]`.
     The last `it.each` is a GUARD: nothing reads the settings files yet. No file at all is the sound project (99), a GUARD too.

     ```ts
     describe('switch', () => {
       it.each([
         { files: ['owner'] },
         { files: ['repository'] },
         { files: ['local'] },
         { files: ['owner', 'local'] },
       ] as const)(
         'Given Remote Control turned off in the settings of $files, When the project is checked, Then one failure names each file and the line to remove',
         ({ files }) => {
           // Arrange
           const sut = failuresOf;
           const paths = files.map((file) => settingsFiles()[file]);
           for (const path of paths) writeFileSync(path, SWITCHED_OFF);

           // Act
           const failures = sut(asked());

           // Assert
           expect(failures).toEqual([
             {
               problem: `Remote Control is turned off in ${paths.join(' and ')}`,
               fix: 'remove this key from each file named',
               lines: ['"disableRemoteControl": true'],
             },
           ]);
         },
       );

       it.each([
         '{"disableRemoteControl":true}',
         '{"disableRemoteControl" : true}',
       ])(
         'Given a settings file that spaces the key as %s, When the project is checked, Then it is a failure',
         (text) => {
           // Arrange
           const sut = failuresOf;
           writeFileSync(settingsFiles().repository, text);

           // Act
           const failures = sut(asked());

           // Assert
           expect(failures).toHaveLength(1);
         },
       );

       it.each([
         '{"disableRemoteControl": false}',
         '{"remoteControlAtStartup": false, "disableAllHooks": true}',
       ])(
         'Given a settings file that holds %s, When the project is checked, Then there is no failure',
         (text) => {
           // Arrange
           const sut = failuresOf;
           writeFileSync(settingsFiles().repository, text);

           // Act
           const failures = sut(asked());

           // Assert
           expect(failures).toEqual([]);
         },
       );
     });
     ```

   In test/cli.test.ts, before "Given a refusal of gh that holds control characters". It fails since preflight
   resolves instead of rejecting:

   ```ts
   it('Given Remote Control turned off in the home of the user, When preflight runs, Then its row names the file and its line is printed as it is', async () => {
     // Arrange
     const sut = preflight;
     writeManifest(...DECLARATION.slice(1));
     await invoke(...INIT);
     const file = join(root, '.claude/settings.json');
     mkdirSync(join(root, '.claude'));
     writeFileSync(file, '{"disableRemoteControl": true}');
     print.mockClear();

     // Act / Assert
     await expect(sut()).rejects.toThrow('preflight: failed checks: 1');
     expect(print.mock.calls).toEqual([
       [`Remote Control is turned off in ${file}`],
       ['  fix: remove this key from each file named'],
       ['"disableRemoteControl": true'],
     ]);
   });
   ```

   Expected in all: 8 tests fail.
5. GREEN — in src/preflight.ts, `readonly userHome: string;` in `Preflight`, the constant beside `LOGIN`, the two
   functions above `failuresOf`, and `switchFailure(asked)` last in `failuresOf`:

   ```ts
   const SWITCHED_OFF = /"disableRemoteControl"\s*:\s*true/;

   // A `true` in any of them turns the channel off, whatever the others say.
   const settingsFilesOf = ({
     project,
     userHome,
   }: Preflight): readonly string[] => [
     join(userHome, '.claude/settings.json'),
     join(project.path, '.claude/settings.json'),
     join(project.path, '.claude/settings.local.json'),
   ];

   const switchFailure = (asked: Preflight): Failure | undefined => {
     const files = settingsFilesOf(asked).filter((file) =>
       SWITCHED_OFF.test(textOf(file)),
     );
     if (files.length === 0) return undefined;
     return {
       problem: `Remote Control is turned off in ${files.join(' and ')}`,
       fix: 'remove this key from each file named',
       lines: ['"disableRemoteControl": true'],
     };
   };
   ```

   In `runPreflight` of src/cli.ts, take `userHome` from the invocation and pass it:
   `failuresOf({ claude, gh, node, project, userHome })`.
6. REFACTOR — none in the code. In SAF-7 of docs/PRD.md, "with one exception: it keeps hooks on where a file sets
   `disableAllHooks`, or the guard would be off." becomes:

   > with two exceptions: it keeps hooks on where a file sets `disableAllHooks`, or the guard would be off,
   > and it empties `ANTHROPIC_API_KEY`, or a key would take the session off its channel (ASK-3).

   Wrap at the width of the paragraph. Change nothing else there.

### Gate

Run the three in parallel. All must pass.

```
npm run typecheck
npm run lint
npx vitest run test/preflight.test.ts test/cli.test.ts test/cli-check.test.ts test/status-view.test.ts
```

### Commit

`feat: check the login and the channel of a project in preflight`
