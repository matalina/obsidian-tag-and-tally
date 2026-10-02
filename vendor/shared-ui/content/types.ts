/**
 * Vault content: tables, generators and resolutions authored as markdown.
 * See plans/vault-content-and-generators.md for the syntax.
 */

/** Which folder a file came from. The folder decides how entries are parsed. */
export type ContentKind = "table" | "generator" | "resolution";

/**
 * One end of a row's roll range. `var` bounds are relative to a value passed in
 * by the caller, e.g. `dc-5` is `{ name: "dc", offset: -5 }`.
 */
export type RangeBound =
  | { kind: "num"; value: number }
  | { kind: "var"; name: string; offset: number };

export interface TableRow {
  min: RangeBound;
  /** `null` means open-ended ("and up"), written `25+` or `dc+5+`. */
  max: RangeBound | null;
  /** Cell text keyed by column id. The first value column is also under `result`. */
  cells: Record<string, string>;
}

interface EntryBase {
  kind: ContentKind;
  /** Lookup name: the heading, lowercased with spaces as dashes. */
  name: string;
  /** Heading text as written. */
  label: string;
  /** `setting` from the file's frontmatter; undefined for base content. */
  setting?: string;
  /** All frontmatter of the file the entry came from. */
  meta: Record<string, unknown>;
  /** Vault path of the source file, for warnings. */
  source: string;
}

export interface TableEntry extends EntryBase {
  kind: "table" | "resolution";
  formula: string;
  /** Column ids in order, excluding the roll column. The first is the result. */
  columns: string[];
  rows: TableRow[];
  /** Text between the heading and the table or list. */
  description: string;
}

export interface GeneratorEntry extends EntryBase {
  kind: "generator";
  body: string;
}

export type ContentEntry = TableEntry | GeneratorEntry;

export interface ContentWarning {
  source: string;
  entry?: string;
  message: string;
}

export interface ParsedContentFile {
  entries: ContentEntry[];
  warnings: ContentWarning[];
}

export interface RollOutcome {
  total: number;
  /** Human-readable roll, e.g. "3d6: [2, 5, 4] = 11". */
  output: string;
}

/** Rolls dice notation. Injected so tests and the web app can control randomness. */
export interface Roller {
  roll(formula: string): RollOutcome;
}
