import { ITEM_ID } from './backlog.ts';
import type { Project } from './registry.ts';

// What a run does when its engine reaches a boundary between two phases.
export type CutMode = 'continue' | 'compact' | 'split';

// The mode of each entry of the policy, by the name of the entry.
export type CutModes = Readonly<Record<string, string>>;

type Setting = Pick<Project, 'cutModes'>;

// The flag of craft that holds the mode of a run.
export const MODE_FLAG = '--boundaries';
const PROJECT_ENTRY = 'cut-mode';
const DEFAULT: CutMode = 'continue';
const ENTRY = new RegExp(`^(cut-mode(?:-${ITEM_ID.source})?)=(\\w+)$`);

const isCutMode = (mode: string | undefined): mode is CutMode =>
  mode === 'continue' || mode === 'compact' || mode === 'split';

export const isCutModeEntry = (entry: string): boolean =>
  entry.startsWith(PROJECT_ENTRY);

const refusalOf = (entry: string): string =>
  `not a cut mode: ${entry}; give cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split`;

const cutModeFrom = (entry: string): readonly [string, CutMode] => {
  const [, name, mode] = ENTRY.exec(entry) ?? [];
  if (name === undefined || !isCutMode(mode)) throw new Error(refusalOf(entry));
  return [name, mode];
};

export const cutModesFrom = (entries: readonly string[]): CutModes =>
  Object.fromEntries(entries.map(cutModeFrom));

// The record is read back unchecked: a value that is not known must not reach the prompt.
const firstKnown = (...modes: readonly (string | undefined)[]): CutMode =>
  modes.find(isCutMode) ?? DEFAULT;

export const cutModeOf = ({ cutModes = {} }: Setting, item: string): CutMode =>
  firstKnown(cutModes[`${PROJECT_ENTRY}-${item}`], cutModes[PROJECT_ENTRY]);

// The flags are those of a launch line. A join has none, and neither has a run launched before there were cut modes.
export const launchedCutMode = (
  flags: readonly string[],
): CutMode | undefined => {
  const mode = flags.find((_, index) => flags[index - 1] === MODE_FLAG);
  return isCutMode(mode) ? mode : undefined;
};

export const cutModeEntriesOf = ({
  cutModes = {},
}: Setting): readonly string[] => {
  const { [PROJECT_ENTRY]: shared, ...own } = cutModes;
  return [
    `${PROJECT_ENTRY}=${firstKnown(shared)}`,
    ...Object.entries(own)
      .filter(([, mode]) => isCutMode(mode))
      .map((entry) => entry.join('=')),
  ];
};
