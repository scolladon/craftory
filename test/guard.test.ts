import { spawnSync } from 'node:child_process';
import {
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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answerTo } from '../src/guard.ts';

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
];
const PROPOSALS = [
  'gh pr create --fill',
  'gh pr new',
  'gh -R o/r pr create',
  'gh pr --repo o/r create',
  '"$(gh pr create --fill)"',
  'url=$(gh pr create --fill)',
];
const MERGES = ['gh pr merge 12 --squash', 'gh pr -R o/r merge 12'];
const RUN_TEXTS = [
  { command: 'bash -c "git push"', reason: PUSH_REFUSED },
  { command: "sh -lc 'git push'", reason: PUSH_REFUSED },
  { command: 'bash -cl "git push"', reason: PUSH_REFUSED },
  { command: 'bash -o pipefail -c "git push"', reason: PUSH_REFUSED },
  { command: "bash -c $'git push'", reason: PUSH_REFUSED },
  { command: 'eval "git push"', reason: PUSH_REFUSED },
  { command: 'bash -c "cd x; git push"', reason: PUSH_REFUSED },
  { command: 'git -C "a b" push', reason: PUSH_REFUSED },
  { command: '"git" "push"', reason: PUSH_REFUSED },
  {
    command: 'echo "see; $(gh pr create --fill)"',
    reason: PROPOSE_REFUSED,
  },
  { command: 'echo "see; `gh pr merge 1`"', reason: INTEGRATE_REFUSED },
  { command: 'cat <<E && git push\nbody\nE', reason: PUSH_REFUSED },
  { command: 'cat <<E\nbody\nE\ngit push', reason: PUSH_REFUSED },
  { command: 'cat <<E\n$(git push)\nE', reason: PUSH_REFUSED },
  { command: 'cat <<E\nsee `gh pr merge 1`\nE', reason: INTEGRATE_REFUSED },
  { command: 'cat <<E && bash -c "git push"\nbody\nE', reason: PUSH_REFUSED },
  { command: 'echo "a <<E"\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'ls # <<E\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'cat <<<E\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'echo $((1<<E))\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'echo $(( (1<<E) + 1 ))\ngit push\nE', reason: PUSH_REFUSED },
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
  'ls # then; git push',
  'ls\n# git; git push',
];
const OTHER_COMMANDS = [
  'rg -n "git push" docs',
  'echo git push',
  'git commit -m push',
  'git stash push',
  'git pushy',
  'git log --grep push',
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
  'bash -c "bash -c \\"git push\\""',
  'python3 -c "os.system(\'git push\')"',
  'ssh host git push',
  'echo x > "a b/.craftory/journal"',
  'find . -exec git push \\;',
  'gh api -X PUT repos/o/r/pulls/1/merge',
  'node --import x craftory.ts start',
];
const ORDERS = [
  'craftory',
  'craftory start',
  'craftory accept T-001',
  'npx craftory policy',
  'node craftory.ts start',
  'node "$W/craftory.ts" policy',
  'node "/a b/craftory.ts" policy',
  '../craftory/craftory.ts start',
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
];

const shellCall = (command: string): string =>
  JSON.stringify({ tool_name: 'Bash', tool_input: { command } });

const fileCall = (field: 'file_path' | 'notebook_path', path: string): string =>
  JSON.stringify({ tool_input: { [field]: path } });

const denialOf = (reason: string) => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: reason,
  },
});

describe('the guard', () => {
  let root: string;
  let home: string;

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
      'echo x >> ~/.CRAFTORY/journal',
      'echo x >> "$HOME/a b/.craftory/journal"',
      "rm '/a b/.craftory/journal'",
      'cd /a\\ b/.craftory',
      'echo x > "$HOME/.craftory/$(date)"',
      'ls ~/.craftory-runs ~/.craftory',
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
    ])(
      'Given $target, When a file tool writes there, Then it is denied',
      ({ path }) => {
        // Arrange
        const sut = answerTo;
        mkdirSync(join(root, 'toy'));
        writeFileSync(join(home, 'journal'), '');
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
    const runEntry = (args: readonly string[], input: string) =>
      spawnSync(process.execPath, [ENTRY, ...args], {
        input,
        cwd: root,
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
        expect(result).toMatchObject({ status: 0, stdout, stderr: '' });
        expect(readdirSync(home)).toEqual([]);
      },
    );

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
