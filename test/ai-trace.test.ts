import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answerTo } from '../src/guard.ts';
import { createAuthor, git, publish } from './git.ts';
import { denialOf, shellCallIn } from './guard-answer.ts';

const APPROVED = ['push=always', 'propose=always', 'integrate=always'];
const PUSH_NOT_APPROVED = ['push=never', 'propose=always', 'integrate=always'];
const TRAILER = 'Co-Authored-By: Claude <noreply@anthropic.com>';
const TRAILER_FOUND = 'Co-Authored-By: Claude <noreply@anthropic.com';
const MESSAGE = `feat: x\n\n${TRAILER}`;

const refusal = (call: string, place: string, trace: string): string =>
  `craftory denies ${call}: ${place} holds an AI trace, "${trace}". Take it out in a call of its own, then try again`;

const COMMIT_REFUSED = refusal(
  'git push',
  'a commit that is not pushed',
  TRAILER_FOUND,
);

const DEFAULTS = [
  { trace: TRAILER, found: TRAILER_FOUND },
  {
    trace: 'co-authored-by: Claude Opus <noreply@anthropic.com>',
    found: 'co-authored-by: Claude Opus <noreply@anthropic.com',
  },
  {
    trace: 'Claude-Session: https://example.com/a',
    found: 'Claude-Session: https:',
  },
  {
    trace: 'https://claude.ai/code/session_01ab',
    found: 'claude.ai/code/session_0',
  },
  {
    trace: 'Generated with [Claude Code](https://claude.com/claude-code)',
    found: 'Generated with [Claude Code',
  },
  {
    trace: 'Generated with Claude Code',
    found: 'Generated with Claude Code',
  },
];

const IN_THE_COMMAND = DEFAULTS.flatMap(({ trace, found }) => [
  {
    trace,
    found,
    place: 'title',
    command: `gh pr create --title "${trace}" --body x`,
  },
  { trace, found, place: 'body', command: `gh pr create -t x -b '${trace}'` },
  {
    trace,
    found,
    place: 'heredoc',
    command: `gh pr create -t x -b "$(cat <<'E'\nWhat it does.\n\n${trace}\nE\n)"`,
  },
]);

const commit = (directory: string, message: string): void => {
  git(directory, 'commit', '--allow-empty', '--message', message);
};

describe('the search for an AI trace', () => {
  let root: string;
  let home: string;
  let checkout: string;
  let worktree: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, '.craftory');
    mkdirSync(home);
    checkout = createAuthor(root, 'main');
    publish(checkout, 'first', '1');
    worktree = join(root, 'worktree');
    git(checkout, 'worktree', 'add', '-b', 'item', worktree);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  describe('in the commits', () => {
    it.each([
      { command: 'git push', call: 'git push' },
      { command: 'gh pr create --fill', call: 'gh pr create' },
      { command: 'gh pr merge --squash', call: 'gh pr merge' },
    ])(
      'Given a commit with a trailer that is not pushed, When the session runs $command, Then it is denied and the reason names the commit',
      ({ command, call }) => {
        // Arrange
        const sut = answerTo;
        commit(checkout, MESSAGE);

        // Act
        const result = sut(home, APPROVED, shellCallIn(checkout, command));

        // Assert
        expect(JSON.parse(result)).toEqual(
          denialOf(refusal(call, 'a commit that is not pushed', TRAILER_FOUND)),
        );
      },
    );

    it.each(['cd ../worktree && git push', 'git -C ../worktree push'])(
      'Given a commit with a trailer in another worktree, When the session runs %s from the checkout, Then it is denied',
      (command) => {
        // Arrange
        const sut = answerTo;
        commit(worktree, MESSAGE);

        // Act
        const result = sut(home, APPROVED, shellCallIn(checkout, command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(COMMIT_REFUSED));
      },
    );

    it('Given a commit with a trailer under a clean one, When the session pushes, Then it is denied', () => {
      // Arrange
      const sut = answerTo;
      commit(checkout, MESSAGE);
      commit(checkout, 'feat: clean');

      // Act
      const result = sut(home, APPROVED, shellCallIn(checkout, 'git push'));

      // Assert
      expect(JSON.parse(result)).toEqual(denialOf(COMMIT_REFUSED));
    });

    it('Given a directory that is no repository, When the session runs a call that is not guarded, then a push, Then only the push throws', () => {
      // Arrange
      const sut = answerTo;

      // Act
      const result = sut(home, APPROVED, shellCallIn(root, 'ls'));
      const push = () => sut(home, APPROVED, shellCallIn(root, 'git push'));

      // Assert
      expect(result).toBe('');
      expect(push).toThrow('Command failed: git -C');
    });

    it('Given a commit with a trailer that is already pushed, When the session pushes, Then nothing is answered', () => {
      // Arrange
      const sut = answerTo;
      commit(checkout, MESSAGE);
      git(checkout, 'push', 'origin', 'HEAD');

      // Act
      const result = sut(home, APPROVED, shellCallIn(checkout, 'git push'));

      // Assert
      expect(result).toBe('');
    });

    it.each([
      'feat: x',
      'feat: x\n\nCo-Authored-By: Ada <ada@example.com>',
      'docs: say what a `Co-Authored-By:` or a `Claude-Session:` trailer is',
      'docs: say why Generated with is no trace, and what claude.ai/code is',
    ])(
      'Given a commit that says "%s", When the session pushes, Then nothing is answered',
      (message) => {
        // Arrange
        const sut = answerTo;
        commit(checkout, message);

        // Act
        const result = sut(home, APPROVED, shellCallIn(checkout, 'git push'));

        // Assert
        expect(result).toBe('');
      },
    );

    it('Given a discard that kept a commit with a trailer under another name, When it deletes the remote branch, Then nothing is answered', () => {
      // Arrange
      const sut = answerTo;
      commit(worktree, MESSAGE);
      git(checkout, 'worktree', 'remove', worktree);
      git(checkout, 'branch', '--move', 'item', 'discarded/item');
      const call = shellCallIn(checkout, 'git push origin --delete item');

      // Act
      const result = sut(home, APPROVED, call);

      // Assert
      expect(result).toBe('');
    });

    it('Given a commit with a trailer and push refused, When the session pushes, Then the reason is the approval', () => {
      // Arrange
      const sut = answerTo;
      commit(checkout, MESSAGE);
      const call = shellCallIn(checkout, 'git push');

      // Act
      const result = sut(home, PUSH_NOT_APPROVED, call);

      // Assert
      expect(JSON.parse(result)).toEqual(
        denialOf('craftory denies git push: the project did not approve push'),
      );
    });
  });

  describe('in the command', () => {
    it.each(IN_THE_COMMAND)(
      'Given "$trace" in the $place, When the session creates the pull request, Then it is denied and the reason holds the trace',
      ({ command, found }) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, APPROVED, shellCallIn(checkout, command));

        // Assert
        expect(JSON.parse(result)).toEqual(
          denialOf(refusal('gh pr create', 'the command', found)),
        );
      },
    );

    it('Given a clean repository, When one command commits a trailer and pushes, Then it is denied', () => {
      // Arrange
      const sut = answerTo;
      const call = shellCallIn(
        checkout,
        `git commit -m "${MESSAGE}" && git push`,
      );

      // Act
      const result = sut(home, APPROVED, call);

      // Assert
      expect(JSON.parse(result)).toEqual(
        denialOf(refusal('git push', 'the command', TRAILER_FOUND)),
      );
    });

    it.each([
      'gh pr create --title x --body "It refuses a Co-Authored-By: trailer"',
      'gh pr create --title x --body-file - <<E\nWhat it does.\nE',
      `git commit -m "${MESSAGE}"`,
    ])(
      'Given a clean repository, When the session runs %s, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, APPROVED, shellCallIn(checkout, command));

        // Assert
        expect(result).toBe('');
      },
    );
  });

  describe('in the body file', () => {
    let jobs: string;
    let file: string;

    beforeEach(() => {
      jobs = join(root, 'Jobs');
      mkdirSync(jobs);
      file = join(jobs, 'PR.md');
      writeFileSync(file, `What it does.\n\n${TRAILER}\n`);
      writeFileSync(join(jobs, 'clean.md'), 'What it does.\n');
    });

    it.each([
      '--body-file ',
      '--body-file=',
      '-F ',
      '-F',
      '-F=',
      '-dF ',
      '-dF',
    ])(
      'Given a body file with a trailer, When a pull request names it after "%s", Then it is denied and the reason names the file',
      (flag) => {
        // Arrange
        const sut = answerTo;
        const call = shellCallIn(checkout, `gh pr create -t x ${flag}${file}`);

        // Act
        const result = sut(home, APPROVED, call);

        // Assert
        expect(JSON.parse(result)).toEqual(
          denialOf(refusal('gh pr create', file, TRAILER_FOUND)),
        );
      },
    );

    it.each([
      'gh pr create -t x -F ../Jobs/PR.md',
      'gh pr merge --squash --body-file ../Jobs/PR.md',
      'J=../Jobs; OLD_J=/none; gh pr create -t x -F "$J/PR.md"',
      `export J='../Jobs' && gh pr create -t x -F \${J}/PR.md`,
      'gh pr create -t x -F "$JOB_DIR/PR.md"',
      'B="$JOB_DIR/PR.md"\ngh pr create -t x --body-file "$B"',
      'JOB_DIR=..; gh pr create -t x -F $JOB_DIR/Jobs/PR.md',
      'F=clean.md; cat $F; F=PR.md; gh pr create -t x -F ../Jobs/$F',
      'gh pr create -t x -F ../Jobs/clean.md -F ../Jobs/PR.md',
      'git push && gh pr create -t x -F ../Jobs/PR.md',
      'gh pr create -t x -F ../Jobs/clean.md && gh pr merge -F ../Jobs/PR.md',
      'gh pr create -t x -F ../Jobs/PR.md && gh pr merge --squash',
      'gh pr create -t x -fF ../Jobs/PR.md',
      'gh pr merge -sF ../Jobs/PR.md',
      'gh pr merge -rmF ../Jobs/PR.md',
      'wc -c < ../Jobs/PR.md && gh pr create -t x -F ../Jobs/PR.md',
      'cat <> ../Jobs/PR.md && gh pr create -t x -F ../Jobs/PR.md',
      'gh pr create -t x -F ../Jobs/PR.md;',
      'cat &<../Jobs/PR.md; gh pr create -t x -F ../Jobs/PR.md',
    ])(
      'Given a body file with a trailer, When the session runs %s, Then the file is found and the call is denied',
      (command) => {
        // Arrange
        const sut = answerTo;
        const call = shellCallIn(checkout, command);

        // Act
        const result = sut(home, APPROVED, call, { JOB_DIR: jobs });

        // Assert
        expect(result).toContain(`${file} holds an AI trace`);
      },
    );

    it.each(['/none/pr.md', '/none/$NO_SUCH/pr.md'])(
      'Given no file at %s, When a pull request names it, Then it is denied and the reason says what to do',
      (path) => {
        // Arrange
        const sut = answerTo;
        const call = shellCallIn(checkout, `gh pr create -t x -F "${path}"`);

        // Act
        const result = sut(home, APPROVED, call);

        // Assert
        expect(JSON.parse(result)).toEqual(
          denialOf(
            `craftory denies gh pr create: the guard cannot read ${path}. Write it in a call of its own, then name it by its full path`,
          ),
        );
      },
    );

    it('Given a clean body file, When a pull request names it, Then nothing is answered', () => {
      // Arrange
      const sut = answerTo;
      writeFileSync(file, 'What it does.\n');
      const call = shellCallIn(checkout, `gh pr create -t x -F ${file}`);

      // Act
      const result = sut(home, APPROVED, call);

      // Assert
      expect(result).toBe('');
    });

    it.each([
      'cat > ../Jobs/PR.md <<E\nClean.\nE\ngh pr create -t x -F ../Jobs/PR.md',
      'gh pr create -t x -F - <<E\nClean.\nE',
      'gh pr create -tFix -b x',
      'grep -F none ../Jobs/PR.md; git push',
    ])(
      'Given a file with a trailer, When the session runs %s, which does not send its text, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;
        const call = shellCallIn(checkout, command);

        // Act
        const result = sut(home, APPROVED, call);

        // Assert
        expect(result).toBe('');
      },
    );
  });

  describe('with the patterns of the home', () => {
    const writePatterns = (text: string): void => {
      writeFileSync(join(home, 'ai-traces'), text);
    };

    it('Given two patterns with an empty line between them and a CRLF line end, When a pull request holds the second in another case, Then it is denied', () => {
      // Arrange
      const sut = answerTo;
      writePatterns('made by \\w+bot\n\n^robot:\r\n');
      const call = shellCallIn(
        checkout,
        "gh pr create -t x -b 'a\nRobot: yes'",
      );

      // Act
      const result = sut(home, APPROVED, call);

      // Assert
      expect(JSON.parse(result)).toEqual(
        denialOf(refusal('gh pr create', 'the command', 'Robot:')),
      );
    });

    it('Given a pattern of its own, When the session pushes a commit that holds it, Then it is denied and the reason names the commit', () => {
      // Arrange
      const sut = answerTo;
      writePatterns('^robot:\n');
      commit(checkout, 'feat: x\n\nRobot: yes');

      // Act
      const result = sut(home, APPROVED, shellCallIn(checkout, 'git push'));

      // Assert
      expect(JSON.parse(result)).toEqual(
        denialOf(refusal('git push', 'a commit that is not pushed', 'Robot:')),
      );
    });

    it('Given a pattern of its own, When a pull request names a body file that holds it, Then it is denied and the reason names the file', () => {
      // Arrange
      const sut = answerTo;
      const file = join(root, 'pr.md');
      writePatterns('^robot:\n');
      writeFileSync(file, 'What it does.\n\nRobot: yes\n');
      const call = shellCallIn(checkout, `gh pr create -t x -F ${file}`);

      // Act
      const result = sut(home, APPROVED, call);

      // Assert
      expect(JSON.parse(result)).toEqual(
        denialOf(refusal('gh pr create', file, 'Robot:')),
      );
    });

    it('Given a pattern that is no regular expression, When the session pushes, Then it throws the error that names it', () => {
      // Arrange
      const sut = answerTo;
      writePatterns('robot(\n');

      // Act
      const result = () =>
        sut(home, APPROVED, shellCallIn(checkout, 'git push'));

      // Assert
      expect(result).toThrow('robot(');
    });

    it('Given a pattern of its own, When the session pushes a clean commit, then one with a default trace, Then only the second is denied', () => {
      // Arrange
      const sut = answerTo;
      writePatterns('\n^robot:\n');
      const call = shellCallIn(checkout, 'git push');

      // Act
      commit(checkout, 'feat: no robot: here');
      const clean = sut(home, APPROVED, call);
      commit(checkout, MESSAGE);
      const result = sut(home, APPROVED, call);

      // Assert
      expect(clean).toBe('');
      expect(JSON.parse(result)).toEqual(denialOf(COMMIT_REFUSED));
    });
  });
});
