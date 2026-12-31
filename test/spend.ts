import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Transition } from '../src/journal.ts';
import { recordEvent } from '../src/recorder.ts';

// What the hook of a session leaves. No content: the transcript is not there.
export const recordTranscript = (
  home: string,
  fullId: string,
  content: string | undefined,
): string => {
  const transcript = join(home, `${fullId}.jsonl`);
  if (content !== undefined) writeFileSync(transcript, content);
  recordEvent(
    home,
    JSON.stringify({ session_id: fullId, transcript_path: transcript }),
  );
  return transcript;
};

const billedTurn = (requestId: string, tokens: number): string => {
  const usage = {
    input_tokens: tokens,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  };
  return `${JSON.stringify({ requestId, message: { usage } })}\n`;
};

// The transcript of a session that made one billed turn.
export const recordSpend = (
  home: string,
  fullId: string,
  tokens: number,
): string => recordTranscript(home, fullId, billedTurn('request-1', tokens));

// One billed turn of a sub-agent of that session.
export const recordSubAgentSpend = (
  home: string,
  fullId: string,
  tokens: number,
): void => {
  const directory = join(home, fullId, 'subagents');
  mkdirSync(directory, { recursive: true });
  const turn = billedTurn('request-2', tokens);
  writeFileSync(join(directory, 'agent-1.jsonl'), turn);
};

type Place = {
  readonly home: string;
  readonly path: string;
  readonly append: (event: Transition) => void;
};

// An item that is done, with one launch for each spend. No tokens: that launch has no transcript.
export const recordFinished = (
  { home, path, append }: Place,
  item: string,
  ...spends: readonly (number | undefined)[]
): void => {
  const names = spends.map(
    (_, index) => `${basename(path)}-${item}-${index + 1}`,
  );
  for (const [index, name] of names.entries()) {
    const opening = { path, item, name, prompt: item, stateDir: name };
    append({ kind: 'launch', ...opening, flags: [], approvals: {} });
    append({ kind: 'session', path, name, shortId: name, fullId: name });
    const tokens = spends[index];
    if (tokens !== undefined) recordSpend(home, name, tokens);
  }
  const status = { kind: 'finished', url: 'https://example.test/1' } as const;
  append({ kind: 'status', path, status });
  append({ kind: 'done', path, item });
  append({ kind: 'settled', path, stateDir: names.at(-1) ?? '' });
};
