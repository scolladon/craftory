import type { Project } from './registry.ts';

// What a run does when its engine reaches a boundary between two phases.
export type CutMode = 'continue' | 'compact';

// The mode of each entry of the policy, by the name of the entry.
export type CutModes = Readonly<Record<string, string>>;

type Setting = Pick<Project, 'cutModes'>;

const PROJECT_ENTRY = 'cut-mode';
const DEFAULT: CutMode = 'continue';
const SPLIT = 'split';
const ENTRY = /^(cut-mode(?:-\w[\w-]*)?)=(\w+)$/;

const isCutMode = (mode: string | undefined): mode is CutMode =>
  mode === 'continue' || mode === 'compact';

export const isCutModeEntry = (entry: string): boolean =>
  entry.startsWith(PROJECT_ENTRY);

const refusalOf = (entry: string, mode: string | undefined): string =>
  mode === SPLIT
    ? `split is refused: craftory does not start the next session of a split run, so its item would end blocked: ${entry}`
    : `not a cut mode: ${entry}; give cut-mode=continue or compact, or cut-mode-<item>=continue or compact`;

const cutModeFrom = (entry: string): readonly [string, CutMode] => {
  const [, name, mode] = ENTRY.exec(entry) ?? [];
  if (name === undefined || !isCutMode(mode))
    throw new Error(refusalOf(entry, mode));
  return [name, mode];
};

export const cutModesFrom = (entries: readonly string[]): CutModes =>
  Object.fromEntries(entries.map(cutModeFrom));

// The record is read back unchecked: a value that is not known must not reach the prompt.
const firstKnown = (...modes: readonly (string | undefined)[]): CutMode =>
  modes.find(isCutMode) ?? DEFAULT;

export const cutModeOf = ({ cutModes = {} }: Setting, item: string): CutMode =>
  firstKnown(cutModes[`${PROJECT_ENTRY}-${item}`], cutModes[PROJECT_ENTRY]);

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
