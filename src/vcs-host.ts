import { execFileSync } from 'node:child_process';

type PullRequest = {
  readonly url: string;
  readonly state: 'MERGED' | 'OPEN' | 'CLOSED';
};

export type Outcome = 'done' | 'awaiting-merge' | 'blocked';

const NEWEST_PULL_REQUESTS = [
  ...['pr', 'list', '--state', 'all', '--limit', '100'],
  ...['--json', 'state,url'],
];
const OUTCOMES = {
  MERGED: 'done',
  OPEN: 'awaiting-merge',
  CLOSED: 'blocked',
} as const;

const pullRequestsOf = (gh: string, checkout: string): readonly PullRequest[] =>
  JSON.parse(
    execFileSync(gh, NEWEST_PULL_REQUESTS, { cwd: checkout, encoding: 'utf8' }),
  );

export const outcomeOf = (
  gh: string,
  checkout: string,
  url: string,
): Outcome => {
  const pullRequest = pullRequestsOf(gh, checkout).find(
    (listed) => listed.url === url,
  );
  return pullRequest === undefined ? 'blocked' : OUTCOMES[pullRequest.state];
};
