import { describe, expect, it } from 'vitest';
import { deliveryOf, parseStatus } from '../src/status.ts';

const LONG_REASON = '😀'.repeat(241);
const malformed = (input: string) => ({ kind: 'malformed', content: input });
const unknown = (input: string) => ({
  kind: 'unknown',
  line: input.slice(0, -1),
});

describe('parseStatus', () => {
  it.each([
    {
      input: 'FINISHED https://example.test/org/repo/pull/70\n',
      expected: {
        kind: 'finished',
        url: 'https://example.test/org/repo/pull/70',
      },
    },
    {
      input: 'FINISHED http://x.test/a\n',
      expected: { kind: 'finished', url: 'http://x.test/a' },
    },
    {
      input: 'FINISHED https://x.test/~!\n',
      expected: { kind: 'finished', url: 'https://x.test/~!' },
    },
  ])(
    'Given status content $input, When parsed, Then it reads as finished',
    ({ input, expected }) => {
      const sut = parseStatus;

      const result = sut(input);

      expect(result).toEqual(expected);
    },
  );

  it('Given the verb FINISHED alone, When parsed, Then it reads as cleaned', () => {
    // Arrange
    const sut = parseStatus;

    // Act
    const result = sut('FINISHED\n');

    // Assert
    expect(result).toEqual({ kind: 'cleaned' });
  });

  it.each([
    {
      input: 'BLOCKED integrate: not merged feat/x\n',
      expected: {
        kind: 'blocked',
        phase: 'integrate',
        reason: 'not merged feat/x',
      },
    },
    {
      input: 'BLOCKED build-2: a: b\n',
      expected: { kind: 'blocked', phase: 'build-2', reason: 'a: b' },
    },
    {
      input: `BLOCKED build: ${LONG_REASON}\n`,
      expected: { kind: 'blocked', phase: 'build', reason: LONG_REASON },
    },
    {
      input: 'BLOCKED build:  \n',
      expected: { kind: 'blocked', phase: 'build', reason: ' ' },
    },
  ])(
    'Given status content $input, When parsed, Then it reads as blocked',
    ({ input, expected }) => {
      const sut = parseStatus;

      const result = sut(input);

      expect(result).toEqual(expected);
    },
  );

  it.each([
    {
      input: 'YIELDED r-1 build\n',
      expected: { kind: 'yielded', runId: 'r-1', phase: 'build' },
    },
    {
      input: 'YIELDED 0abc ship\n',
      expected: { kind: 'yielded', runId: '0abc', phase: 'ship' },
    },
  ])(
    'Given status content $input, When parsed, Then it reads as yielded',
    ({ input, expected }) => {
      const sut = parseStatus;

      const result = sut(input);

      expect(result).toEqual(expected);
    },
  );

  it.each([
    'DONE https://x.test/a\n',
    'finished https://x.test/a\n',
    'DONE\n',
    '\n',
  ])(
    'Given status content %j, When parsed, Then it reads as unknown',
    (input) => {
      const sut = parseStatus;

      const result = sut(input);

      expect(result).toEqual(unknown(input));
    },
  );

  it.each([
    '',
    'FINISHED https://x.test/a',
    'FINISHED https://x.test/a\nBLOCKED build: x\n',
    'FINISHED https://x.test/a\n\n',
    'DONE\nDONE\n',
    'BLOCKED build: a\nb\n',
    'FINISHED',
    'FINISHED \n',
    'FINISHED https://\n',
    'FINISHED ftp://x.test/a\n',
    'FINISHED xhttps://x.test/a\n',
    'FINISHED https://x.test/a b\n',
    'FINISHED https://x.test/é\n',
    'FINISHED https://x.test/a\r\n',
    'BLOCKED\n',
    'BLOCKED build\n',
    'BLOCKED build:x\n',
    'BLOCKED build: \n',
    'BLOCKED Build: x\n',
    'BLOCKED 1build: x\n',
    'BLOCKED bu_ild: x\n',
    'BLOCKED xbuild_: x\n',
    'BLOCKED : x\n',
    'YIELDED\n',
    'YIELDED r-1\n',
    'YIELDED r-1 \n',
    'YIELDED r-1  build\n',
    'YIELDED r-1 build x\n',
    'YIELDED -r1 build\n',
    'YIELDED R1 build\n',
    'YIELDED r_1 build\n',
    'YIELDED r1_ build\n',
    'YIELDED r-1 1build\n',
    'YIELDED r-1 build_\n',
  ])(
    'Given status content %j, When parsed, Then it reads as malformed',
    (input) => {
      const sut = parseStatus;

      const result = sut(input);

      expect(result).toEqual(malformed(input));
    },
  );
});

describe('deliveryOf', () => {
  it.each([
    { content: 'FINISHED https://x.test/a\n', delivery: 'https://x.test/a' },
    {
      content: 'BLOCKED integrate: not merged https://x.test/a\n',
      delivery: 'https://x.test/a',
    },
    { content: 'BLOCKED integrate: not merged feat/x\n', delivery: 'feat/x' },
    { content: 'BLOCKED build: not merged feat/x\n', delivery: undefined },
    { content: 'BLOCKED integrate: tests are red\n', delivery: undefined },
    {
      content: 'BLOCKED integrate: still not merged feat/x\n',
      delivery: undefined,
    },
    { content: 'YIELDED r-1 integrate\n', delivery: undefined },
  ])(
    'Given a status read from $content, When its delivery is asked, Then it is $delivery',
    ({ content, delivery }) => {
      // Arrange
      const sut = deliveryOf;

      // Act
      const result = sut(parseStatus(content));

      // Assert
      expect(result).toBe(delivery);
    },
  );
});
