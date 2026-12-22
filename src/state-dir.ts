import { lstatSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const RUN_DIR_PREFIX = 'run-';
const STATUS_FILE = 'status';

export const createStateDir = (parent: string): string =>
  mkdtempSync(join(parent, RUN_DIR_PREFIX));

export const holdsStatus = (stateDir: string): boolean =>
  lstatSync(join(stateDir, STATUS_FILE), { throwIfNoEntry: false }) !==
  undefined;

export const readStatus = (stateDir: string): string =>
  readFileSync(join(stateDir, STATUS_FILE), 'utf8');
