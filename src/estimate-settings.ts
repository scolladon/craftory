import { isSize, SIZES, type Size } from './backlog.ts';
import { tokensFrom } from './caps.ts';

// A number: from that many tokens on.
export type Approval = 'always' | 'never' | number;

// The tokens that an item of a size is expected to spend while no item of that size is finished.
export type EstimateSettings = Readonly<Partial<Record<Size, number>>> & {
  readonly approval?: Approval;
};

const PREFIX = 'estimate-';
const APPROVAL = 'approval';
const ALWAYS = 'always';
const NEVER = 'never';
const ENTRY = /^estimate-(S|M|L|approval)=(.*)$/;
const KEYS = [...SIZES, APPROVAL] as const;

export const isEstimateEntry = (entry: string): boolean =>
  entry.startsWith(PREFIX);

const approvalFrom = (text: string): Approval =>
  text === ALWAYS || text === NEVER ? text : tokensFrom(text);

const settingFrom = (entry: string): EstimateSettings => {
  const [, key, value = ''] = ENTRY.exec(entry) ?? [];
  if (key === undefined)
    throw new Error(
      `not an estimate: ${entry}; give estimate-S, estimate-M or estimate-L=<tokens>, or estimate-approval=always, never or <tokens>`,
    );
  return isSize(key)
    ? { [key]: tokensFrom(value) }
    : { approval: approvalFrom(value) };
};

export const estimatesFrom = (entries: readonly string[]): EstimateSettings =>
  entries
    .map(settingFrom)
    .reduce((settings, setting) => Object.assign(settings, setting), {});

const entryOf = (
  settings: EstimateSettings,
  key: (typeof KEYS)[number],
): string => `${PREFIX}${key}=${settings[key]}`;

export const estimateEntriesOf = (
  settings: EstimateSettings = {},
): readonly string[] =>
  KEYS.filter((key) => settings[key] !== undefined).map((key) =>
    entryOf(settings, key),
  );

// With no estimate there is no figure to compare: the owner decides.
// A value that craftory did not write asks too.
export const needsApproval = (
  { approval = NEVER }: EstimateSettings = {},
  tokens: number | undefined,
): boolean => {
  if (typeof approval !== 'number') return approval !== NEVER;
  return tokens === undefined || tokens >= approval;
};

// From this many tokens on, the owner approves.
const thresholdOf = ({ approval = NEVER }: EstimateSettings): number => {
  if (typeof approval === 'number') return approval;
  return approval === NEVER ? Number.POSITIVE_INFINITY : 0;
};

// A default can take its size under the threshold, and so out of the approval.
const escapes = (
  before: EstimateSettings,
  after: EstimateSettings,
  size: Size,
): boolean =>
  needsApproval(before, before[size]) &&
  needsApproval(after, before[size]) &&
  !needsApproval(after, after[size]);

export const widenedEstimates = (
  before: EstimateSettings = {},
  after: EstimateSettings = {},
): readonly string[] => {
  const sizes = SIZES.filter((size) => escapes(before, after, size));
  const isLooser = thresholdOf(after) > thresholdOf(before);
  return [
    ...sizes.map((size) => entryOf(after, size)),
    ...(isLooser ? [entryOf({ approval: NEVER, ...after }, APPROVAL)] : []),
  ];
};
