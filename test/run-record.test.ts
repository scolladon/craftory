import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { phaseIn } from '../src/run-record.ts';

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

  it('Given a record where no phase started, When the phase is read, Then there is none', () => {
    // Arrange
    const sut = phaseIn;

    // Act
    const result = sut('toy-1 workspace NOTE: opened\n');

    // Assert
    expect(result).toBeUndefined();
  });
});
