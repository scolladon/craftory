import { join } from 'node:path';

const { craftory } = await import('~/workspace/perso/craftory/src/cli.ts');
// The launching session's own variables must not reach the run.
for (const name of Object.keys(process.env))
  if (/^(CLAUDE|ANTHROPIC)/.test(name)) delete process.env[name];
// The directory of the run, `claude`, `gh`, then the arguments of craftory.
const [directory = '', claude = '', gh = '', ...args] = process.argv.slice(2);
const at = () => new Date().toISOString();
console.log(`$ craftory ${args.join(' ')}  [${at()}] pid ${process.pid}`);
try {
  await craftory({
    args,
    claude,
    directory: '~/workspace/perso/craftory-toy',
    gh,
    input: process.stdin,
    node: process.versions.node,
    output: process.stdout,
    userHome: join(directory, 'userhome'),
  });
  console.log(`exit 0  [${at()}]`);
} catch (error) {
  console.log(`ERROR ${(error as Error).message}`);
  console.log(`exit 1  [${at()}]`);
}
