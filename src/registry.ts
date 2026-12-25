import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Project = {
  readonly name: string;
  readonly path: string;
  readonly backlog: string;
  readonly prd?: string;
  readonly engine: string;
  readonly config?: string;
  readonly channel: string;
  readonly policy: Readonly<Record<string, string>>;
};

type Registry = Readonly<Record<string, Project>>;

const REGISTRY_FILE = 'projects.json';

const registryPath = (home: string): string => join(home, REGISTRY_FILE);

const readRegistry = (home: string): Registry => {
  const file = registryPath(home);
  if (lstatSync(file, { throwIfNoEntry: false }) === undefined) return {};
  // Explicit utf8 types the read as a string; a Buffer parses to the same value.
  return JSON.parse(readFileSync(file, 'utf8'));
};

export const readProjects = (home: string): readonly Project[] =>
  Object.values(readRegistry(home));

export const registerProject = (home: string, project: Project): void => {
  const { [project.name]: _replaced, ...others } = readRegistry(home);
  // The last registered goes last: it is the one used when two names share a path.
  const registry: Registry = { ...others, [project.name]: project };
  writeFileSync(registryPath(home), JSON.stringify(registry));
};
