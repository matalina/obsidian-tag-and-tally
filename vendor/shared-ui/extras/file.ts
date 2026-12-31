/**
 * The extras file: a JSON file of tables a player adds to Sparks themselves, e.g.
 * the tables from a book they bought. See packages/web/EXTRAS.md for the format.
 */
import { slugify } from "../content/parser";

export interface ExtrasRow {
  min: number;
  max: number;
  value: string;
}

export interface ExtrasTable {
  /** As written in the file. A name the core tables use replaces that table. */
  name: string;
  formula: string;
  rows: ExtrasRow[];
  /** Left out of Random Tables, so players don't see its entries. Generators can still roll it. */
  hidden: boolean;
}

/** New wording for entries of a core table: old text -> new text. */
export interface ExtrasChange {
  table: string;
  swap: Record<string, string>;
}

export interface ExtrasGenerator {
  name: string;
  text: string;
  /** A helper for other generators, with no button of its own. */
  hidden: boolean;
}

export interface Extras {
  /** Adding a file with the same id replaces the earlier one. */
  id: string;
  name: string;
  version?: string;
  description?: string;
  tables: ExtrasTable[];
  changes: ExtrasChange[];
  generators: ExtrasGenerator[];
}

/** Why a file can't be added, in words for the player. */
export class ExtrasFileError extends Error {}

/** The value of the "sparksExtras" key. Raise it only for a change old versions of Sparks can't read. */
export const EXTRAS_FORMAT = 1;

const MAX_DICE = 100;
const MAX_SIDES = 1000;

function fail(message: string): never {
  throw new ExtrasFileError(message);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function list(v: unknown, key: string): unknown[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : fail(`"${key}" should be a list.`);
}

function text(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function nameOf(v: Record<string, unknown>, what: string): string {
  const name = text(v.name);
  return name && slugify(name) ? name : fail(`${what} has no name.`);
}

/** Lowest and highest totals of "2d6", "1d4+2" and so on; the only dice a table can use. */
function formulaRange(formula: string, table: string): { min: number; max: number } {
  const m = formula.replace(/\s+/g, "").match(/^(\d*)d(\d+)([+-]\d+)?$/i);
  const count = m ? Number(m[1] || 1) : 0;
  const sides = m ? Number(m[2]) : 0;
  if (!m || count < 1 || count > MAX_DICE || sides < 1 || sides > MAX_SIDES) {
    fail(`The table "${table}" can't roll "${formula}". Use dice like 1d20, 2d6 or 1d4+2.`);
  }
  const plus = Number(m[3] ?? 0);
  return { min: count + plus, max: count * sides + plus };
}

function parseTable(raw: unknown, index: number): ExtrasTable {
  if (!isObject(raw)) fail(`Table ${index + 1} isn't a table.`);
  const name = nameOf(raw, `Table ${index + 1}`);
  const entries = raw.table;
  if (!Array.isArray(entries) || entries.length === 0) fail(`The table "${name}" has no entries.`);

  const formula = text(raw.formula) ?? `1d${entries.length}`;
  const range = formulaRange(formula, name);

  // Plain strings are one result per total, starting from the lowest.
  let next = range.min;
  const rows = entries.map((entry): ExtrasRow => {
    if (typeof entry === "string") return { min: next, max: next++, value: entry };
    if (!isObject(entry) || typeof entry.value !== "string" || !Number.isInteger(entry.min)) {
      fail(`The table "${name}" has an entry without a "min" number and a "value".`);
    }
    const min = entry.min as number;
    const max = entry.max === undefined ? min : (entry.max as number);
    if (!Number.isInteger(max) || max < min) fail(`The table "${name}" has a "max" lower than its "min".`);
    next = max + 1;
    return { min, max, value: entry.value };
  });

  let expected = range.min;
  for (const row of [...rows].sort((a, b) => a.min - b.min)) {
    if (row.min < expected) fail(`The table "${name}" has two entries for a roll of ${row.min}.`);
    if (row.min > expected) break;
    expected = row.max + 1;
  }
  if (expected <= range.max) fail(`The table "${name}" rolls ${formula} but has no entry for ${expected}.`);
  if (expected > range.max + 1) fail(`The table "${name}" has more entries than ${formula} can roll.`);
  return { name, formula, rows, hidden: raw.hidden === true };
}

function parseChange(raw: unknown, index: number): ExtrasChange {
  const table = isObject(raw) ? text(raw.table) : undefined;
  if (!table) fail(`Change ${index + 1} doesn't say which table it changes.`);
  const swap = (raw as Record<string, unknown>).swap;
  if (!isObject(swap) || !Object.values(swap).every((v) => typeof v === "string")) {
    fail(`The change to "${table}" needs a "swap" of old and new wording.`);
  }
  return { table, swap: swap as Record<string, string> };
}

function parseGenerator(raw: unknown, index: number): ExtrasGenerator {
  if (!isObject(raw)) fail(`Generator ${index + 1} isn't a generator.`);
  const name = nameOf(raw, `Generator ${index + 1}`);
  const body = Array.isArray(raw.text) && raw.text.every((l) => typeof l === "string") ? raw.text.join("\n") : raw.text;
  return { name, text: text(body) ?? fail(`The generator "${name}" has no text.`), hidden: raw.hidden === true };
}

function checkUnique(items: { name: string }[], what: string): void {
  const seen = new Set<string>();
  for (const { name } of items) {
    const slug = slugify(name);
    if (seen.has(slug)) fail(`There are two ${what} called "${name}".`);
    seen.add(slug);
  }
}

/** Check a parsed extras file. Throws ExtrasFileError if Sparks can't use it. */
export function readExtras(data: unknown): Extras {
  if (!isObject(data) || typeof data.sparksExtras !== "number") fail("This isn't a Sparks extras file.");
  if (data.sparksExtras > EXTRAS_FORMAT) fail("This file needs a newer version of Sparks. Refresh the app and try again.");
  const name = nameOf(data, "This file");
  const extras: Extras = {
    id: slugify(text(data.id) ?? name) || slugify(name),
    name,
    version: text(data.version),
    description: text(data.description),
    tables: list(data.tables, "tables").map(parseTable),
    changes: list(data.changes, "changes").map(parseChange),
    generators: list(data.generators, "generators").map(parseGenerator),
  };
  checkUnique(extras.tables, "tables");
  checkUnique(extras.generators, "generators");
  if (!extras.tables.length && !extras.changes.length && !extras.generators.length) {
    fail("This file has no tables in it.");
  }
  return extras;
}

export function parseExtrasFile(json: string): Extras {
  let data: unknown;
  try {
    data = JSON.parse(json.replace(/^\uFEFF/, ""));
  } catch {
    fail("This file isn't valid JSON, so it may be damaged or incomplete.");
  }
  return readExtras(data);
}
