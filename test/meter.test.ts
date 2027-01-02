import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendEvent } from '../src/journal.ts';
import { spendOf } from '../src/meter.ts';
import { recordEvent } from '../src/recorder.ts';
import { seeded } from './seeded.ts';

const RECORD = join(import.meta.dirname, '..', 'docs', 'probes', 'F-021');
const TOY = '~/workspace/perso/craftory-toy';
const OTHER = '/work/other';
const BUILD_ID = 'f030e2dc-c80a-4272-ba69-f551b3bfc706';
const CLEANUP_ID = 'abf6f358-ed4a-40f5-834b-338d0704414b';
const FIRST_LAUNCH = {
  kind: 'launch',
  path: OTHER,
  item: 'T-001',
  name: 'other-T-001-1',
  prompt: '/craft:run T-001',
  flags: [],
  approvals: {},
  stateDir: '/runs/run-1',
} as const;
const FIRST_SESSION = {
  kind: 'session',
  path: OTHER,
  name: 'other-T-001-1',
  shortId: 'abf6f358',
  fullId: CLEANUP_ID,
} as const;

// Added by hand, one number for each billed turn: input, output, cache read and cache creation.
//   cleanup      46,346 + 56,509 + 56,987, written on 1, 2 and 3 lines
//   main thread  74,492 + 85,880 + 91,060, written on 1, 2 and 4 lines
//   sub-agent    8,609 + 14,225 + 14,740 + 15,512 + 16,106, each written on 2 lines
//   compaction   129,421
const CLEANUP_TOKENS = 159_842;
const CLEANUP_FIRST_TURN = 46_346;
const MAIN_THREAD_TOKENS = 251_432;
const BUILD_TOKENS = 450_045;
const SUB_AGENT_TOKENS = 69_192;
const UNKNOWN = { tokens: undefined, subAgents: undefined };
const CLEANUP_ROW = {
  kind: 'cleanup',
  item: 'T-004',
  name: 'craftory-toy-cleanup-T-004-3',
  tokens: CLEANUP_TOKENS,
  subAgents: 0,
};
const BUILD_ROW = {
  kind: 'launch',
  item: 'T-004',
  name: 'craftory-toy-T-004-2',
  tokens: BUILD_TOKENS,
  subAgents: SUB_AGENT_TOKENS,
};
const UNREAD_ROWS = [
  { kind: 'launch', item: 'T-005', name: 'craftory-toy-T-005-4' },
  { kind: 'launch', item: 'T-006', name: 'craftory-toy-T-006-5' },
].map((row) => ({ ...row, ...UNKNOWN }));

const recorded = (fullId: string): string =>
  join(RECORD, 'transcripts', `${fullId}.jsonl`);
const CLEANUP_LINES = readFileSync(recorded(CLEANUP_ID), 'utf8').split('\n');
const HALF_LINE = CLEANUP_LINES[1]?.slice(0, 100);
const TORN_TRANSCRIPT = `${CLEANUP_LINES[0]}\n${HALF_LINE}`;
// As Claude Code left one on 2027-01-01: every line ended, then one more line end.
const TRANSCRIPT_WITH_EMPTY_LINE = `${CLEANUP_LINES.join('\n')}\n`;

const USAGE_FIELDS = [
  'input_tokens',
  'output_tokens',
  'cache_read_input_tokens',
  'cache_creation_input_tokens',
];
const SOUND_VALUES = ['0', '7', '500'];
// Undefined leaves the field out.
const BAD_VALUES = [
  undefined,
  'null',
  '"SECRET"',
  '"7"',
  '-7',
  '1.5',
  '1e999',
  'true',
  '{}',
  '[7]',
];
const SEED = 20_261_226;
const RUNS = 300;

const usageText = (values: readonly (string | undefined)[]): string =>
  `{${values
    .flatMap((value, index) =>
      value === undefined ? [] : [`"${USAGE_FIELDS[index]}":${value}`],
    )
    .join(',')}}`;
const unsoundIn = (home: string): string =>
  `a line of ${join(home, 'transcript.jsonl')} holds a bad count of tokens`;
const turnText = (requestId: number, usage: string): string =>
  `{"requestId":"${requestId}","message":{"usage":${usage}}}\n`;

describe('meter', () => {
  let home: string;
  let journal: string;

  const recordTranscript = (fullId: string, path: string): void =>
    recordEvent(
      home,
      JSON.stringify({ session_id: fullId, transcript_path: path }),
    );

  const writeTranscript = (content: string): void => {
    const path = join(home, 'transcript.jsonl');
    writeFileSync(path, content);
    recordTranscript(CLEANUP_ID, path);
  };

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
    journal = join(home, 'journal');
    copyFileSync(join(RECORD, 'journal.jsonl'), journal);
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('Given a cleanup whose turns span several lines, When the spend is read, Then its row counts each turn once', () => {
    // Arrange
    const sut = spendOf;
    recordTranscript(CLEANUP_ID, recorded(CLEANUP_ID));

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual(CLEANUP_ROW);
  });

  it('Given a session that ended, When the spend is read, Then its tokens are the total Claude Code wrote at its end', () => {
    // Arrange
    const sut = spendOf;
    recordTranscript(CLEANUP_ID, recorded(CLEANUP_ID));
    const { modelUsage } = JSON.parse(CLEANUP_LINES.at(-2) ?? '');
    const counts: readonly number[] = Object.values(modelUsage).flatMap(
      (usage) => Object.values(usage as Record<string, number>),
    );

    // Act
    const result = sut(home, TOY);

    // Assert
    const row = result.find(({ kind }) => kind === 'cleanup');
    expect(row?.tokens).toBe(counts.reduce((sum, count) => sum + count, 0));
  });

  it('Given a session with no sub-agent, When the spend is read, Then its row counts its main thread', () => {
    // Arrange
    const sut = spendOf;
    const path = join(home, 'transcript.jsonl');
    copyFileSync(recorded(BUILD_ID), path);
    recordTranscript(BUILD_ID, path);

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual({
      ...BUILD_ROW,
      tokens: MAIN_THREAD_TOKENS,
      subAgents: 0,
    });
  });

  it('Given a transcript with no billed turn yet, When the spend is read, Then its tokens are zero', () => {
    // Arrange
    const sut = spendOf;
    writeTranscript('{"type":"user","message":{}}\n');

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual({ ...CLEANUP_ROW, tokens: 0 });
  });

  it('Given no recorded event, When the spend is read, Then the tokens of each session are undefined, not zero', () => {
    // Arrange
    const sut = spendOf;

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toStrictEqual([
      { ...BUILD_ROW, ...UNKNOWN },
      { ...CLEANUP_ROW, ...UNKNOWN },
      ...UNREAD_ROWS,
    ]);
  });

  it('Given two launches of one name and one session in another project, When the spend of that project is read, Then there is one row, of that project', () => {
    // Arrange
    const sut = spendOf;
    for (const line of [FIRST_LAUNCH, FIRST_LAUNCH, FIRST_SESSION])
      appendEvent(journal, line);
    recordTranscript(CLEANUP_ID, recorded(CLEANUP_ID));

    // Act
    const result = sut(home, OTHER);

    // Assert
    expect(result).toEqual([
      {
        kind: 'launch',
        item: 'T-001',
        name: 'other-T-001-1',
        tokens: CLEANUP_TOKENS,
        subAgents: 0,
      },
    ]);
  });

  it('Given a session with no launch, When the spend is read, Then it throws and names the session', () => {
    // Arrange
    const sut = spendOf;
    appendEvent(journal, FIRST_SESSION);

    // Act / Assert
    expect(() => sut(home, OTHER)).toThrow(
      new Error('no launch line for other-T-001-1'),
    );
  });

  it('Given a build resumed twice, with a sub-agent and a compaction, When the spend is read, Then each session has one row, in order, and the build counts them all', () => {
    // Arrange
    const sut = spendOf;
    recordTranscript(BUILD_ID, recorded(BUILD_ID));
    recordTranscript(CLEANUP_ID, recorded(CLEANUP_ID));

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toEqual([BUILD_ROW, CLEANUP_ROW, ...UNREAD_ROWS]);
  });

  it('Given a transcript that is gone, When the spend is read, Then its tokens are undefined, not zero', () => {
    // Arrange
    const sut = spendOf;
    recordTranscript(CLEANUP_ID, join(home, 'gone.jsonl'));

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual({ ...CLEANUP_ROW, ...UNKNOWN });
  });

  it('Given a transcript whose last line is half written, When the spend is read, Then the lines before it are counted', () => {
    // Arrange
    const sut = spendOf;
    writeTranscript(TORN_TRANSCRIPT);

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual({
      ...CLEANUP_ROW,
      tokens: CLEANUP_FIRST_TURN,
    });
  });

  it('Given a transcript with a broken line that is ended, When the spend is read, Then it throws and names the file, not the line', () => {
    // Arrange
    const sut = spendOf;
    writeTranscript(`${TORN_TRANSCRIPT}\n`);

    // Act / Assert
    expect(() => sut(home, TOY)).toThrow(
      new Error(`a line of ${join(home, 'transcript.jsonl')} is not JSON`),
    );
  });

  it('Given a transcript that ends with an empty line, When the spend is read, Then its other lines are counted', () => {
    // Arrange
    const sut = spendOf;
    writeTranscript(TRANSCRIPT_WITH_EMPTY_LINE);

    // Act
    const result = sut(home, TOY);

    // Assert
    expect(result).toContainEqual(CLEANUP_ROW);
  });

  it.each([
    { given: 'an empty usage', usage: '{}' },
    { given: 'a null usage', usage: 'null' },
    { given: 'a null field', usage: usageText(['7', 'null', '0', '0']) },
    { given: 'a text field', usage: usageText(['7', '"SECRET"', '0', '0']) },
    { given: 'a field under zero', usage: usageText(['7', '-7', '0', '0']) },
    { given: 'an endless field', usage: usageText(['7', '1e999', '0', '0']) },
  ])(
    'Given a transcript with $given after a sound turn, When the spend is read, Then it throws and names the file alone',
    ({ usage }) => {
      // Arrange
      const sut = spendOf;
      const sound = turnText(1, usageText(['500', '0', '0', '0']));
      writeTranscript(`${sound}${turnText(2, usage)}`);

      // Act / Assert
      expect(() => sut(home, TOY)).toThrow(new Error(unsoundIn(home)));
    },
  );

  it('Given any mix of sound and bad token counts, When the spend is read, Then it is the sum of sound counts, or it throws and names the file alone', () => {
    // Arrange
    const sut = spendOf;
    const below = seeded(SEED);
    const pick = <Value>(values: readonly Value[]): Value =>
      values[below(values.length)] as Value;
    const transcripts = Array.from({ length: RUNS }, () =>
      Array.from({ length: 1 + below(3) }, () =>
        USAGE_FIELDS.map(() =>
          pick(below(8) === 0 ? BAD_VALUES : SOUND_VALUES),
        ),
      ),
    );
    const isSound = (value: string | undefined): boolean =>
      value !== undefined && SOUND_VALUES.includes(value);
    const expected = transcripts.map((turns) =>
      turns.flat().every(isSound)
        ? turns.flat().reduce((sum, value) => sum + Number(value), 0)
        : unsoundIn(home),
    );
    const readSpend = (
      turns: readonly (readonly (string | undefined)[])[],
    ): number | string | undefined => {
      writeTranscript(
        turns.map((turn, id) => turnText(id, usageText(turn))).join(''),
      );
      try {
        return sut(home, TOY, ({ kind }) => kind === 'cleanup')[0]?.tokens;
      } catch (error) {
        return (error as Error).message;
      }
    };

    // Act
    const result = transcripts.map(readSpend);

    // Assert
    expect(result).toEqual(expected);
  });

  it('Given any mix of turns of the main thread, of sub-agents and of compactions, When the spend is read, Then the sub-agents have their own turns alone, never more than the tokens', () => {
    // Arrange
    const sut = spendOf;
    const below = seeded(SEED);
    const subAgents = join(home, 'transcript', 'subagents');
    mkdirSync(join(subAgents, 'model-calls'), { recursive: true });
    const someTokens = (): readonly number[] =>
      Array.from({ length: below(4) }, () => below(1000));
    const sessions = Array.from({ length: RUNS }, () => ({
      main: someTokens(),
      agent: someTokens(),
      compaction: someTokens(),
    }));
    const sumOf = (counts: readonly number[]): number =>
      counts.reduce((sum, count) => sum + count, 0);
    const expected = sessions.map(({ main, agent, compaction }) => ({
      tokens: sumOf([...main, ...agent, ...compaction]),
      subAgents: sumOf(agent),
    }));
    const usageOf = (tokens: number): string =>
      usageText([`${tokens}`, '0', '0', '0']);
    const turns = (counts: readonly number[], firstId: number): string =>
      counts
        .map((tokens, id) => turnText(firstId + id, usageOf(tokens)))
        .join('');
    const compactions = (counts: readonly number[]): string =>
      counts
        .map(
          (tokens, id) =>
            `{"attachment":{"came":{"requestId":"${200 + id}","usage":${usageOf(tokens)}}}}\n`,
        )
        .join('');

    // Act
    const result = sessions.map(({ main, agent, compaction }) => {
      writeTranscript(turns(main, 0));
      writeFileSync(join(subAgents, 'agent-1.jsonl'), turns(agent, 100));
      writeFileSync(
        join(subAgents, 'model-calls', 'calls.jsonl.record'),
        compactions(compaction),
      );
      const [row] = sut(home, TOY, ({ kind }) => kind === 'cleanup');
      return { tokens: row?.tokens, subAgents: row?.subAgents };
    });

    // Assert
    expect(result).toEqual(expected);
    expect(
      result.every(({ tokens = 0, subAgents = 0 }) => subAgents <= tokens),
    ).toBe(true);
  });

  it('Given a broken transcript of another session, When the spend of one session is asked, Then its row alone is given', () => {
    // Arrange
    const sut = spendOf;
    writeTranscript(`${TORN_TRANSCRIPT}\n`);
    recordTranscript(BUILD_ID, recorded(BUILD_ID));

    // Act
    const result = sut(
      home,
      TOY,
      ({ kind, item, name }) =>
        kind === BUILD_ROW.kind &&
        item === BUILD_ROW.item &&
        name === BUILD_ROW.name,
    );

    // Assert
    expect(result).toEqual([BUILD_ROW]);
  });
});
