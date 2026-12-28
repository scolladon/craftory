import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { phaseIn } from '../src/run-record.ts';
import { seeded } from './seeded.ts';

const STEPS = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB12',
  'steps.jsonl',
);
const LEFT_BY_RUN = 10;
// The recorded run record of craft.
const RECORD: string = JSON.parse(
  readFileSync(STEPS, 'utf8').split('\n')[LEFT_BY_RUN - 1] ?? '',
).ledgers['capitalize-text.md'];
const cutBefore = (text: string): string => {
  const index = RECORD.indexOf(text);
  if (index === -1) throw new Error(`no recorded line holds ${text}`);
  return RECORD.slice(0, RECORD.lastIndexOf('\n', index) + 1);
};
const START = 'toy-1 design PHASE-START(design): 2026-12-22T21:43:39Z\n';

describe('phaseIn', () => {
  it.each([
    { given: 'whole', record: RECORD, expected: 'propose' },
    {
      given: 'cut before the implementation ends',
      record: cutBefore(' PHASE-DONE(implementation)'),
      expected: 'implementation',
    },
    {
      given: 'cut before the implementation starts',
      record: cutBefore(' PHASE-START(implementation)'),
      expected: 'planning',
    },
  ])(
    'Given the recorded run record $given, When its phase is read, Then it is $expected',
    ({ record, expected }) => {
      // Arrange
      const sut = phaseIn;

      // Act
      const result = sut(record);

      // Assert
      expect(result).toBe(expected);
    },
  );

  it.each([
    {
      given: 'the start of a phase told in a note',
      line: 'toy-1 build NOTE: then PHASE-START(build): 2026-12-22T21:44:47Z',
    },
    {
      given: 'a start whose two names differ',
      line: 'toy-1 build PHASE-START(verify): 2026-12-22T21:44:47Z',
    },
    {
      given: 'a start with more words after its time',
      line: 'toy-1 build PHASE-START(build): 2026-12-22T21:44:47Z again',
    },
    {
      given: 'a phase that ended',
      line: 'toy-1 build PHASE-DONE(build): all green',
    },
  ])(
    'Given $given as the last line, When the phase is read, Then it is the one that started before',
    ({ line }) => {
      // Arrange
      const sut = phaseIn;

      // Act
      const result = sut(`${START}${line}\n`);

      // Assert
      expect(result).toBe('design');
    },
  );

  // A regex takes each of these for the end of a line. The record ends its lines with \n alone.
  const SEPARATORS = ['\r', '\u2028', '\u2029'];

  it.each(
    SEPARATORS.flatMap((separator) => [
      {
        code: separator.charCodeAt(0),
        place: 'before',
        line: `toy-1 build NOTE: x${separator}toy-1 build PHASE-START(build): Z`,
      },
      {
        code: separator.charCodeAt(0),
        place: 'after',
        line: `toy-1 build PHASE-START(build): Z${separator}x`,
      },
    ]),
  )(
    'Given the start of a phase with the character $code $place it in its line, When the phase is read, Then it is the one that started before',
    ({ line }) => {
      // Arrange
      const sut = phaseIn;

      // Act
      const result = sut(`${START}${line}\n`);

      // Assert
      expect(result).toBe('design');
    },
  );

  it('Given 2000 records that hold starts inside other lines, When their phases are read, Then each one is that of the last line that is wholly a start', () => {
    // Arrange
    const sut = phaseIn;
    const SEED = 20_261_228;
    const RECORDS = 2000;
    const PHASES = ['design', 'planning', 'build', 'verify'];
    const below = seeded(SEED);
    const pick = (values: readonly string[]): string =>
      values[below(values.length)] ?? '';
    const startOf = (phase: string): string =>
      `toy-1 ${phase} PHASE-START(${phase}): 2026-12-22T21:43:39Z`;
    const lineOf = (): { text: string; phase?: string } => {
      const phase = pick(PHASES);
      const start = startOf(phase);
      const separator = pick([...SEPARATORS, ' ']);
      const texts = [
        `toy-1 build NOTE: x${separator}${start}`,
        `${start}${separator}x`,
        `${start}${separator}${startOf(pick(PHASES))}`,
      ];
      return below(3) === 0 ? { text: start, phase } : { text: pick(texts) };
    };
    const records = Array.from({ length: RECORDS }, () =>
      Array.from({ length: 1 + below(5) }, lineOf),
    );
    const expected = records.map(
      (lines) => lines.findLast(({ phase }) => phase !== undefined)?.phase,
    );

    // Act
    const result = records.map((lines) =>
      sut(lines.map(({ text }) => `${text}\n`).join('')),
    );

    // Assert
    expect(result).toEqual(expected);
  });

  it('Given a record where no phase started, When the phase is read, Then there is none', () => {
    // Arrange
    const sut = phaseIn;

    // Act
    const result = sut('toy-1 workspace NOTE: opened\n');

    // Assert
    expect(result).toBeUndefined();
  });
});
