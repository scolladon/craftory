// craftory's own CLI, on a throwaway home, with `claude.ts` in the place of `claude`.
import { homedir } from 'node:os';
import { join } from 'node:path';

const { craftory } = await import(
  join(homedir(), 'workspace/perso/craftory/src/cli.ts')
);
// The launching session's own variables must not reach the run.
for (const name of Object.keys(process.env))
  if (/^(CLAUDE|ANTHROPIC|DISABLE_AUTO_COMPACT)/.test(name))
    delete process.env[name];
const args = process.argv.slice(2);
const at = () => new Date().toISOString();
console.log(`$ craftory ${args.join(' ')}  [${at()}]`);
try {
  await craftory({
    args,
    claude: join(import.meta.dirname, 'claude.ts'),
    directory: join(homedir(), 'workspace/perso/craftory-toy'),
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
