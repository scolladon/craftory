import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { refuseUnpublishable } from './approvals.ts';
import { openHome } from './home.ts';
import { type Project, registerProject } from './registry.ts';

const DEFAULT_MANIFEST = '.claude/workflow.md';

export const manifestOf = (project: Project): string =>
  project.config === undefined
    ? DEFAULT_MANIFEST
    : `.claude/craft-${project.config}.md`;

const holdsManifest = (repository: string, manifest: string): boolean =>
  lstatSync(join(repository, manifest), { throwIfNoEntry: false }) !==
  undefined;

export const backlogKey = (backlog: string): readonly string[] => [
  'backlog:',
  '  source: file',
  `  ref: ${backlog}`,
];

const backlogDeclaration = (manifest: string, backlog: string): string[] => [
  manifest,
  '---',
  ...backlogKey(backlog),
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
