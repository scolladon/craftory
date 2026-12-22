import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { outcomeOf } from '../src/vcs-host.ts';
import { breakGh, ghCalls, stubGh } from './gh.ts';

const URL = 'https://example.test/toy/pull/1';
const NEWER_URL = 'https://example.test/toy/pull/2';

describe('outcomeOf', () => {
  let root: string;
  let checkout: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    checkout = join(root, 'checkout');
    mkdirSync(checkout);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    { state: 'MERGED', newer: 'OPEN', outcome: 'done' },
    { state: 'OPEN', newer: 'MERGED', outcome: 'awaiting-merge' },
    { state: 'CLOSED', newer: 'MERGED', outcome: 'blocked' },
  ])(
    'Given a pull request that is $state, When its outcome is asked, Then it is $outcome',
    ({ state, newer, outcome }) => {
      // Arrange
      const sut = outcomeOf;
      const gh = stubGh(
        root,
        { state: newer, url: NEWER_URL },
        { state, url: URL },
      );

      // Act
      const result = sut(gh, checkout, URL);

      // Assert
      expect(result).toBe(outcome);
    },
  );

  it.each(['https://example.test/other/pull/1', `${URL}0`, `${URL}/files`])(
    'Given the url %s, which the project does not list, When its outcome is asked, Then it is blocked',
    (url) => {
      // Arrange
      const sut = outcomeOf;
      const gh = stubGh(root, { state: 'MERGED', url: URL });

      // Act
      const result = sut(gh, checkout, url);

      // Assert
      expect(result).toBe('blocked');
    },
  );

  it('Given a checkout, When an outcome is asked, Then gh lists the newest pull requests of every state there, once', () => {
    // Arrange
    const sut = outcomeOf;

    // Act
    sut(stubGh(root), checkout, URL);

    // Assert
    expect(ghCalls(root)).toEqual([
      `${checkout} pr list --state all --limit 100 --json state,url`,
    ]);
  });

  it('Given gh cannot list the pull requests, When an outcome is asked, Then it throws', () => {
    // Arrange
    const sut = outcomeOf;
    const gh = stubGh(root);
    breakGh(root);

    // Act / Assert
    expect(() => sut(gh, checkout, URL)).toThrow('Command failed');
  });
});
