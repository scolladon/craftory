import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readItems } from '../src/backlog.ts';
import { journalPath } from '../src/home.ts';
import {
  appendEvent,
  type JournalEvent,
  readJournal,
  type Transition,
} from '../src/journal.ts';
import {
  heldState,
  isPassedOver,
  type ProjectState,
  restingState,
  tell,
  tellPassedOver,
} from '../src/project-state.ts';
import type { Project } from '../src/registry.ts';
import type { Scope } from '../src/scheduler.ts';
import { itemOrder } from './orders.ts';

const TOY = '/work/toy';
const OTHER = '/work/other';
const AT = '2026-01-01T00:00:00.000Z';
const URL = 'https://example.test/toy/pull/1';
const ITEMS = readItems(
  [
    '- [x] **T-000** Ticked',
    '- [ ] **T-001** First',
    '- [ ] **T-002** Second',
    '- [ ] **T-003** Depends on the first',
    '  - deps: T-001',
    '- [ ] **T-004** Depends on both',
    '  - deps: T-001, T-002',
  ].join('\n'),
);

const PROJECT: Project = {
  name: 'toy',
  path: TOY,
  backlog: 'BACKLOG.md',
  engine: 'craft',
  channel: 'cli',
  policy: {},
};

const at = (transition: Transition): JournalEvent => ({
  ...transition,
  at: AT,
});
const accept = (item: string, path = TOY) =>
  at(itemOrder('accept', path, item));
const park = (item: string, path = TOY) => at(itemOrder('park', path, item));
const done = (item: string) => at({ kind: 'done', path: TOY, item });
const skip = (item: string) =>
  at({ kind: 'skip', path: TOY, item, origin: 'cli' });
const blocked = (item: string) =>
  at({ kind: 'blocked', path: TOY, item, reason: 'tests are red' });
const capped = (item: string) =>
  at({
    kind: 'capped',
    path: TOY,
    item,
    tokens: 20,
    reason: '20 of 10 tokens spent',
  });
const halted = (item: string, path = TOY) =>
  at({ kind: 'halted', path, item, reason: 'its cause' });
const awaitingMerge = (item: string) =>
  at({ kind: 'awaiting-merge', path: TOY, item, url: URL });
const pause = (path = TOY) => at({ kind: 'pause', path, origin: 'cli' });
const resume = (path = TOY) => at({ kind: 'start', path, origin: 'cli' });

const ITEM_ORDER = 'craftory retry, accept, skip or park <item>';
const CAPPED_ORDER = 'craftory retry --cap <tokens>, skip or park <item>';
const MIXED_ORDER = `${ITEM_ORDER}; for a capped item, ${CAPPED_ORDER}`;
const HALTED: ProjectState = {
  state: 'halted',
  reason: 'T-001: its cause',
  endedBy: ITEM_ORDER,
};
const PAUSED: ProjectState = {
  state: 'paused',
  reason: 'craftory pause',
  endedBy: 'craftory start',
};
const MERGE: ProjectState = {
  state: 'waiting',
  reason: `T-001 waits for the merge of ${URL}`,
  endedBy: 'the pull request merged or closed',
};
const DONE: ProjectState = {
  state: 'done',
  reason: 'every accepted item is done or skipped',
  endedBy: 'a new item, accepted',
};

const blockedOn = (reason: string, order = ITEM_ORDER): ProjectState => ({
  state: 'waiting',
  reason,
  endedBy: order,
});
const stalledOn = (reason: string, order = ITEM_ORDER): ProjectState => ({
  state: 'stalled',
  reason,
  endedBy: `the dependency ticked, or ${order}`,
});
const proposed = (ids: string): ProjectState => ({
  state: 'waiting',
  reason: `not accepted yet: ${ids}`,
  endedBy: 'craftory accept or park <item>',
});

describe('heldState', () => {
  it.each([
    { given: 'no event', events: [] },
    { given: 'a blocked item', events: [blocked('T-001')] },
    {
      given: 'a halted item in another project',
      events: [halted('T-001', OTHER)],
    },
    { given: 'a pause then a start', events: [pause(), resume()] },
    { given: 'a pause in another project', events: [pause(OTHER)] },
  ])(
    'Given $given, When read, Then the journal holds no state',
    ({ events }) => {
      // Arrange
      const sut = heldState;

      // Act
      const result = sut(events, TOY);

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it.each([
    { given: 'a halted item', events: [halted('T-001')], expected: HALTED },
    {
      given: 'an item halted after it was done',
      events: [done('T-001'), halted('T-001')],
      expected: { ...HALTED, endedBy: 'craftory skip T-001' },
    },
    {
      given: 'a halted item and an open pull request',
      events: [awaitingMerge('T-002'), halted('T-001')],
      expected: HALTED,
    },
    {
      given: 'a halted item and a pause',
      events: [halted('T-001'), pause()],
      expected: HALTED,
    },
    {
      given: 'a start then a pause',
      events: [resume(), pause()],
      expected: PAUSED,
    },
    {
      given: 'a pause then a skip of an item',
      events: [pause(), skip('T-001')],
      expected: PAUSED,
    },
    {
      given: 'a pause then a start in another project',
      events: [pause(), resume(OTHER)],
      expected: PAUSED,
    },
    {
      given: 'an open pull request then a pause',
      events: [awaitingMerge('T-001'), pause()],
      expected: PAUSED,
    },
    {
      given: 'an open pull request',
      events: [awaitingMerge('T-001')],
      expected: MERGE,
    },
  ])(
    'Given $given, When read, Then the project is $expected.state',
    ({ events, expected }) => {
      // Arrange
      const sut = heldState;

      // Act
      const result = sut(events, TOY);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('restingState', () => {
  const allParked = ['T-001', 'T-002', 'T-003', 'T-004'].map((id) => park(id));

  it.each([
    {
      given: 'all parked and T-001 accepted',
      events: [...allParked, accept('T-001')],
    },
    {
      given: 'T-001 accepted and the others proposed',
      events: [accept('T-001')],
    },
  ])('Given $given, When read, Then an item can be built', ({ events }) => {
    // Arrange
    const sut = restingState;

    // Act
    const result = sut(
      { events, path: TOY, items: ITEMS, autoAccept: 'ask' },
      'ask',
    );

    // Assert
    expect(result).toBeUndefined();
  });

  it.each([
    {
      given: 'all parked, T-001 blocked and T-002 accepted',
      events: [...allParked, blocked('T-001'), accept('T-002')],
      expected: blockedOn('T-001 is blocked: tests are red'),
    },
    {
      given: 'all parked, T-002 blocked then T-001 blocked',
      events: [...allParked, blocked('T-002'), blocked('T-001')],
      expected: blockedOn(
        'T-001 is blocked: tests are red; T-002 is blocked: tests are red',
      ),
    },
    {
      given: 'all parked, T-001 capped and T-002 blocked',
      events: [...allParked, capped('T-001'), blocked('T-002')],
      expected: blockedOn(
        'T-001 is capped: 20 of 10 tokens spent; T-002 is blocked: tests are red',
        MIXED_ORDER,
      ),
    },
    {
      given: 'all parked and T-001 capped',
      events: [...allParked, capped('T-001')],
      expected: blockedOn(
        'T-001 is capped: 20 of 10 tokens spent',
        CAPPED_ORDER,
      ),
    },
    {
      given: 'T-001 capped and its dependent accepted',
      events: [...allParked, capped('T-001'), accept('T-003')],
      expected: stalledOn(
        'T-001 is capped: 20 of 10 tokens spent; T-003 depends on T-001 (capped)',
        MIXED_ORDER,
      ),
    },
    {
      given: 'all parked and a ticked item blocked',
      events: [...allParked, blocked('T-000')],
      expected: DONE,
    },
    {
      given: 'T-001 blocked and both its dependents accepted',
      events: [
        ...allParked,
        blocked('T-001'),
        accept('T-003'),
        accept('T-004'),
      ],
      expected: stalledOn(
        'T-001 is blocked: tests are red; T-003 depends on T-001 (blocked); T-004 depends on T-001 (blocked), T-002 (parked)',
      ),
    },
    {
      given: 'T-003 accepted and the others proposed',
      events: [accept('T-003')],
      expected: stalledOn('T-003 depends on T-001 (proposed)'),
    },
    {
      given: 'T-001 done and not ticked, T-003 accepted',
      events: [...allParked, done('T-001'), accept('T-003')],
      expected: stalledOn('T-003 depends on T-001 (done)'),
    },
    {
      given: 'T-001 skipped and T-003 accepted',
      events: [...allParked, skip('T-001'), accept('T-003')],
      expected: stalledOn('T-003 depends on T-001 (skipped)'),
    },
    {
      given: 'T-002 blocked and T-001 halted',
      events: [blocked('T-002'), halted('T-001')],
      expected: HALTED,
    },
    {
      given: 'T-001 done and T-002 parked',
      events: [done('T-001'), park('T-002')],
      expected: proposed('T-003, T-004'),
    },
    {
      given: 'the parks in another project',
      events: ['T-001', 'T-002', 'T-003', 'T-004'].map((id) => park(id, OTHER)),
      expected: proposed('T-001, T-002, T-003, T-004'),
    },
    { given: 'all parked', events: allParked, expected: DONE },
  ])(
    'Given $given, When read, Then the project is $expected.state',
    ({ events, expected }) => {
      // Arrange
      const sut = restingState;

      // Act
      const result = sut(
        { events, path: TOY, items: ITEMS, autoAccept: 'ask' },
        'ask',
      );

      // Assert
      expect(result).toEqual(expected);
    },
  );

  it.each([
    {
      given: 'no order at all',
      events: [],
      expected: undefined,
    },
    {
      given: 'each item done, skipped or parked',
      events: [done('T-001'), skip('T-002'), park('T-003'), park('T-004')],
      expected: DONE,
    },
    {
      given: 'two items with no order whose dependencies are held back',
      events: [park('T-001'), skip('T-002')],
      expected: stalledOn(
        'T-003 depends on T-001 (parked); T-004 depends on T-001 (parked), T-002 (skipped)',
      ),
    },
  ])(
    'Given a project that accepts every item and $given, When the state is read, Then it never waits for an accept',
    ({ events, expected }) => {
      // Arrange
      const sut = restingState;
      const scope: Scope = {
        events,
        path: TOY,
        items: ITEMS,
        autoAccept: 'always',
      };

      // Act
      const result = sut(scope, 'ask');

      // Assert
      expect(result).toEqual(expected);
    },
  );

  it('Given an open item whose dependency holds control characters, When the state is read, Then the reason holds none', () => {
    // Arrange
    const items = readItems(
      '- [ ] **T-001** First\n  - deps: T-9\u001b[2J\u0007',
    );
    const sut = restingState;

    // Act
    const result = sut(
      { events: [accept('T-001')], path: TOY, items, autoAccept: 'ask' },
      'ask',
    );

    // Assert
    expect(result?.reason).toBe('T-001 depends on T-9 [2J (proposed)');
  });
});

describe('restingState under next', () => {
  const items = readItems(
    [
      '- [ ] **T-001** First',
      '- [ ] **T-002** Second',
      '- [ ] **T-003** Third',
      '- [ ] **T-004** Depends on the first',
      '  - deps: T-001',
    ].join('\n'),
  );
  const accepted = ['T-001', 'T-002', 'T-003', 'T-004'].map((id) => accept(id));
  const stateOf = (events: readonly JournalEvent[]) =>
    restingState({ events, path: TOY, items, autoAccept: 'ask' }, 'next');

  it.each([
    { given: 'T-001 blocked', events: [blocked('T-001')] },
    {
      given: 'T-001 and T-002 blocked',
      events: [blocked('T-001'), blocked('T-002')],
    },
  ])(
    'Given $given and T-003 ready, When read, Then an item can be built',
    ({ events }) => {
      // Arrange
      const sut = stateOf;

      // Act
      const result = sut([...accepted, ...events]);

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it.each([
    {
      given: 'T-001 capped and T-002 ready',
      events: [capped('T-001')],
      expected: blockedOn(
        'T-001 is capped: 20 of 10 tokens spent',
        CAPPED_ORDER,
      ),
    },
    {
      given: 'T-001 blocked, T-002 capped and T-003 ready',
      events: [blocked('T-001'), capped('T-002')],
      expected: blockedOn(
        'T-001 is blocked: tests are red; T-002 is capped: 20 of 10 tokens spent',
        MIXED_ORDER,
      ),
    },
    {
      given: 'T-001 blocked and the others parked',
      events: [blocked('T-001'), park('T-002'), park('T-003'), park('T-004')],
      expected: blockedOn('T-001 is blocked: tests are red'),
    },
    {
      given: 'T-001 blocked and only its dependent open',
      events: [blocked('T-001'), park('T-002'), park('T-003')],
      expected: stalledOn(
        'T-001 is blocked: tests are red; T-004 depends on T-001 (blocked)',
      ),
    },
    {
      given: 'T-002 blocked, T-001 halted and T-003 ready',
      events: [blocked('T-002'), halted('T-001')],
      expected: HALTED,
    },
    {
      given: 'T-001 blocked, a pause and T-002 ready',
      events: [blocked('T-001'), pause()],
      expected: PAUSED,
    },
    {
      given: 'T-002 blocked, an open pull request and T-003 ready',
      events: [blocked('T-002'), awaitingMerge('T-001')],
      expected: MERGE,
    },
  ])(
    'Given $given, When read, Then the project is $expected.state',
    ({ events, expected }) => {
      // Arrange
      const sut = stateOf;

      // Act
      const result = sut([...accepted, ...events]);

      // Assert
      expect(result).toEqual(expected);
    },
  );
});

describe('isPassedOver', () => {
  const next: Pick<Project, 'onBlocked'> = { onBlocked: 'next' };

  it.each([
    {
      given: 'next and a blocked item',
      setting: next,
      last: blocked,
      expected: true,
    },
    {
      given: 'ask and a blocked item',
      setting: { onBlocked: 'ask' } as const,
      last: blocked,
      expected: false,
    },
    {
      given: 'no setting and a blocked item',
      setting: {},
      last: blocked,
      expected: false,
    },
    {
      given: 'next and a capped item',
      setting: next,
      last: capped,
      expected: false,
    },
    {
      given: 'next and a halted item',
      setting: next,
      last: halted,
      expected: false,
    },
    {
      given: 'next and a skipped item',
      setting: next,
      last: skip,
      expected: false,
    },
  ])(
    'Given $given, When asked, Then the answer is $expected',
    ({ setting, last, expected }) => {
      // Arrange
      const sut = isPassedOver;
      const scope: Scope = {
        events: [last('T-001')],
        path: TOY,
        items: ITEMS,
        autoAccept: 'ask',
      };

      // Act
      const result = sut({ ...PROJECT, ...setting }, scope, 'T-001');

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('tellPassedOver', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Given two blocked items and a ticked one, When told, Then each open one has its line with the orders that work', () => {
    // Arrange
    const sut = tellPassedOver;
    const print = vi.spyOn(console, 'log').mockReturnValue();
    const events = [blocked('T-000'), blocked('T-002'), blocked('T-001')];

    // Act
    sut(PROJECT, { events, path: TOY, items: ITEMS, autoAccept: 'ask' });

    // Assert
    expect(print.mock.calls).toEqual(
      ['T-001', 'T-002'].map((id) => [
        `toy goes on without ${id}, blocked: tests are red\n  ends with: craftory skip or park ${id}, or craftory retry ${id} once craftory start has ended`,
      ]),
    );
  });
});

describe('tell', () => {
  let home: string;

  const states = (path: string) =>
    readJournal(journalPath(home)).filter(
      (event) => event.kind === 'state' && event.path === path,
    );

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'craftory-state-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(home, { recursive: true, force: true });
  });

  it('Given a state already told, When told again, Then it is printed twice and journalled once', () => {
    // Arrange
    const sut = tell;
    const message = `toy is halted: ${HALTED.reason}\n  ends with: ${ITEM_ORDER}`;

    // Act
    sut(home, PROJECT, HALTED);
    sut(home, PROJECT, HALTED);

    // Assert
    expect(vi.mocked(console.log).mock.calls).toEqual([[message], [message]]);
    expect(states(TOY)).toEqual([
      { kind: 'state', path: TOY, ...HALTED, at: expect.any(String) },
    ]);
  });

  const launch: Transition = {
    kind: 'launch',
    path: TOY,
    item: 'T-001',
    name: 'toy-T-001-1',
    prompt: '/craft:run T-001',
    flags: [],
    approvals: {},
    stateDir: '/work/runs/1',
  };
  const order = itemOrder('accept', TOY, 'T-001');

  it.each([
    { given: 'a launch', between: launch, second: HALTED, count: 2 },
    {
      given: 'a launch in another project',
      between: { ...launch, path: OTHER },
      second: HALTED,
      count: 1,
    },
    {
      given: 'a state of another project with another reason',
      between: { kind: 'state', path: OTHER, ...PAUSED } as const,
      second: HALTED,
      count: 1,
    },
    {
      given: 'an order and then another reason',
      between: order,
      second: { ...HALTED, reason: 'another reason' },
      count: 2,
    },
    {
      given: 'an order and then another state with the same reason',
      between: order,
      second: { ...HALTED, state: 'waiting' } as const,
      count: 2,
    },
  ])(
    'Given $given, When told again, Then the project has $count state events',
    ({ between, second, count }) => {
      // Arrange
      const sut = tell;
      sut(home, PROJECT, HALTED);
      appendEvent(journalPath(home), between);

      // Act
      sut(home, PROJECT, second);

      // Assert
      expect(states(TOY)).toHaveLength(count);
    },
  );
});
