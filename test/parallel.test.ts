import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendEvent, readJournal } from '../src/journal.ts';
import { type Start, start } from '../src/start.ts';
import { NO_HOLD } from './caffeinate.ts';
import { calls, keepCheck, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { APPROVALS, CAPS, promptOf } from './scene.ts';
import { endTurn, writeStatus } from './session.ts';

const POLL_MS = 1000;
const MERGE_POLL_MS = 60_000;
const BACKLOG = '- [ ] **T-001** Item\n- [ ] **T-002** Item\n';
const TOY_ID = '11111111-5d0c-4b7e-9f43-0c7a3f1f5b11';
const OTHER_ID = '22222222-5d0c-4b7e-9f43-0c7a3f1f5b11';
const ENDED = { status: 'fulfilled', value: undefined };

type Site = {
  readonly root: string;
  readonly fullId: string;
  readonly pullRequest: string;
  readonly run: Start;
};

const createSite = (parent: string, name: string, fullId: string): Site => {
  const root = join(parent, name);
  const path = join(root, 'checkout');
  mkdirSync(root);
  publish(createAuthor(root, 'main'), 'BACKLOG.md', BACKLOG);
  git(root, 'clone', remoteIn(root), path);
  return {
    root,
    fullId,
    pullRequest: `https://example.test/${name}/pull/1`,
    run: {
      ...NO_HOLD,
      claude: stubClaude(root, 'ok', fullId),
      gh: stubGh(root),
      home: join(parent, 'home'),
      project: {
        name,
        path,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: APPROVALS,
        caps: CAPS,
      },
      item: 'T-001',
    },
  };
};

const callsOf = ({ root }: Site, command: string) =>
  calls(root).filter(({ args }) => args[0] === command);
const prompts = (site: Site) =>
  callsOf(site, '--bg').map(({ args }) => args.at(-1));
const stops = (site: Site) =>
  callsOf(site, 'stop').map(({ args, cwd }) => ({ args, cwd }));

const launched = () => vi.advanceTimersByTimeAsync(0);
const decide = ({ root, pullRequest }: Site, state: string): void => {
  stubGh(root, { state, url: pullRequest });
};
const finish = async (site: Site, state: string): Promise<void> => {
  const launch = callsOf(site, '--bg').at(-1)?.args ?? [];
  decide(site, state);
  endTurn(launch, site.fullId);
  writeStatus(launch, `FINISHED ${site.pullRequest}\n`);
  await vi.advanceTimersByTimeAsync(POLL_MS);
};

const replacedOn = (name: string) => ({
  status: 'rejected',
  reason: new Error(`a newer craftory start took over ${name}`),
});

describe('several projects in one home', () => {
  let root: string;
  let journal: string;
  let toy: Site;
  let other: Site;

  const outcomes = () =>
    readJournal(journal).flatMap((event) =>
      event.kind === 'done' ? [{ path: event.path, item: event.item }] : [],
    );
  const takeLastLine = (): string => {
    const lines = readFileSync(journal, 'utf8').trimEnd().split('\n');
    const last = lines.pop() ?? '';
    writeFileSync(journal, lines.map((line) => `${line}\n`).join(''));
    return `${last}\n`;
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    mkdirSync(join(root, 'home'));
    keepCheck(join(root, 'home'));
    journal = join(root, 'home', 'journal');
    toy = createSite(root, 'toy', TOY_ID);
    other = createSite(root, 'other', OTHER_ID);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.spyOn(console, 'log').mockReturnValue();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given two projects whose launch and session lines are interleaved, When each run ends, Then each session is stopped once from its own checkout and each outcome is journaled under its own project', async () => {
    // Arrange
    const sut = start;
    const toyEnd = sut(toy.run);
    await launched();
    const toySession = takeLastLine();
    const ends = Promise.allSettled([toyEnd, sut(other.run)]);
    await launched();
    writeFileSync(journal, toySession, { flag: 'a' });
    const kindsBefore = readJournal(journal).map(({ kind }) => kind);

    // Act
    await finish(other, 'MERGED');
    await finish(toy, 'MERGED');
    const ended = await ends;

    // Assert
    expect(kindsBefore).toEqual([
      'start',
      'backlog',
      'launch',
      'start',
      'backlog',
      'launch',
      'session',
      'session',
    ]);
    expect(stops(other)).toEqual([
      { args: ['stop', '22222222'], cwd: other.run.project.path },
    ]);
    expect(stops(toy)).toEqual([
      { args: ['stop', '11111111'], cwd: toy.run.project.path },
    ]);
    expect(outcomes()).toEqual([
      { path: other.run.project.path, item: 'T-001' },
      { path: toy.run.project.path, item: 'T-001' },
    ]);
    expect(ended).toEqual([ENDED, ENDED]);
  });

  it('Given two projects that build, When a second start is asked on each, Then it takes over the start of its own project and launches nothing', async () => {
    // Arrange
    const sut = start;
    const ends = Promise.allSettled([sut(toy.run), sut(other.run)]);
    await launched();

    // Act
    void sut({ ...toy.run, item: 'T-002' });
    void sut({ ...other.run, item: 'T-002' });
    await vi.advanceTimersByTimeAsync(POLL_MS);

    // Assert
    expect(await ends).toEqual([replacedOn('toy'), replacedOn('other')]);
    expect(prompts(toy)).toEqual([promptOf('T-001')]);
    expect(prompts(other)).toEqual([promptOf('T-001')]);
  });

  it('Given a project that waits for a merge, When another project ends an item and launches its next one, Then the wait goes on until the pull request is merged', async () => {
    // Arrange
    const sut = start;
    appendEvent(journal, {
      kind: 'accept',
      origin: 'cli',
      path: other.run.project.path,
      item: 'T-002',
    });
    const toyEnd = sut(toy.run);
    await launched();
    await finish(toy, 'OPEN');
    const ends = Promise.allSettled([toyEnd, sut(other.run)]);
    await launched();

    // Act
    await finish(other, 'MERGED');
    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
    const promptsBefore = prompts(other);
    const outcomesBefore = outcomes();
    decide(toy, 'MERGED');
    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
    const outcomesAfter = outcomes();
    await finish(other, 'MERGED');
    const ended = await ends;

    // Assert
    expect(ended).toEqual([ENDED, ENDED]);
    expect(promptsBefore).toEqual([promptOf('T-001'), promptOf('T-002')]);
    expect(outcomesBefore).toEqual([
      { path: other.run.project.path, item: 'T-001' },
    ]);
    expect(outcomesAfter).toEqual([
      { path: other.run.project.path, item: 'T-001' },
      { path: toy.run.project.path, item: 'T-001' },
    ]);
    expect(prompts(toy)).toEqual([promptOf('T-001')]);
  });
});
