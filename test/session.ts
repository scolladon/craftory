import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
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

const settingsIn = (launch: readonly string[]): SessionSettings =>
  JSON.parse(launch[launch.indexOf('--settings') + 1] ?? '');

export const endTurn = (launch: readonly string[], fullId: string): void => {
  const payload = {
    session_id: fullId,
    transcript_path: TRANSCRIPT,
    hook_event_name: 'Stop',
  };
  for (const { hooks } of settingsIn(launch).hooks.Stop ?? [])
    for (const { command } of hooks)
      execFileSync('/bin/sh', ['-c', command], {
        input: JSON.stringify(payload),
      });
};

export const writeStatus = (
  launch: readonly string[],
  content: string,
): void => {
  const stateDir = settingsIn(launch).env.CRAFT_DRIVER_STATE ?? '';
  writeFileSync(join(stateDir, 'status'), content);
};
