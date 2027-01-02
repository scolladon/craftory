import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import type { AskKind } from './asks.ts';
import type { AutoAccept } from './auto-accept.ts';
import type { Cap, Caps } from './caps.ts';
import type { CutModes } from './cut-mode.ts';
import type { ItemCuts } from './cuts.ts';
import type { EstimateSettings } from './estimate-settings.ts';
import type { KeepAwake } from './keep-awake.ts';
import type { OnBlocked } from './on-blocked.ts';
import type { ProjectState } from './project-state.ts';
import type { Status } from './status.ts';

export type Origin = 'cli';

export type StopCause =
  'status' | 'pause' | 'cap' | 'copy' | 'retry' | 'discard' | 'halt' | 'stall';

export type ResumeCause = 'crash' | 'retry' | 'stall';

export type Transition =
  | {
      readonly kind: 'launch';
      readonly path: string;
      readonly item: string;
      readonly name: string;
      readonly prompt: string;
      readonly flags: readonly string[];
      readonly approvals: Readonly<Record<string, string>>;
      readonly stateDir: string;
      // The hash of the hook copy of the session. The lines written before there was one have none.
      readonly hooks?: string;
      // The run that this session goes on with. None on the launch that opens a run.
      readonly joins?: string;
    }
  | {
      readonly kind: 'session';
      readonly path: string;
      readonly name: string;
      readonly shortId: string;
      readonly fullId: string;
    }
  | {
      readonly kind: 'stop';
      readonly path: string;
      readonly shortId: string;
      readonly cause: StopCause;
    }
  | {
      readonly kind: 'settled';
      readonly path: string;
      readonly stateDir: string;
    }
  | {
      readonly kind: 'leftover';
      readonly path: string;
      readonly pid: number;
      readonly command: string;
    }
  | {
      readonly kind: 'resume';
      readonly path: string;
      readonly fullId: string;
      // The lines written before a run could be retried have none: they follow a crash.
      readonly cause?: ResumeCause;
      // The phase after the boundary where the session stalled. None with another cause.
      readonly boundary?: string;
    }
  | {
      readonly kind: 'retry';
      readonly path: string;
      readonly stateDir: string;
      readonly origin: Origin;
      readonly message?: string;
      // The cap of the item from this order on.
      readonly cap?: number;
    }
  | {
      // The order to remove what the run in this state directory left, then to build its item again.
      readonly kind: 'discard';
      readonly path: string;
      readonly item: string;
      readonly stateDir: string;
      // None when the session named no run: nothing can be told to remove what it left.
      readonly runId?: string;
      readonly origin: Origin;
      readonly cap?: number;
    }
  | {
      // The launch of a system session. `cleans` is the state directory of the run it cleans.
      readonly kind: 'cleanup';
      readonly path: string;
      readonly item: string;
      readonly name: string;
      readonly prompt: string;
      readonly stateDir: string;
      readonly cleans: string;
      readonly hooks?: string;
    }
  | {
      // What the owner is shown before the first launch of an item. No check of a spend reads it.
      readonly kind: 'estimate';
      readonly path: string;
      readonly item: string;
      // None when there is no estimate: that is not zero.
      readonly tokens?: number;
      readonly cap: Cap;
    }
  | {
      // The session waits for the owner. `since` is when the ask was raised: with the session, it names one ask.
      readonly kind: 'ask';
      readonly path: string;
      readonly fullId: string;
      readonly ask: AskKind;
      readonly since: string;
    }
  | {
      readonly kind: 'ask-ended';
      readonly path: string;
      readonly fullId: string;
      readonly since: string;
    }
  | {
      // A session at work gives no sign. `since` is its last sign: with the session, it names one silence.
      readonly kind: 'silent';
      readonly path: string;
      readonly fullId: string;
      readonly since: string;
    }
  | { readonly kind: 'run'; readonly runId: string }
  | {
      readonly kind: 'status';
      readonly path: string;
      readonly status: Status;
    }
  | {
      readonly kind: 'done';
      readonly path: string;
      readonly item: string;
    }
  | {
      readonly kind: 'accept' | 'park' | 'skip';
      readonly path: string;
      readonly item: string;
      readonly origin: Origin;
    }
  | {
      readonly kind: 'blocked';
      readonly path: string;
      readonly item: string;
      readonly reason: string;
    }
  | {
      readonly kind: 'capped';
      readonly path: string;
      readonly item: string;
      readonly tokens: number;
      readonly reason: string;
    }
  | {
      readonly kind: 'halted';
      readonly path: string;
      readonly item: string;
      readonly reason: string;
    }
  | {
      readonly kind: 'awaiting-merge';
      readonly path: string;
      readonly item: string;
      readonly url: string;
    }
  | {
      readonly kind: 'start';
      readonly path: string;
      // The window of each session that this start launches. Absent when the project has none.
      readonly autoCompactWindow?: number;
      readonly origin: Origin;
    }
  | {
      readonly kind: 'pause';
      readonly path: string;
      readonly origin: Origin;
    }
  | {
      readonly kind: 'policy';
      readonly path: string;
      readonly approvals: Readonly<Record<string, string>>;
      readonly caps: Partial<Caps>;
      readonly estimates: EstimateSettings;
      readonly onBlocked: OnBlocked;
      readonly autoAccept: AutoAccept;
      readonly cutModes: CutModes;
      // In minutes.
      readonly stallDelay: number;
      // In tokens. Absent when the project has none.
      readonly autoCompactWindow?: number;
      readonly keepAwake: KeepAwake;
      readonly origin: Origin;
    }
  | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
  | {
      // The ids of the backlog that no line before held, and the ids ticked since.
      readonly kind: 'backlog';
      readonly path: string;
      readonly appeared: readonly string[];
      readonly ticked: readonly string[];
    }
  // What a finished item took. An item built and done again has a new line: the last one counts.
  | ({ readonly kind: 'cuts'; readonly path: string } & ItemCuts)
  | {
      readonly kind: 'election';
      readonly stateDir: string;
      readonly rationale: string;
      readonly prompt: string;
      readonly item?: string;
      readonly ignored?: string;
    };

export type JournalEvent = Transition & { readonly at: string };

const LINE_END = '\n';

export const appendEvent = (journal: string, transition: Transition): void => {
  const event: JournalEvent = { ...transition, at: new Date().toISOString() };
  appendFileSync(journal, `${JSON.stringify(event)}${LINE_END}`);
};

export const readJournal = (journal: string): readonly JournalEvent[] =>
  readFileSync(journal, 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map((line): JournalEvent => JSON.parse(line));

export const readJournalSoFar = (journal: string): readonly JournalEvent[] => {
  if (lstatSync(journal, { throwIfNoEntry: false }) === undefined) return [];
  return readJournal(journal);
};
