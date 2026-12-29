// The tokens of each session of the run, read three ways: Claude Code's own total, the lines of the transcripts, craftory's meter.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const { spendOf } = await import('~/workspace/perso/craftory/src/meter.ts');
const { transcriptOf } = await import(
  '~/workspace/perso/craftory/src/recorder.ts'
);
type Usage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  costUSD: number;
};
const home = join(import.meta.dirname, 'userhome', '.craftory');
const toy = '~/workspace/perso/craftory-toy';
const parsed = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .slice(0, -1)
    .map((line) => JSON.parse(line));
const FIELDS = [
  'input_tokens',
  'cache_read_input_tokens',
  'cache_creation_input_tokens',
  'output_tokens',
];
// One turn spans several lines: the last one of a request holds the whole usage.
const linesOf = (files: string[]) => {
  const turns = new Map();
  for (const file of files)
    for (const { requestId, message, attachment } of parsed(file)) {
      const call = attachment?.came ?? { requestId, usage: message?.usage };
      if (call.usage)
        turns.set(
          call.requestId,
          FIELDS.map((field) => call.usage[field]),
        );
    }
  const sums = FIELDS.map((_, i) =>
    [...turns.values()].reduce((sum, usage) => sum + usage[i], 0),
  );
  return {
    turns: turns.size,
    input: sums[0],
    cacheRead: sums[1],
    cacheCreation: sums[2],
    output: sums[3],
    total: sums.reduce((a, b) => a + b, 0),
  };
};
const meter = spendOf(home, toy);
for (const { name, fullId } of parsed(join(home, 'journal')).filter(
  ({ kind }) => kind === 'session',
)) {
  const transcript = transcriptOf(home, fullId) as string;
  const directory = transcript.slice(0, -'.jsonl'.length);
  const agents = globSync('subagents/**/*.jsonl', { cwd: directory }).map(
    (file) => join(directory, file),
  );
  const cost = parsed(transcript).findLast(({ type }) => type === 'cost-state');
  const billed = Object.fromEntries(
    Object.entries((cost?.modelUsage ?? {}) as Record<string, Usage>).map(
      ([model, u]) => [
        model,
        {
          total:
            u.inputTokens +
            u.outputTokens +
            u.cacheReadInputTokens +
            u.cacheCreationInputTokens,
          usd: u.costUSD,
        },
      ],
    ),
  );
  console.log(
    JSON.stringify({
      name,
      fullId,
      usd: cost?.totalCostUSD,
      billed,
      billedTotal: Object.values(billed).reduce(
        (sum, { total }) => sum + total,
        0,
      ),
      main: linesOf([transcript]),
      subAgents: linesOf(agents),
      agentFiles: agents.length,
      meter: meter.find((spend: { name: string }) => spend.name === name)
        ?.tokens,
    }),
  );
}
