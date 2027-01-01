import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AutoAccept } from './auto-accept.ts';
import type { Caps } from './caps.ts';
import type { CutModes } from './cut-mode.ts';
import type { EstimateSettings } from './estimate-settings.ts';
import type { KeepAwake } from './keep-awake.ts';
import type { OnBlocked } from './on-blocked.ts';

export type Project = {
  readonly name: string;
  readonly path: string;
  readonly backlog: string;
  readonly prd?: string;
  readonly engine: string;
  readonly config?: string;
  readonly channel: string;
  readonly policy: Readonly<Record<string, string>>;
  // The records written before there were caps have none.
  readonly caps?: Partial<Caps>;
  // The records written before there were estimates have none.
  readonly estimates?: EstimateSettings;
  // The records written before there was a choice have none.
  readonly onBlocked?: OnBlocked;
  // The records written before a project could accept its items have none.
  readonly autoAccept?: AutoAccept;
  // The records written before there were cut modes have none.
  readonly cutModes?: CutModes;
  // In minutes. The records written before there was a stall delay have none.
  readonly stallDelay?: number;
  // In tokens. A project with no window set has none.
  readonly autoCompactWindow?: number;
  // The records written before the machine could be held awake have none.
  readonly keepAwake?: KeepAwake;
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
  // One record for each path: the approvals typed last are the only ones there.
  const others = readProjects(home).filter(
    ({ name, path }) => name !== project.name && path !== project.path,
  );
  const registry: Registry = Object.fromEntries(
    [...others, project].map((record) => [record.name, record]),
  );
  writeFileSync(registryPath(home), JSON.stringify(registry));
};
