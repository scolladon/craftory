import type { Project } from './registry.ts';

// What a project does after a blocked item: wait for the owner, or go on with the next ready item.
export type OnBlocked = 'ask' | 'next';

type Setting = Pick<Project, 'onBlocked'>;

export const onBlockedOf = ({ onBlocked = 'ask' }: Setting): OnBlocked =>
  onBlocked;
