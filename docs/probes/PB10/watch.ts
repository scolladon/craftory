// Until the run ends: a hard link to craft's run record, which craft removes at its close, and one line for each change seen.
import {
  appendFileSync,
  existsSync,
  globSync,
  linkSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const root = import.meta.dirname;
const runs = join(homedir(), 'workspace/perso/craftory-toy/.git/craft-runs');
const journal = join(root, 'userhome/.craftory/journal');
const projects = join(
  homedir(),
  '.claude/projects/-Users-scolladon-workspace-perso-craftory-toy',
);
const LIMIT_MS = 45 * 60_000;
const note = (step: string, more: object) => {
  const line = JSON.stringify({ at: new Date().toISOString(), step, ...more });
  appendFileSync(join(root, 'steps.jsonl'), `${line}\n`);
  console.log(line);
};
const linesOf = (file: string) =>
  readFileSync(file, 'utf8').split('\n').slice(0, -1);
const journalLines = () =>
  existsSync(journal) ? linesOf(journal).map((line) => JSON.parse(line)) : [];
const contextOf = (file: string) => {
  const usage = linesOf(file)
    .map((line) => JSON.parse(line))
    .filter(({ isSidechain }) => !isSidechain)
    .findLast(({ message }) => message?.usage?.input_tokens !== undefined)
    ?.message.usage;
  return (
    usage &&
    usage.input_tokens +
      usage.cache_read_input_tokens +
      usage.cache_creation_input_tokens
  );
};
const kept = new Map<string, number>();
let boundaries = 0;
let entries = 0;
const end = Date.now() + LIMIT_MS;
let quiet = Date.now();
while (Date.now() < end) {
  for (const file of existsSync(runs)
    ? globSync('**/*.md', { cwd: runs })
    : []) {
    const target = join(root, 'kept', file.replaceAll('/', '__'));
    if (!existsSync(target)) {
      try {
        linkSync(join(runs, file), target);
        note('kept', { file });
      } catch {}
    }
  }
  for (const target of globSync('kept/*.md', { cwd: root })) {
    const lines = linesOf(join(root, target));
    for (const line of lines.slice(kept.get(target) ?? 0)) {
      quiet = Date.now();
      if (/BOUNDAR|PHASE-|SESSION/.test(line)) note('record', { line });
    }
    kept.set(target, lines.length);
  }
  const all = journalLines();
  for (const { kind, name, cause, reason } of all.slice(entries)) {
    quiet = Date.now();
    note('journal', { kind, name, cause, reason });
  }
  entries = all.length;
  const id = all.findLast(
    ({ kind, name }) => kind === 'session' && /T-007/.test(name),
  )?.fullId;
  const transcript = join(projects, `${id}.jsonl`);
  if (id && existsSync(transcript)) {
    const found = linesOf(transcript)
      .map((line) => JSON.parse(line))
      .filter(({ subtype }) => subtype === 'compact_boundary');
    for (const { timestamp, compactMetadata: m } of found.slice(boundaries))
      note('compacted', {
        timestamp,
        trigger: m.trigger,
        pre: m.preTokens,
        post: m.postTokens,
      });
    boundaries = found.length;
    if (Date.now() - quiet > 240_000) {
      note('QUIET', {
        context: contextOf(transcript),
        idle: Math.round((Date.now() - statSync(transcript).mtimeMs) / 1000),
      });
      quiet = Date.now();
    }
  }
  if (existsSync(join(root, 'start-ended'))) {
    note('ended', {});
    process.exit(0);
  }
  await new Promise((done) => setTimeout(done, 1000));
}
note('TIME', {});
