import type { Run } from './hand-off.ts';
import { resumeSession } from './session-host.ts';

const RETRY_MESSAGE =
  'The owner has removed what blocked this run. Continue the same run to its end.';
const PARAGRAPH = '\n\n';

export const isRetryPending = ({ retry, since }: Run): boolean =>
  retry !== undefined && !since.some(({ kind }) => kind === 'resume');

export const resumeRetried = (claude: string, home: string, run: Run): void => {
  console.log(`${run.name} is resumed by a retry`);
  const words = run.retry?.message;
  const message =
    words === undefined
      ? RETRY_MESSAGE
      : [RETRY_MESSAGE, words].join(PARAGRAPH);
  resumeSession(claude, home, run, { cause: 'retry', message });
};
