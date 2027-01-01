export type Approvals = Readonly<Record<string, string>>;

const APPROVED = 'always';
const REFUSED = 'never';
const ENTRY =
  /^(push|propose|integrate|external-send|backlog-write)=(always|never)$/;
const REQUIRED = ['push', 'propose'];
export const LIST_SEPARATOR = ' and ';
const YES = /^y(es)?$/i;

// What holds for an action the owner said nothing about, in the order the flags are passed.
const DEFAULTS = {
  push: REFUSED,
  propose: REFUSED,
  integrate: REFUSED,
  teardown: REFUSED,
  'external-send': REFUSED,
  'backlog-write': APPROVED,
};

const QUESTIONS = {
  push: 'push: push the branch of an item? Required [y/N] ',
  propose: 'propose: open a pull request? Required [y/N] ',
  integrate: 'integrate: merge a pull request you did not read? [y/N] ',
  'external-send': 'external-send: send to another service? [y/N] ',
  'backlog-write': 'backlog-write: tick the item in the backlog? [Y/n] ',
};

export type Ask = (question: string) => Promise<string>;

const approvalFrom = (entry: string): readonly [string, string] => {
  const [, action, verdict] = ENTRY.exec(entry) ?? [];
  if (action === undefined || verdict === undefined)
    throw new Error(
      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or infinite, system-cap=<tokens> or infinite, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, auto-compact-window=<tokens>, or keep-awake=always or never; teardown follows integrate`,
    );
  return [action, verdict];
};

export const approvalsFrom = (entries: readonly string[]): Approvals =>
  Object.fromEntries(entries.map(approvalFrom));

export const approvalsOf = (policy: Approvals): Approvals => {
  const approvals = { ...DEFAULTS, ...policy };
  return { ...approvals, teardown: approvals.integrate };
};

export const entriesOf = (policy: Approvals): readonly string[] =>
  Object.entries(approvalsOf(policy)).map((approval) => approval.join('='));

// Compared once complete, so that a default and `teardown` are seen.
export const widenedBy = (
  before: Approvals,
  after: Approvals,
): readonly string[] => {
  const held = entriesOf(before);
  return entriesOf(after).filter(
    (entry) => entry.endsWith(`=${APPROVED}`) && !held.includes(entry),
  );
};

export const isYes = (answer: string): boolean => YES.test(answer);

export const missingApprovals = (policy: Approvals): readonly string[] =>
  REQUIRED.filter((action) => policy[action] !== APPROVED);

export const unpublishable = (missing: readonly string[]): string =>
  `craftory needs ${missing.join(LIST_SEPARATOR)} approved, or no pull request can exist`;

export const refuseUnpublishable = (policy: Approvals): void => {
  const missing = missingApprovals(policy);
  if (missing.length > 0)
    throw new Error(`not registered: ${unpublishable(missing)}`);
};

export const askMissing = async (
  ask: Ask,
  given: Approvals,
): Promise<Approvals> => {
  let policy = given;
  for (const [action, question] of Object.entries(QUESTIONS)) {
    if (action in given) continue;
    const answer = await ask(question);
    if (answer === '') continue;
    policy = { ...policy, [action]: isYes(answer) ? APPROVED : REFUSED };
  }
  return policy;
};
