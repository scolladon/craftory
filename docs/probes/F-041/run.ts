import { join } from 'node:path';

const { craftory } = await import('~/workspace/perso/craftory/src/cli.ts');
// The launching session's own variables must not reach the run.
for (const name of Object.keys(process.env))
  if (/^(CLAUDE|ANTHROPIC)/.test(name)) delete process.env[name];
const args = process.argv.slice(2);
const at = () => new Date().toISOString();
console.log(`$ craftory ${args.join(' ')}  [${at()}]`);
try {
  await craftory({
    args,
    claude: 'claude',
    directory: '~/workspace/perso/craftory-toy',
    gh: 'gh',
    input: process.stdin,
    node: process.versions.node,
    output: process.stdout,
    userHome: join(import.meta.dirname, 'userhome'),
  });
  console.log(`exit 0  [${at()}]`);
} catch (error) {
  console.log(`ERROR ${(error as Error).message}`);
  console.log(`exit 1  [${at()}]`);
}
