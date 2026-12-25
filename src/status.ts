export type Status =
  | { readonly kind: 'finished'; readonly url: string }
  | { readonly kind: 'cleaned' }
  | {
      readonly kind: 'blocked';
      readonly phase: string;
      readonly reason: string;
    }
  | { readonly kind: 'yielded'; readonly runId: string; readonly phase: string }
  | { readonly kind: 'unknown'; readonly line: string }
  | { readonly kind: 'malformed'; readonly content: string };

const FINISHED = 'FINISHED';
const LINE_END = '\n';
const SPACE = ' ';
const REASON_SEPARATOR = ': ';
const MERGE_PHASE = 'integrate';
const NOT_MERGED = 'not merged ';

const URL_PATTERN = /^https?:\/\/[\x21-\x7e]+$/;
const RUN_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const PHASE_PATTERN = /^[a-z][a-z0-9-]*$/;

const isOneLine = (content: string): boolean =>
  content.endsWith(LINE_END) &&
  content.indexOf(LINE_END) === content.length - LINE_END.length;

const splitOnce = (
  text: string,
  separator: string,
): readonly [string, string] => {
  const index = text.indexOf(separator);
  if (index === -1) return [text, ''];
  return [text.slice(0, index), text.slice(index + separator.length)];
};

const parseFinished = (rest: string): Status | undefined => {
  if (!URL_PATTERN.test(rest)) return undefined;
  return { kind: 'finished', url: rest };
};

const parseBlocked = (rest: string): Status | undefined => {
  const [phase, reason] = splitOnce(rest, REASON_SEPARATOR);
  if (!PHASE_PATTERN.test(phase) || reason === '') return undefined;
  return { kind: 'blocked', phase, reason };
};

const parseYielded = (rest: string): Status | undefined => {
  const [runId, phase] = splitOnce(rest, SPACE);
  if (!RUN_ID_PATTERN.test(runId) || !PHASE_PATTERN.test(phase))
    return undefined;
  return { kind: 'yielded', runId, phase };
};

const parseVerb = (
  verb: string,
  rest: string,
  line: string,
): Status | undefined => {
  switch (verb) {
    case FINISHED:
      return parseFinished(rest);
    case 'BLOCKED':
      return parseBlocked(rest);
    case 'YIELDED':
      return parseYielded(rest);
    default:
      return { kind: 'unknown', line };
  }
};

export const parseStatus = (content: string): Status => {
  if (!isOneLine(content)) return { kind: 'malformed', content };
  const line = content.slice(0, -LINE_END.length);
  // A session that delivers nothing ends with the verb alone.
  if (line === FINISHED) return { kind: 'cleaned' };
  const [verb, rest] = splitOnce(line, SPACE);
  return parseVerb(verb, rest, line) ?? { kind: 'malformed', content };
};

export const deliveryOf = (status: Status): string | undefined => {
  if (status.kind === 'finished') return status.url;
  if (status.kind !== 'blocked' || status.phase !== MERGE_PHASE)
    return undefined;
  const [before, delivery] = splitOnce(status.reason, NOT_MERGED);
  return before === '' ? delivery : undefined;
};
