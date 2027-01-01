import { describe, expect, it } from 'vitest';
import {
  approvalsFrom,
  approvalsOf,
  askMissing,
  entriesOf,
  refuseUnpublishable,
  widenedBy,
} from '../src/approvals.ts';

describe('approvalsFrom', () => {
  it.each(['push', 'propose', 'integrate', 'external-send', 'backlog-write'])(
    'Given %s with each verdict, When the entries are read, Then the approvals hold the verdict',
    (action) => {
      // Arrange
      const sut = approvalsFrom;

      // Act
      const result = [sut([`${action}=always`]), sut([`${action}=never`])];

      // Assert
      expect(result).toEqual([{ [action]: 'always' }, { [action]: 'never' }]);
    },
  );

  it('Given one action twice, When the entries are read, Then the last one wins', () => {
    // Arrange
    const sut = approvalsFrom;

    // Act
    const result = sut(['push=always', 'push=never']);

    // Assert
    expect(result).toEqual({ push: 'never' });
  });

  it.each([
    'push',
    'push=',
    '=always',
    'push=ask',
    'push=always=never',
    'git-push=always',
    'nope=always',
    'isolate=always',
    'commit=always',
    'teardown=always',
  ])(
    'Given the entry %s after a good one, When the entries are read, Then it throws and names it',
    (entry) => {
      // Arrange
      const sut = approvalsFrom;

      // Act
      const result = () => sut(['propose=always', entry]);

      // Assert
      expect(result).toThrow(
        new Error(
          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or infinite, system-cap=<tokens> or infinite, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, auto-compact-window=<tokens>, or keep-awake=always or never; teardown follows integrate`,
        ),
      );
    },
  );
});

describe('approvalsOf', () => {
  it.each([
    {
      given: 'no approval',
      policy: {},
      expected: {
        push: 'never',
        propose: 'never',
        integrate: 'never',
        teardown: 'never',
        'external-send': 'never',
        'backlog-write': 'always',
      },
    },
    {
      given: 'a push approved and a backlog write refused',
      policy: { push: 'always', 'backlog-write': 'never' },
      expected: {
        push: 'always',
        propose: 'never',
        integrate: 'never',
        teardown: 'never',
        'external-send': 'never',
        'backlog-write': 'never',
      },
    },
    {
      given: 'a merge approved',
      policy: { integrate: 'always' },
      expected: {
        push: 'never',
        propose: 'never',
        integrate: 'always',
        teardown: 'always',
        'external-send': 'never',
        'backlog-write': 'always',
      },
    },
    {
      given: 'a merge refused with a teardown approved',
      policy: { integrate: 'never', teardown: 'always' },
      expected: {
        push: 'never',
        propose: 'never',
        integrate: 'never',
        teardown: 'never',
        'external-send': 'never',
        'backlog-write': 'always',
      },
    },
  ])(
    'Given $given, When its approvals are asked, Then the defaults fill it and teardown follows integrate',
    ({ policy, expected }) => {
      // Arrange
      const sut = approvalsOf;

      // Act
      const result = sut(policy);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('entriesOf', () => {
  it('Given a policy in another order, When its entries are asked, Then the six come in the order of the table', () => {
    // Arrange
    const sut = entriesOf;

    // Act
    const result = sut({ integrate: 'always', push: 'always' });

    // Assert
    expect(result).toEqual([
      'push=always',
      'propose=never',
      'integrate=always',
      'teardown=always',
      'external-send=never',
      'backlog-write=always',
    ]);
  });
});

describe('refuseUnpublishable', () => {
  it.each([
    { policy: { propose: 'always' }, missing: 'push' },
    { policy: { push: 'always', propose: 'never' }, missing: 'propose' },
    { policy: {}, missing: 'push and propose' },
  ])(
    'Given the policy $policy, When it is checked, Then it throws and names $missing',
    ({ policy, missing }) => {
      // Arrange
      const sut = refuseUnpublishable;

      // Act
      const result = () => sut(policy);

      // Assert
      expect(result).toThrow(
        new Error(
          `not registered: craftory needs ${missing} approved, or no pull request can exist`,
        ),
      );
    },
  );

  it('Given push and propose approved, When the policy is checked, Then it does not throw', () => {
    // Arrange
    const sut = refuseUnpublishable;

    // Act
    const result = () => sut({ push: 'always', propose: 'always' });

    // Assert
    expect(result).not.toThrow();
  });
});

describe('widenedBy', () => {
  it.each([
    {
      change: 'integrate from never to always',
      before: { integrate: 'never' },
      after: { integrate: 'always' },
      widened: ['integrate=always', 'teardown=always'],
    },
    {
      change: 'push from its default to always',
      before: {},
      after: { push: 'always' },
      widened: ['push=always'],
    },
    {
      change: 'backlog-write from never to its default',
      before: { 'backlog-write': 'never' },
      after: {},
      widened: ['backlog-write=always'],
    },
    {
      change: 'backlog-write from its default to always',
      before: {},
      after: { 'backlog-write': 'always' },
      widened: [],
    },
    {
      change: 'push from always to never',
      before: { push: 'always' },
      after: { push: 'never' },
      widened: [],
    },
  ])(
    'Given $change, When the approvals are compared, Then the widened ones are $widened',
    ({ before, after, widened }) => {
      // Arrange
      const sut = widenedBy;

      // Act
      const result = sut(before, after);

      // Assert
      expect(result).toEqual(widened);
    },
  );
});

const answering = (...answers: readonly string[]) => {
  const questions: string[] = [];
  const ask = async (question: string): Promise<string> => {
    questions.push(question);
    return answers[questions.length - 1] ?? '';
  };
  return { ask, questions };
};

describe('askMissing', () => {
  it('Given no approval, When the owner answers, Then the five questions are asked in order, yes approves, any other text refuses and an empty answer is left out', async () => {
    // Arrange
    const sut = askMissing;
    const { ask, questions } = answering('y', 'YES', '', 'yesterday', 'n');

    // Act
    const result = await sut(ask, {});

    // Assert
    expect(questions).toEqual([
      'push: push the branch of an item? Required [y/N] ',
      'propose: open a pull request? Required [y/N] ',
      'integrate: merge a pull request you did not read? [y/N] ',
      'external-send: send to another service? [y/N] ',
      'backlog-write: tick the item in the backlog? [Y/n] ',
    ]);
    expect(result).toStrictEqual({
      push: 'always',
      propose: 'always',
      'external-send': 'never',
      'backlog-write': 'never',
    });
  });

  it('Given approvals from flags, When the owner answers, Then only the other actions are asked and the given ones are kept', async () => {
    // Arrange
    const sut = askMissing;
    const { ask, questions } = answering('Y', 'okay', 'y');

    // Act
    const result = await sut(ask, { push: 'never', propose: 'always' });

    // Assert
    expect(questions).toEqual([
      'integrate: merge a pull request you did not read? [y/N] ',
      'external-send: send to another service? [y/N] ',
      'backlog-write: tick the item in the backlog? [Y/n] ',
    ]);
    expect(result).toStrictEqual({
      push: 'never',
      propose: 'always',
      integrate: 'always',
      'external-send': 'never',
      'backlog-write': 'always',
    });
  });
});
