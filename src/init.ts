import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { openHome } from './home.ts';
import { type Project, registerProject } from './registry.ts';

const DEFAULT_MANIFEST = '.claude/workflow.md';

const manifestOf = (project: Project): string =>
  project.config === undefined
    ? DEFAULT_MANIFEST
    : `.claude/craft-${project.config}.md`;

const backlogDeclaration = (manifest: string, backlog: string): string[] => [
  manifest,
  '---',
  'backlog:',
  '  source: file',
  `  ref: ${backlog}`,
  '---',
];

export const init = (home: string, project: Project): void => {
  openHome(home);
  registerProject(home, project);
};

export const linesToCommit = (project: Project): readonly string[] => {
  const manifest = manifestOf(project);
  if (
    lstatSync(join(project.path, manifest), { throwIfNoEntry: false }) !==
    undefined
  )
    return [];
  return backlogDeclaration(manifest, project.backlog);
};
