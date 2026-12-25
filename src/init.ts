import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { refuseUnpublishable } from './approvals.ts';
import { openHome } from './home.ts';
import { type Project, registerProject } from './registry.ts';

const DEFAULT_MANIFEST = '.claude/workflow.md';

const manifestOf = (project: Project): string =>
  project.config === undefined
    ? DEFAULT_MANIFEST
    : `.claude/craft-${project.config}.md`;

const holdsManifest = (repository: string, manifest: string): boolean =>
  lstatSync(join(repository, manifest), { throwIfNoEntry: false }) !==
  undefined;

const backlogDeclaration = (manifest: string, backlog: string): string[] => [
  manifest,
  '---',
  'backlog:',
  '  source: file',
  `  ref: ${backlog}`,
  '---',
];

export const init = (home: string, project: Project): void => {
  refuseUnpublishable(project.policy);
  openHome(home);
  registerProject(home, project);
};

export const linesToCommit = (project: Project): readonly string[] => {
  const manifest = manifestOf(project);
  if (holdsManifest(project.path, manifest)) return [];
  return backlogDeclaration(manifest, project.backlog);
};
