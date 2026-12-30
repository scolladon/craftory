import type { Project } from './registry.ts';

// What a run does when its engine reaches a boundary between two phases.
export type CutMode = 'continue' | 'compact';

// The mode of each entry of the policy, by the name of the entry.
export type CutModes = Readonly<Record<string, string>>;

type Setting = Pick<Project, 'cutModes'>;

const PROJECT_ENTRY = 'cut-mode';
const DEFAULT: CutMode = 'continue';

const isCutMode = (mode: string | undefined): mode is CutMode =>
  mode === 'continue' || mode === 'compact';

// The record is read back unchecked: a value that is not known must not reach the prompt.
export const cutModeOf = ({ cutModes = {} }: Setting, item: string): CutMode =>
  [cutModes[`${PROJECT_ENTRY}-${item}`], cutModes[PROJECT_ENTRY]].find(
    isCutMode,
  ) ?? DEFAULT;
