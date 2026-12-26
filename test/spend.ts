import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

// The transcript of a session that made one billed turn.
export const recordSpend = (
  home: string,
  fullId: string,
  tokens: number,
): string => {
  const usage = {
    input_tokens: tokens,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  };
  const turn = { requestId: 'request-1', message: { usage } };
  return recordTranscript(home, fullId, `${JSON.stringify(turn)}\n`);
};
