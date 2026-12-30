export type Item = {
  readonly id: string;
  readonly done: boolean;
  readonly title: string;
  readonly deps: readonly string[];
  readonly size?: string | undefined;
  readonly engine?: string | undefined;
  readonly doneCheck?: string | undefined;
};

export const SIZES = ['S', 'M', 'L'] as const;
export type Size = (typeof SIZES)[number];

export type Fault = { readonly line: number; readonly reason: string };

const LINE_END = '\n';
const TICKED = '- [x]';
const CHECKBOX = /^\s*- \[.?\]/;
// A dot stands inside an id, never at its end: there it ends a sentence.
export const ITEM_ID = /\w[\w-]*(?:\.[\w-]+)*/;
const ITEM = new RegExp(`^- \\[[ x]\\] \\*\\*(${ITEM_ID.source})\\*\\* .+$`);

const fieldNamed = (name: string): RegExp =>
  new RegExp(`^\\s+- ${name}:\\s*(.*)`);

const SIZE = fieldNamed('size');
const DEPS = fieldNamed('deps');
const ENGINE = fieldNamed('engine');
const DONE_CHECK = fieldNamed('Evidence');
const NO_DEPENDENCY = 'none';
const DEPENDENCY_SEPARATOR = ',';
const ENGINES = ['craft', 'plain'];

export const isSize = (text: string | undefined): text is Size =>
  SIZES.some((size) => size === text);

const idOf = (line: string): string | undefined => ITEM.exec(line)?.[1];

const valuesOf = (field: RegExp, lines: readonly string[]): readonly string[] =>
  lines
    .map((line) => field.exec(line)?.[1])
    .filter((value) => value !== undefined);

const dependenciesIn = (value: string): readonly string[] =>
  value === NO_DEPENDENCY
    ? []
    : value.split(DEPENDENCY_SEPARATOR).map((id) => id.trim());

const itemFrom = (
  id: string,
  line: string,
  fields: readonly string[],
): Item => ({
  id,
  done: line.startsWith(TICKED),
  title: line.slice(`${TICKED} **${id}** `.length),
  deps: valuesOf(DEPS, fields).slice(-1).flatMap(dependenciesIn),
  size: valuesOf(SIZE, fields).at(-1),
  engine: valuesOf(ENGINE, fields).at(-1),
  doneCheck: valuesOf(DONE_CHECK, fields).at(-1),
});

const fieldsUnder = (
  lines: readonly string[],
  index: number,
): readonly string[] => {
  const below = lines.slice(index + 1);
  const next = below.findIndex((line) => CHECKBOX.test(line));
  return next === -1 ? below : below.slice(0, next);
};

export const readItems = (text: string): readonly Item[] => {
  const lines = text.split(LINE_END);
  return lines.flatMap((line, index) => {
    const id = idOf(line);
    if (id === undefined) return [];
    return [itemFrom(id, line, fieldsUnder(lines, index))];
  });
};

const lineReasons = (
  line: string,
  earlier: readonly (string | undefined)[],
): readonly string[] => {
  const id = idOf(line);
  if (id !== undefined)
    return earlier.includes(id) ? [`duplicate id: ${id}`] : [];
  return CHECKBOX.test(line) ? [`not an item line: ${line}`] : [];
};

const unknown = (
  kind: string,
  values: readonly string[],
  known: readonly (string | undefined)[],
): readonly string[] =>
  values
    .filter((value) => !known.includes(value))
    .map((value) => `unknown ${kind}: ${value}`);

const fieldReasons = (
  line: string,
  ids: readonly (string | undefined)[],
): readonly string[] => [
  ...unknown('dependency', valuesOf(DEPS, [line]).flatMap(dependenciesIn), ids),
  ...unknown('size', valuesOf(SIZE, [line]), SIZES),
  ...unknown('engine', valuesOf(ENGINE, [line]), ENGINES),
];

export const findFaults = (text: string): readonly Fault[] => {
  const lines = text.split(LINE_END);
  const ids = lines.map(idOf);
  return lines.flatMap((line, index) =>
    [...lineReasons(line, ids.slice(0, index)), ...fieldReasons(line, ids)].map(
      (reason) => ({ line: index + 1, reason }),
    ),
  );
};
