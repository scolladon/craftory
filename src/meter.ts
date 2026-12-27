import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isOpening, linesOf } from './hand-off.ts';
import { parsedLine, transcriptsIn } from './recorder.ts';

const USAGE_FIELDS = [
  'input_tokens',
  'output_tokens',
  'cache_read_input_tokens',
  'cache_creation_input_tokens',
] as const;

// Read from a file that craftory does not write: a count can be missing or be anything.
type Usage = Readonly<
  Partial<Record<(typeof USAGE_FIELDS)[number], unknown>>
> | null;

type Billed = {
  readonly requestId?: string | undefined;
  readonly usage?: Usage | undefined;
};

type Entry = {
  readonly requestId?: string;
  readonly message?: Pick<Billed, 'usage'>;
  // The call that compacts a context has no message.
  readonly attachment?: { readonly came?: Billed };
};

export type SessionSpend = {
  readonly kind: 'launch' | 'cleanup';
  readonly item: string;
  readonly name: string;
  // Undefined when there is no transcript to read: that is not zero.
  readonly tokens: number | undefined;
};

type Session = Pick<SessionSpend, 'kind' | 'item' | 'name'>;
type Recorded = Session & { readonly fullId: string };

const LINE_END = '\n';
const TRANSCRIPT_END = '.jsonl';
const SUB_AGENT_FILES = 'subagents/**/*.jsonl*';

const everySession = (): boolean => true;

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

const sumOf = (counts: readonly number[]): number =>
  counts.reduce((sum, count) => sum + count, 0);

// A sum with a bad count compares with no cap. The error holds no text of the transcript.
const tokensIn = (file: string, usage: Usage): number => {
  const counts = USAGE_FIELDS.map((field) => usage?.[field]);
  if (!counts.every(isCount))
    throw new Error(`a line of ${file} holds a bad count of tokens`);
  return sumOf(counts);
};

// What follows the last line end is a line that the session still writes.
const entriesOf = (file: string): readonly Entry[] =>
  readFileSync(file, 'utf8')
    .split(LINE_END)
    .slice(0, -1)
    .map(parsedLine<Entry>(file));

const callOf = ({ requestId, message, attachment }: Entry): Billed =>
  attachment?.came ?? { requestId, usage: message?.usage };

const filesOf = (transcript: string): readonly string[] => {
  const directory = transcript.slice(0, -TRANSCRIPT_END.length);
  const subAgents = globSync(SUB_AGENT_FILES, { cwd: directory });
  return [transcript, ...subAgents.map((file) => join(directory, file))];
};

const turnsOf = (
  file: string,
): readonly (readonly [string | undefined, number])[] =>
  entriesOf(file)
    .map(callOf)
    .flatMap(({ requestId, usage }) =>
      usage === undefined ? [] : [[requestId, tokensIn(file, usage)] as const],
    );

// One billed turn spans several lines, each with the usage of the whole turn.
const tokensOf = (transcript: string): number => {
  const turns = new Map(filesOf(transcript).flatMap(turnsOf));
  return sumOf([...turns.values()]);
};

// Claude Code writes a transcript after the first event, and removes an old one.
const tokensIfAny = (transcript: string | undefined): number | undefined =>
  transcript === undefined || !existsSync(transcript)
    ? undefined
    : tokensOf(transcript);

const sessionsIn = (home: string, path: string): readonly Recorded[] => {
  const lines = linesOf(home, path);
  const openings = lines.filter(isOpening);
  return lines
    .filter((line) => line.kind === 'session')
    .map(({ name, fullId }) => {
      const opening = openings.find((line) => line.name === name);
      if (opening === undefined) throw new Error(`no launch line for ${name}`);
      return { kind: opening.kind, item: opening.item, name, fullId };
    });
};

// A little under what Claude Code bills: 1.8 % on 21 sessions, 20.8 % on the worst one.
// Some calls are in no file, and the true total is written only when a session stops.
export const spendOf = (
  home: string,
  path: string,
  isWanted: (session: Session) => boolean = everySession,
): readonly SessionSpend[] => {
  const wanted = sessionsIn(home, path).filter(isWanted);
  if (wanted.length === 0) return [];
  const transcripts = transcriptsIn(home);
  return wanted.map(({ fullId, ...session }) => {
    const tokens = tokensIfAny(transcripts.get(fullId));
    return { ...session, tokens };
  });
};
