import type { Transition } from '../src/journal.ts';

export const itemOrder = (
  kind: 'accept' | 'park',
  path: string,
  item: string,
): Transition => ({ kind, path, item, origin: 'cli' });
