import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { appendEvent, readJournal } from './journal.ts';
import type { Project } from './registry.ts';
import type { SessionSettings } from './session-settings.ts';

export type Launch = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly purpose: string;
  readonly prompt: string;
  readonly settings: SessionSettings;
};

type ListedSession = { readonly id?: string; readonly sessionId?: string };

const JOURNAL_FILE = 'journal';
const FIRST_SEQUENCE = 1;
const NAME_SEPARATOR = '-';
const BACKGROUNDED = /backgrounded · (\S+)/;
const LISTING = ['agents', '--json', '--all'];

const nextSequence = (journal: string): number => {
  if (lstatSync(journal, { throwIfNoEntry: false }) === undefined)
    return FIRST_SEQUENCE;
  return (
    readJournal(journal).filter(({ kind }) => kind === 'session').length +
    FIRST_SEQUENCE
  );
};

const runClaude = (launch: Launch, args: readonly string[]): string =>
  execFileSync(launch.claude, args, {
    cwd: launch.project.path,
    // Explicit utf8 types the output as a string; a Buffer parses to the same value.
    encoding: 'utf8',
  });

const shortIdOf = (output: string): string => {
  const shortId = BACKGROUNDED.exec(output)?.[1];
  if (shortId === undefined)
    throw new Error(`no short id in the launch output: ${output}`);
  return shortId;
};

const fullIdOf = (launch: Launch, shortId: string): string => {
  const listed: readonly ListedSession[] = JSON.parse(
    runClaude(launch, LISTING),
  );
  const fullId = listed.find(({ id }) => id === shortId)?.sessionId;
  if (fullId === undefined)
    throw new Error(`no listed session has the short id ${shortId}`);
  return fullId;
};

export const launchSession = (launch: Launch): void => {
  const journal = join(launch.home, JOURNAL_FILE);
  const name = [
    launch.project.name,
    launch.purpose,
    nextSequence(journal),
  ].join(NAME_SEPARATOR);
  const shortId = shortIdOf(
    runClaude(launch, [
      '--bg',
      '--name',
      name,
      '--settings',
      JSON.stringify(launch.settings),
      launch.prompt,
    ]),
  );
  const fullId = fullIdOf(launch, shortId);
  appendEvent(journal, { kind: 'session', name, shortId, fullId });
};
