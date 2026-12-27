import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RECORD_FILE = 'gh-calls';
const LISTING_FILE = 'pull-requests';
const REFUSAL_FILE = 'gh-refusal';

export type PullRequest = { readonly state: string; readonly url: string };

export const stubGh = (
  root: string,
  ...listed: readonly PullRequest[]
): string => {
  const gh = join(root, 'gh');
  const listing = join(root, LISTING_FILE);
  writeFileSync(listing, JSON.stringify(listed));
  writeFileSync(
    gh,
    `#!/bin/sh\necho "$PWD $*" >> '${join(root, RECORD_FILE)}'\nexec cat '${listing}'\n`,
    { mode: 0o755 },
  );
  return gh;
};

export const refuseGh = (
  root: string,
  status: number,
  refusal: string,
): string => {
  const gh = join(root, 'gh');
  const text = join(root, REFUSAL_FILE);
  writeFileSync(text, refusal);
  writeFileSync(gh, `#!/bin/sh\ncat '${text}' >&2\nexit ${status}\n`, {
    mode: 0o755,
  });
  return gh;
};

export const breakGh = (root: string): void => rmSync(join(root, LISTING_FILE));

export const ghCalls = (root: string): readonly string[] =>
  readFileSync(join(root, RECORD_FILE), 'utf8').trimEnd().split('\n');
