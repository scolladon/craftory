// Does craftory find the run id in the transcript of each session, and how long is each step?
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { findRunId } = await import('~/workspace/perso/craftory/src/craft.ts');
const { transcriptOf } = await import(
  '~/workspace/perso/craftory/src/recorder.ts'
);
const home = join(import.meta.dirname, 'userhome', '.craftory');
const parsed = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .slice(0, -1)
    .map((line) => JSON.parse(line));
const journal = parsed(join(home, 'journal'));
for (const { name, fullId } of journal.filter(
  ({ kind }) => kind === 'session',
)) {
  const at = journal.find(
    (line) => line.kind === 'launch' && line.name === name,
  ).at;
  const keys = parsed(transcriptOf(home, fullId) as string).flatMap(
    (e) =>
      (e.toolUseResult?.stdout ?? '').match(/swap-case-text@\S+ \S+/g) ?? [],
  );
  console.log(
    JSON.stringify({
      name,
      launchedAt: at,
      runIdFound: findRunId(home, { fullId, at }) ?? null,
      keysPrinted: keys,
    }),
  );
}
