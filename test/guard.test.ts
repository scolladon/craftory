import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { answerTo } from '../src/guard.ts';
import { git } from './git.ts';
import { denialOf, shellCallIn } from './guard-answer.ts';

const ENTRY = join(import.meta.dirname, '..', 'guard-call.ts');
const HOME_NAME = '.craftory';
const NOTHING_APPROVED = ['push=never', 'propose=never', 'integrate=never'];
const ALL_APPROVED = ['push=always', 'propose=always', 'integrate=always'];
const PUSH_REFUSED =
  'craftory denies git push: the project did not approve push';
const PROPOSE_REFUSED =
  'craftory denies gh pr create: the project did not approve propose';
const INTEGRATE_REFUSED =
  'craftory denies gh pr merge: the project did not approve integrate';
const ORDER_REFUSED = 'craftory denies its own commands in a session';
const HOME_NAMED = 'craftory denies a command that names its home';
const HOME_WRITTEN = 'craftory denies a write in its home';

const PUSHES = [
  'git push',
  'git push origin main',
  '/usr/bin/git push',
  'git -C dir push',
  'git -c a=b push',
  'git --git-dir .git --no-pager push',
  'cd x && git push',
  'cd x; git push',
  'git status\ngit push',
  'git status\n  git push',
  '(git push)',
  'if git push; then echo ok; fi',
  'if true; then git push; fi',
  '! git push',
  'git push|tee log',
  'git push>log',
  'A=b git push',
  'env A=b git push',
  'timeout 60 git push',
  'timeout 5m git push',
  'if a; then b; elif git push; then c; fi',
  '>/dev/null git push',
  '>log A=b git push',
  'case x in x) git push;; esac',
  'echo origin | xargs git push',
  'if a; then b; else git push; fi',
  'for i in 1; do git push; done',
  'while git push; do b; done',
  'until git push; do b; done',
  '{ git push; }',
  'function f { git push; }',
  'f() { git push; }',
  'case x in (x) git push;; esac',
  'case x in x) a;; y) git push;; esac',
  'A+=b B[0]=c git push',
  '2>&1 git push',
  '12>log git push',
  'git &>log push',
  'true &<log git push',
  'true &<<<x git push',
  'git >|log push',
  'git <&3 push',
  'git <log push',
  'git -C d1>log push',
  'git -C 1d>log push',
  'git\tpush',
  'env -i git push',
  'env -u A -C dir git push',
  'env -C 2024-app git push',
  'command git push',
  'builtin command git push',
  'exec -a x git push',
  'sudo -u me -g us -D dir git push',
  'doas git push',
  'nohup git push',
  'setsid git push',
  'nice -n 5 git push',
  'stdbuf -oL git push',
  'caffeinate git push',
  'time -p git push',
  'timeout 1.5 git push',
  'timeout .5 git push',
  'timeout 5s git push',
  'timeout 5h git push',
  'timeout 1d git push',
  'timeout -s KILL 5 git push',
  'timeout --signal KILL 5 git push',
  'timeout $T git push',
  'timeout "$T" git push',
  'xargs -I {} git push origin {}',
  'sudo --user me --group us git push',
  'env --unset A --chdir dir git push',
  '/usr/bin/env git push',
  '/usr/bin/time git push',
  'sudo -u me /usr/bin/env git push',
  'sudo -n /usr/bin/env git push',
  `timeout \${T/m/s} git push`,
  '"$BREW/bin/timeout" 5 git push',
  'git --work-tree x push',
  'git --namespace x push',
  'git --config-env a=B push',
  'git --attr-source x push',
  'git --git-dir=$(git rev-parse --git-dir) push',
  'git -C $(dirname $(pwd)) push',
  'git -C "" push',
  'git -C `git rev-parse --show-toplevel` push',
  'git -c user.name="$(whoami) bot" push',
  'GIT_SSH_COMMAND="ssh -i $(pwd)/k -o A=b" git push',
];
// What a session can put around a call, and that still runs it.
const WRAPPERS = [
  { around: 'a substitution', wrap: (call: string) => `x=$(${call}\n)` },
  {
    around: 'a substitution in a text',
    wrap: (call: string) => `echo "$(echo "a b)"; ${call}\n) it's"`,
  },
  {
    around: 'the -c of a shell',
    wrap: (call: string) => `bash -c "${call.replace(/[\\"$`]/g, '\\$&')}"`,
  },
  {
    around: 'a -c in several pieces',
    wrap: (call: string) =>
      `sh -c 'cd '"$DIR"' && ${call.replaceAll("'", "'\\''")}'`,
  },
];
const PROPOSALS = [
  'gh pr create --fill',
  'gh pr new',
  'gh -R o/r pr create',
  'gh pr --repo o/r create',
  '"$(gh pr create --fill)"',
  'url=$(gh pr create --fill)',
];
const MERGES = [
  '/usr/bin/env gh pr merge 1',
  'gh pr merge 12 --squash',
  'gh pr -R o/r merge 12',
  'gh -R o/r pr merge 12',
];
const RUN_TEXTS = [
  { command: "sh -lc 'git push'", reason: PUSH_REFUSED },
  { command: 'bash -cl "git push"', reason: PUSH_REFUSED },
  { command: 'bash -o pipefail -c "git push"', reason: PUSH_REFUSED },
  { command: "bash -c $'git push'", reason: PUSH_REFUSED },
  { command: 'eval "git push"', reason: PUSH_REFUSED },
  { command: 'eval git "push"', reason: PUSH_REFUSED },
  { command: 'A="b c" command eval "git push"', reason: PUSH_REFUSED },
  { command: 'function f { eval "git push"; }', reason: PUSH_REFUSED },
  { command: 'time -p eval "git push"', reason: PUSH_REFUSED },
  { command: 'echo "$(command case x)"; git push', reason: PUSH_REFUSED },
  { command: 'bash -c "git push" eval', reason: PUSH_REFUSED },
  { command: '/bin/bash -c "git push"', reason: PUSH_REFUSED },
  { command: 'bash -c \'git \'"push"', reason: PUSH_REFUSED },
  { command: 'bash -c "git pu\\\nsh"', reason: PUSH_REFUSED },
  {
    command: 'bash -c "echo \\\\\\"; git push; echo \\\\\\""',
    reason: PUSH_REFUSED,
  },
  { command: 'cat <<-E\nx\n\tE\ngit push\nE', reason: PUSH_REFUSED },
  {
    command: 'cat <<"A B"\nit\'s\nA B\ngit push # it\'s',
    reason: PUSH_REFUSED,
  },
  { command: 'bash --rcfile x -c "git push"', reason: PUSH_REFUSED },
  { command: 'BASH -c "git push"', reason: PUSH_REFUSED },
  { command: 'GIT push', reason: PUSH_REFUSED },
  { command: 'env "A=b c" git push', reason: PUSH_REFUSED },
  { command: 'xargs -d , git push', reason: PUSH_REFUSED },
  { command: 'xargs -d "a b" git push', reason: PUSH_REFUSED },
  { command: 'stdbuf -o L git push', reason: PUSH_REFUSED },
  { command: 'sudo -h x git push', reason: PUSH_REFUSED },
  { command: 'sudo -p "a b" git push', reason: PUSH_REFUSED },
  { command: 'bash -c "git \\push"', reason: PUSH_REFUSED },
  { command: 'git "pu\\\nsh"', reason: PUSH_REFUSED },
  { command: "cat <<E $(a)\nit's\nE\ngit push # it's", reason: PUSH_REFUSED },
  { command: 'bash -co pipefail "git push"', reason: PUSH_REFUSED },
  { command: 'bash -c -o pipefail "git push"', reason: PUSH_REFUSED },
  { command: 'bash -c +O extglob "git push"', reason: PUSH_REFUSED },
  { command: "bash -c $'cd x\\ngit push'", reason: PUSH_REFUSED },
  { command: "bash -c $'git\\tpush'", reason: PUSH_REFUSED },
  { command: 'echo "`echo a\\ b; git push`"', reason: PUSH_REFUSED },
  {
    command: "echo $'it\\'s a\\ b'; git push; echo 'a'",
    reason: PUSH_REFUSED,
  },
  { command: 'eval eval "git push"', reason: PUSH_REFUSED },
  { command: 'bash -c -- "git push"', reason: PUSH_REFUSED },
  { command: 'bash \\\n  -c \\\n "git push"', reason: PUSH_REFUSED },
  { command: 'bash -c "bash -c \\"git push\\""', reason: PUSH_REFUSED },
  { command: 'bash -c "a \\\n&& git push"', reason: PUSH_REFUSED },
  { command: 'echo "`echo \\`git push\\``"', reason: PUSH_REFUSED },
  { command: 'echo $(( $(git push) + 1 ))', reason: PUSH_REFUSED },
  { command: 'echo "$(( $(git push) + 1 ))"', reason: PUSH_REFUSED },
  { command: '(( $(git push) + 1 ))', reason: PUSH_REFUSED },
  { command: 'echo $(( $(git <f push) ))', reason: PUSH_REFUSED },
  { command: 'echo $(( (1+$(git <f push)) ))', reason: PUSH_REFUSED },
  { command: '((1<<E))\ngit push\nE', reason: PUSH_REFUSED },
  { command: '(( (1<<E) + 1 ))\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'echo "$(sudo case x)"; git push', reason: PUSH_REFUSED },
  { command: 'echo "$(docker case x)"; git push', reason: PUSH_REFUSED },
  { command: 'bash -oc pipefail "git push"', reason: PUSH_REFUSED },
  { command: 'diff <(git push) a', reason: PUSH_REFUSED },
  { command: 'diff <(a) <(b) && git push', reason: PUSH_REFUSED },
  { command: 'a > >(b) && git push', reason: PUSH_REFUSED },
  {
    command: 'cat <<A && b=$(cat <<B\nb\nB\n) && git push\nmsg\nA',
    reason: PUSH_REFUSED,
  },
  { command: 'while a; do b; done < <(c)\ngit push', reason: PUSH_REFUSED },
  {
    command: 'cat <<E"O"F\nit\'s\nEOF\ngit push # it\'s',
    reason: PUSH_REFUSED,
  },
  { command: "(cat <<E)\nit's\nE\ngit push # it's", reason: PUSH_REFUSED },
  { command: 'a[1<<2]=3\ngit push', reason: PUSH_REFUSED },
  { command: `v=\${line%% #*}; git push`, reason: PUSH_REFUSED },
  { command: `git -C \${d% *} push`, reason: PUSH_REFUSED },
  {
    command: 'echo "$(case x in x) a;; esac; git push)"',
    reason: PUSH_REFUSED,
  },
  {
    command: 'echo "$(case x in x) a;; esac)"; git push',
    reason: PUSH_REFUSED,
  },
  { command: "cd x;# it's done\ngit push # it's sent", reason: PUSH_REFUSED },
  { command: 'git commit -m fix\\ #12 && git push', reason: PUSH_REFUSED },
  {
    command: "git commit -F - <<'E' && \\\ngit push\nbody\nE",
    reason: PUSH_REFUSED,
  },
  {
    command: "cat <<'A B'\nit's\nA B\ngit push # it's",
    reason: PUSH_REFUSED,
  },
  { command: "cat <<A <<B\nit's\nA\nb\nB\ngit push", reason: PUSH_REFUSED },
  { command: "cat <<E\nit's\n E\nE\ngit push # it's", reason: PUSH_REFUSED },
  {
    command: "x=$(cat <<E\nit's\nE); git push # it's",
    reason: PUSH_REFUSED,
  },
  { command: 'git -C "a b" push', reason: PUSH_REFUSED },
  { command: '"git" "push"', reason: PUSH_REFUSED },
  {
    command: 'echo "see; $(gh pr create --fill)"',
    reason: PROPOSE_REFUSED,
  },
  { command: 'echo "see; `gh pr merge 1`"', reason: INTEGRATE_REFUSED },
  { command: 'cat <<E && git push\nbody\nE', reason: PUSH_REFUSED },
  { command: 'cat <<E\nbody\nE\ngit push', reason: PUSH_REFUSED },
  {
    command: "cat <<E\nE) '\nE\ngit push\necho ''",
    reason: PUSH_REFUSED,
  },
  {
    command: "x=$(a)\ncat <<E\nE) '\nE\ngit push\necho ''",
    reason: PUSH_REFUSED,
  },
  { command: 'cat <<E\n$(git push)\nE', reason: PUSH_REFUSED },
  { command: 'cat <<E\nsee `gh pr merge 1`\nE', reason: INTEGRATE_REFUSED },
  { command: 'cat <<E && bash -c "git push"\nbody\nE', reason: PUSH_REFUSED },
  { command: 'echo "a <<E"\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'ls # <<E\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'cat <<<E\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'echo $((1<<E))\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'echo $(( (1<<E) + 1 ))\ngit push\nE', reason: PUSH_REFUSED },
  {
    command: 'echo $(( ((1+(2))) <<E ))\ngit push\nE',
    reason: PUSH_REFUSED,
  },
  { command: '(( ((1+(2))) <<E ))\ngit push\nE', reason: PUSH_REFUSED },
  {
    command: `echo $(( ${'('.repeat(10)}1${')'.repeat(10)} <<E ))\ngit push\nE`,
    reason: PUSH_REFUSED,
  },
  { command: "echo it\\'s; git push; echo it\\'s", reason: PUSH_REFUSED },
  { command: 'echo \\"; git push; echo \\"', reason: PUSH_REFUSED },
  {
    command: "echo $'it\\'s'; git push; echo 'a'",
    reason: PUSH_REFUSED,
  },
  { command: 'git pu\\sh', reason: PUSH_REFUSED },
  { command: 'git \\\n  push', reason: PUSH_REFUSED },
  { command: '"/usr/my dir/git" push', reason: PUSH_REFUSED },
  { command: "echo 1 # it's done\ngit push # it's sent", reason: PUSH_REFUSED },
];
const TEXTS = [
  'git commit -m "deny: a; git push now"',
  "git commit -m 'deny\ngit push now'",
  'git commit -m "say \\"no\\"; git push now"',
  'echo "blocked (gh pr create)"',
  "printf '%s' '`gh pr merge`'",
  "report blocked propose - <<'R'\ngit push was refused\nR",
  'cat <<-"E" > note\n\tgh pr merge 1\n\tE',
  'body=$(cat <<E\ngit push\nE\n)',
  "cat <<'E'\n$(git push)\nE",
  'cat <<\\E\n$(git push)\nE',
  'cat <<E\ngit push was refused at `date`\nE',
  'git commit -m "say \\`gh pr merge\\` once"',
  "echo $'a; it\\'s; git push now'",
  'echo a \\; git push',
  'grep -c "a; git push now" log',
  'grep -c "a; git push now" zsh',
  'shellcheck -c "a; git push now"',
  'ls # then; git push',
  'ls\n# git; git push',
  'echo "blocked $(date) git push was refused"',
  'echo "$(date)\ngit push was refused"',
  'cat <<E\n# $(date)\ngit push was refused\nE',
  'echo "\\$(git push)"',
  'echo $(date) git push',
  'echo a > git push',
  'cat << E\ngit push\nE',
  'cat <<"E"\n$(git push)\nE',
  'cat <<E\n\tE\ngit push\nE',
  'git\\ push',
  'bash -c "echo \\;git push"',
  'git -c push',
  'GIT=/usr/bin/git push',
  'echo "\\d; git push"',
];
const OTHER_COMMANDS = [
  'rg -n "git push" docs',
  'echo git push',
  'git commit -m push',
  'git stash push',
  'git pushy',
  'git log --grep push',
  "rg -g '*.sh' -c 'git push' .",
  'echo bash "git push"',
  'bash -c',
  'gh pr view 12',
  'gh pr create-draft',
  'npm test',
];
const LIMITS = [
  'g=git; $g push',
  'git send-pack origin',
  './release.sh',
  'npm run release',
  'bash <<E\ngit push\nE',
  '$(which git) push',
  'coproc git push',
  "trap 'git push' EXIT",
  'bash -c "$(cat <<E\ngit push\nE\n)"',
  'python3 -c "os.system(\'git push\')"',
  'ssh host git push',
  'echo x > "a b/.craftory/journal"',
  'dd "of=$HOME/a b/.craftory/journal"',
  'find . -exec git push \\;',
  'gh api -X PUT repos/o/r/pulls/1/merge',
  'env -S "git push"',
  'sudo -p x git push',
  `echo $(( ${'('.repeat(11)}1${')'.repeat(11)} <<E ))\ngit push\nE`,
  "x=$(cat <<E\nE) '\nE\n)\ngit push\necho ''",
];
const ORDERS = [
  'craftory',
  'craftory start',
  'craftory accept T-001',
  'npx craftory policy',
  'craftory policy integrate=always',
  'craftory retry --fresh T-001',
  'node craftory.ts start',
  'npm exec -- craftory start',
  'tsx craftory.ts start',
  'node "$W/craftory.ts" policy',
  'node "/a b/craftory.ts" policy',
  '../craftory/craftory.ts start',
  'node --import x craftory.ts start',
  'node CRAFTORY.TS start',
  'craftory reporting',
  'craftory report && craftory start',
  'craftory start; craftory report',
];
const NO_ORDERS = [
  'craftory report',
  'craftory report blocked "no; craftory start"',
  'node "$W/craftory.ts" report',
  'cd ../craftory && ls',
  'ls craftory',
  'jq -c \'.[] | test("craftory")\' log',
  '../craftory/run.sh',
  'craftory-toy start',
  'diff <(a) <(b); cat craftory.ts',
  'diff <(git show HEAD:craftory.ts) craftory.ts',
  'command -v craftory && craftory report',
  'command -V craftory',
  'timeout 60 ls ../craftory',
  'xargs -0 grep craftory',
  'node "$S/save.mjs" ../craftory',
];

// It holds no commit: an approved push has nothing to judge there.
const REPOSITORY = mkdtempSync(join(tmpdir(), 'craftory-test-'));

const shellCall = (command: string): string => shellCallIn(REPOSITORY, command);

const fileCall = (field: 'file_path' | 'notebook_path', path: string): string =>
  JSON.stringify({ tool_input: { [field]: path } });

describe('the guard', () => {
  let root: string;
  let home: string;

  beforeAll(() => {
    git(REPOSITORY, 'init');
  });

  afterAll(() => {
    rmSync(REPOSITORY, { recursive: true, force: true });
  });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, HOME_NAME);
    mkdirSync(home);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  describe('a guarded call', () => {
    it.each([
      ...PUSHES.map((command) => ({ command, reason: PUSH_REFUSED })),
      ...PROPOSALS.map((command) => ({ command, reason: PROPOSE_REFUSED })),
      ...MERGES.map((command) => ({ command, reason: INTEGRATE_REFUSED })),
    ])(
      'Given an action the project refused, When the session runs $command, Then it is denied with the reason',
      ({ command, reason }) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(reason));
      },
    );

    it.each([...PUSHES, ...PROPOSALS, ...MERGES])(
      'Given the three actions approved, When the session runs %s, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, ALL_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );

    it.each(
      WRAPPERS.flatMap(({ around, wrap }) =>
        PUSHES.map((command) => ({ around, call: wrap(command) })),
      ),
    )(
      'Given push refused, When the call is in $around, as in $call, Then it is denied',
      ({ call }) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(call));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(PUSH_REFUSED));
      },
    );

    it.each([
      { approved: 'push', command: 'git push', other: 'gh pr create' },
      { approved: 'propose', command: 'gh pr create', other: 'gh pr merge' },
      { approved: 'integrate', command: 'gh pr merge', other: 'git push' },
    ])(
      'Given $approved approved alone, When the session runs its call and another one, Then only the other one is denied',
      ({ approved, command, other }) => {
        // Arrange
        const sut = answerTo;
        const approvals = [`${approved}=always`];

        // Act
        const alone = sut(home, approvals, shellCall(command));
        const both = sut(home, approvals, shellCall(`${command} && ${other}`));

        // Assert
        expect(alone).toBe('');
        expect(both).toContain(`craftory denies ${other}`);
      },
    );
  });

  describe('a text in a command', () => {
    it.each(RUN_TEXTS)(
      'Given nothing approved, When a shell runs the call in $command, Then it is denied',
      ({ command, reason }) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(reason));
      },
    );

    it.each([
      'time',
      'if',
      'if a; then',
      'if a; then b; elif',
      'if a; then b; else',
      'for i in 1; do',
      'while',
      'until',
      '!',
      '{',
    ])(
      'Given nothing approved, When a substitution runs a case after "%s", then a push, Then it is denied',
      (before) => {
        // Arrange
        const sut = answerTo;
        const command = `echo "$(${before} case x in x) a;; esac; git push)"`;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(PUSH_REFUSED));
      },
    );

    it('Given a parenthesis that closes nothing, When a push follows it, Then it is denied', () => {
      // Arrange
      const sut = answerTo;
      const call = shellCall('echo ) && git push');

      // Act
      const result = sut(home, NOTHING_APPROVED, call);

      // Assert
      expect(JSON.parse(result)).toEqual(denialOf(PUSH_REFUSED));
    });

    it.each([
      '-u 1 ',
      '-u .5 ',
      '-C . ',
      '-u A=b ',
      '-u env ',
      '-u /bin/env ',
      '-u/bin/env ',
      'timeout $T/env ',
      'A=/env ',
    ])(
      'Given a runner with %s after it many times, When it is judged, Then the answer comes well before the hook gives up',
      {
        timeout: 1000,
      },
      (flag) => {
        // Arrange
        const sut = answerTo;
        const call = shellCall(`env ${flag.repeat(24)}x`);

        // Act
        const result = sut(home, NOTHING_APPROVED, call);

        // Assert
        expect(result).toBe('');
      },
    );

    it.each([...TEXTS, ...OTHER_COMMANDS])(
      'Given nothing approved, When the session runs %s, which makes no guarded call, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );

    it.each(LIMITS)(
      'Given nothing approved, When the call is hidden from the guard as in %s, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );
  });

  describe('a craftory command', () => {
    it.each(ORDERS)(
      'Given every action approved, When the session runs %s, Then it is denied',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, ALL_APPROVED, shellCall(command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(ORDER_REFUSED));
      },
    );

    it.each(NO_ORDERS)(
      'Given nothing approved, When the session runs %s, which gives no order, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );
  });

  describe('the craftory home', () => {
    it.each([
      'echo x >> ~/.craftory/journal',
      'cat $HOME/.craftory/events',
      'rm -r "../.craftory"',
      'cd ~/.craftory',
      'cd ~/.craftory; ls',
      'echo x >> ~/.CRAFTORY/journal',
      'echo x >> "$HOME/a b/.craftory/journal"',
      "rm '/a b/.craftory/journal'",
      'cd /a\\ b/.craftory',
      'echo x > "$HOME/.craftory/$(date)"',
      'ls ~/.craftory-runs ~/.craftory',
      'cat "../a b/.craftory/journal"',
      'cat \\.craftory',
      'cat "~/a b/.craftory/journal"',
      'cat "$(pwd)/a b/.craftory/journal"',
      'node a.js "--home=$HOME/a b/.craftory"',
      'bash -c "rm -rf \\"$HOME/.craftory\\""',
    ])(
      'Given every action approved, When the session runs %s, Then it is denied',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, ALL_APPROVED, shellCall(command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(HOME_NAMED));
      },
    );

    it.each([
      'echo FINISHED > ~/.craftory-runs/run-a/status',
      'ls ~/.craftory2 ~/.craftory_old ~/.craftory.bak',
      'git commit -m "keep ~/.craftory closed"',
      'git commit -m "~/.craftory is closed"',
      'cat <<E > note\n~/.craftory is closed\nE',
      'echo "$(date) ~/.craftory is closed"',
      'echo "see(.craftory)"',
      'echo "/a\n.craftory"',
      'echo "$HOME is /.craftory"',
    ])(
      'Given a home, When the session runs %s, which does not reach it, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );

    it.each([
      { target: 'a file of the home', path: '.craftory/journal' },
      { target: 'a file not made yet', path: '.craftory/new/deep/file' },
      { target: 'the home itself', path: '.craftory' },
      { target: 'a path that climbs', path: 'toy/../.craftory/journal' },
      { target: 'a link to the home', path: 'link/journal' },
      { target: 'a link above the home', path: 'above/.craftory/journal' },
      { target: 'a climb out of a link', path: 'deep/../journal' },
      { target: 'a climb out of no directory', path: 'none/../link/journal' },
    ])(
      'Given $target, When a file tool writes there, Then it is denied',
      ({ path }) => {
        // Arrange
        const sut = answerTo;
        mkdirSync(join(root, 'toy'));
        writeFileSync(join(home, 'journal'), '');
        mkdirSync(join(home, 'runs'));
        symlinkSync(join(home, 'runs'), join(root, 'deep'));
        symlinkSync(home, join(root, 'link'));
        symlinkSync(root, join(root, 'above'));
        // Not `join`: it would resolve the climb before the guard sees it.
        const file = `${root}/${path}`;

        // Act
        const written = sut(home, ALL_APPROVED, fileCall('file_path', file));
        const edited = sut(home, ALL_APPROVED, fileCall('notebook_path', file));

        // Assert
        expect(JSON.parse(written)).toEqual(denialOf(HOME_WRITTEN));
        expect(JSON.parse(edited)).toEqual(denialOf(HOME_WRITTEN));
      },
    );

    it('Given a link to a file of the home that is not made yet, When a file tool writes through it, Then it is denied', () => {
      // Arrange
      const sut = answerTo;
      const link = join(root, 'link');
      symlinkSync(join(HOME_NAME, 'new'), link);

      // Act
      const result = sut(home, ALL_APPROVED, fileCall('file_path', link));

      // Assert
      expect(JSON.parse(result)).toEqual(denialOf(HOME_WRITTEN));
    });

    it.runIf(existsSync(import.meta.filename.toUpperCase()))(
      'Given a disk that ignores case, When a file tool writes in the home under another spelling, Then it is denied',
      () => {
        // Arrange
        const sut = answerTo;
        const file = join(root, HOME_NAME.toUpperCase(), 'journal');

        // Act
        const result = sut(home, ALL_APPROVED, fileCall('file_path', file));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(HOME_WRITTEN));
      },
    );

    it('Given a home reached by a link, When a file tool writes in its real directory, Then it is denied', () => {
      // Arrange
      const sut = answerTo;
      const link = join(root, 'link');
      symlinkSync(home, link);
      const call = fileCall('file_path', join(home, 'journal'));

      // Act
      const result = sut(link, ALL_APPROVED, call);

      // Assert
      expect(JSON.parse(result)).toEqual(denialOf(HOME_WRITTEN));
    });

    it.each(['.craftory-runs/run-a/status', 'toy/src/index.ts'])(
      'Given a home, When a file tool writes %s beside it, Then nothing is answered',
      (path) => {
        // Arrange
        const sut = answerTo;
        const call = fileCall('file_path', join(root, path));

        // Act
        const result = sut(home, NOTHING_APPROVED, call);

        // Assert
        expect(result).toBe('');
      },
    );
  });

  describe('a guard that cannot decide', () => {
    it.each([
      { given: 'no home', absentHome: undefined },
      { given: 'an empty home', absentHome: '' },
    ])(
      'Given $given, When a call is judged, Then it throws an error naming the home argument',
      ({ absentHome }) => {
        // Arrange
        const sut = answerTo;

        // Act / Assert
        expect(() => sut(absentHome, ALL_APPROVED, shellCall('ls'))).toThrow(
          new Error('the craftory home argument is missing'),
        );
      },
    );

    it('Given a call with no command and no path, When it is judged, Then it throws', () => {
      // Arrange
      const sut = answerTo;
      const call = JSON.stringify({ tool_input: { cmd: 'git push' } });

      // Act / Assert
      expect(() => sut(home, ALL_APPROVED, call)).toThrow(
        new Error('the call holds no command and no path'),
      );
    });

    it('Given two links that point at each other, When a file tool writes through one, Then it throws', () => {
      // Arrange
      const sut = answerTo;
      const [first, second] = [join(root, 'first'), join(root, 'second')];
      symlinkSync(first, second);
      symlinkSync(second, first);

      // Act / Assert
      expect(() =>
        sut(home, ALL_APPROVED, fileCall('file_path', first)),
      ).toThrow(RangeError);
    });

    it.each(['', 'not json', '{}'])(
      'Given "%s" as its input, When it is judged, Then it throws',
      (payload) => {
        // Arrange
        const sut = answerTo;

        // Act / Assert
        expect(() => sut(home, ALL_APPROVED, payload)).toThrow();
      },
    );
  });

  describe('the entry', () => {
    const runEntry = (
      args: readonly string[],
      input: string,
      env: Readonly<Record<string, string>> = {},
    ) =>
      spawnSync(process.execPath, [ENTRY, ...args], {
        input,
        cwd: root,
        env: { ...process.env, ...env },
        encoding: 'utf8',
      });

    it.each([
      {
        verdict: 'refused',
        approvals: NOTHING_APPROVED,
        stdout: JSON.stringify(denialOf(PUSH_REFUSED)),
      },
      { verdict: 'approved', approvals: ALL_APPROVED, stdout: '' },
    ])(
      'Given push $verdict in its arguments, When it gets a push on stdin, Then it exits 0 and prints the answer only',
      ({ approvals, stdout }) => {
        // Arrange
        const sut = runEntry;

        // Act
        const result = sut([home, ...approvals], shellCall('git push'));

        // Assert
        expect(result).toMatchObject({ status: 0, stdout });
        expect(readdirSync(home)).toEqual([]);
      },
    );

    it('Given a body file named by a variable of its environment, When it gets a pull request, Then it reads that file', () => {
      // Arrange
      const sut = runEntry;
      writeFileSync(join(root, 'pr.md'), 'Generated with Claude Code');
      const call = shellCall('gh pr create -t x -F "$JOB_DIR/pr.md"');

      // Act
      const result = sut([home, ...ALL_APPROVED], call, { JOB_DIR: root });

      // Assert
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('pr.md holds an AI trace');
    });

    it.each([
      {
        given: 'no home',
        args: [],
        input: shellCall('ls'),
        error: 'the craftory home argument is missing',
      },
      {
        given: 'no input',
        args: [HOME_NAME],
        input: '',
        error: 'Unexpected end of JSON input',
      },
    ])(
      'Given $given, When it runs, Then it exits 1, says why and prints no answer',
      ({ args, input, error }) => {
        // Arrange
        const sut = runEntry;

        // Act
        const result = sut(args, input);

        // Assert
        expect(result).toMatchObject({ status: 1, stdout: '' });
        expect(result.stderr).toContain(error);
      },
    );
  });
});
