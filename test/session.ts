import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SessionSettings } from '../src/session-settings.ts';

const TRANSCRIPT = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB7',
  'transcript-run-key.jsonl',
);

// Later than any launch of a test, whose clock is not the one of a stub.
const KEY_TIME = /(reverse-text@)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/g;
export const OPENED_AT = '9999-12-31T23:59:59Z';

export const settingsIn = (launch: readonly string[]): SessionSettings =>
  JSON.parse(launch[launch.indexOf('--settings') + 1] ?? '');

export const guardCommandIn = (launch: readonly string[]): string =>
  settingsIn(launch).hooks.PreToolUse?.at(-1)?.hooks[0]?.command ?? '';

export const stateDirIn = (launch: readonly string[]): string =>
  settingsIn(launch).env.CRAFT_DRIVER_STATE ?? '';

// The recorded transcript, as if its session had just opened the run.
export const writeTranscript = (directory: string): string => {
  const transcript = join(directory, 'transcript.jsonl');
  const recorded = readFileSync(TRANSCRIPT, 'utf8');
  writeFileSync(transcript, recorded.replaceAll(KEY_TIME, `$1${OPENED_AT}`));
  return transcript;
};

export const endTurn = (launch: readonly string[], fullId: string): void => {
  const payload = {
    session_id: fullId,
    transcript_path: writeTranscript(stateDirIn(launch)),
    hook_event_name: 'Stop',
  };
  for (const { hooks } of settingsIn(launch).hooks.Stop ?? [])
    for (const { command } of hooks)
      execFileSync('/bin/sh', ['-c', command], {
        input: JSON.stringify(payload),
      });
};

export const writeStatus = (launch: readonly string[], content: string): void =>
  writeFileSync(join(stateDirIn(launch), 'status'), content);

export const writeElection = (
  launch: readonly string[],
  rationale: string,
  prompt: string,
): void => {
  const stateDir = stateDirIn(launch);
  writeFileSync(join(stateDir, 'next.md'), rationale);
  writeFileSync(join(stateDir, 'next.prompt'), prompt);
};
