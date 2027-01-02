import { statSync } from 'node:fs';
import { RESUME_LIMIT, resumesOf } from './crash.ts';
import { journalPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import { printable } from './printable.ts';
import { type BackgroundTask, eventsOf, lastOfMainThread } from './recorder.ts';
import type { Project } from './registry.ts';
import { type ListedSession, livenessOf } from './session-host.ts';
import { stallDelayMsOf } from './stall-delay.ts';

type Session = {
  readonly name: string;
  readonly path: string;
  readonly shortId: string;
  readonly fullId: string;
};

const WORKING = 'busy';

const deadLine = (home: string, session: Session): string => {
  const line = `${session.name} is dead, with no status`;
  if (resumesOf(home, session) < RESUME_LIMIT) return line;
  return `${line}, after ${RESUME_LIMIT} resumes: claude attach ${session.shortId} opens it, craftory pause --now cuts it`;
};

const unknownLine = (
  { name }: Session,
  listed: ListedSession | undefined,
): string => {
  const shown =
    listed === undefined ? 'does not show it' : 'shows it with no process';
  return `${name} may be alive or dead: the session listing ${shown}`;
};

const taskInFlight = (
  home: string,
  fullId: string,
): BackgroundTask | undefined =>
  lastOfMainThread(eventsOf(home, fullId))?.payload.background_tasks?.[0];

// Undefined when Claude Code has not written the file yet.
const grownAt = (transcript: string | undefined): string | undefined =>
  transcript === undefined
    ? undefined
    : statSync(transcript, { throwIfNoEntry: false })?.mtime.toISOString();

// The two times have one form: the later one sorts last.
const lastSign = (home: string, fullId: string): string | undefined => {
  const last = eventsOf(home, fullId).at(-1);
  return [last?.at, grownAt(last?.payload.transcript_path)]
    .filter((at) => at !== undefined)
    .toSorted()
    .at(-1);
};

const isFlagged = (
  home: string,
  fullId: string,
  since: string | undefined,
): boolean =>
  readJournalSoFar(journalPath(home)).some(
    (line) =>
      line.kind === 'silent' && line.fullId === fullId && line.since === since,
  );

export const recordSilence = (
  home: string,
  project: Project,
  { path, fullId }: Pick<Session, 'path' | 'fullId'>,
  { status }: ListedSession,
): void => {
  const since = lastSign(home, fullId);
  if (status !== WORKING || since === undefined) return;
  if (Date.now() - Date.parse(since) < stallDelayMsOf(project)) return;
  if (isFlagged(home, fullId, since)) return;
  appendEvent(journalPath(home), { kind: 'silent', path, fullId, since });
};

// Undefined when no sign says more: the absence of a status alone decides nothing.
export const silenceOf = (
  listed: ListedSession | undefined,
  home: string,
  session: Session,
): string | undefined => {
  const { name, shortId, fullId } = session;
  const liveness = livenessOf(listed);
  if (liveness === 'dead') return deadLine(home, session);
  if (liveness === 'unknown') return unknownLine(session, listed);
  if (isFlagged(home, fullId, lastSign(home, fullId)))
    return `${name} gives no sign of work: it is stuck or in a long call, claude attach ${shortId} opens it`;
  const task = taskInFlight(home, fullId);
  if (task === undefined) return undefined;
  return `${name} waits on a background task: ${printable(task.description)}`;
};
