import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

const test = '~/workspace/perso/craftory/test';
const { stubClaude, keepCheck } = await import(join(test, 'claude.ts'));
const { stubGh } = await import(join(test, 'gh.ts'));
const root = realpathSync(import.meta.dirname);
mkdirSync(join(root, 'userhome', '.craftory'), { recursive: true });
keepCheck(join(root, 'userhome', '.craftory'));
// The first run ends not merged, its pull request is merged, then a cleanup is launched.
stubClaude(root, 'unmerged', '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11');
stubGh(root, { state: 'MERGED', url: 'https://example.test/toy/pull/1' });
