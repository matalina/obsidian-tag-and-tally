import type { ContentEntry, RangeBound, Roller, TableEntry, TableRow } from "./types";
import type { ContentRegistry } from "./registry";
import { slugify } from "./parser";
import { diceRoller } from "./roller";

export interface ExpandOptions {
  /** Active setting; entries for it are preferred over base entries. */
  setting?: string;
  /**
   * Values a call passes in, e.g. `generate: npc creature-type=Undead` or
   * `resolve: attack dc=12`. Available as `{=name}`, in `[name]` computed
   * references, and as variables in roll ranges.
   */
  params?: Record<string, string | number>;
}

export interface ExpandResult {
  text: string;
  warnings: string[];
}

export interface TableRollResult extends ExpandResult {
  entry: TableEntry;
  row: TableRow | null;
  total: number;
  /** Human-readable roll, for display next to the result. */
  output: string;
}

/** What a `{=name}` refers to within one generation. */
interface Picked {
  entry?: ContentEntry;
  row?: TableRow | null;
  /** The dice total that picked the row, for `{=name.roll}`. */
  total?: number;
  /** Expanded text per column; generators and params only use `result`. */
  cells: Map<string, string>;
}

interface Context {
  setting?: string;
  params: Map<string, string>;
  memo: Map<string, Picked>;
  /** Entries being expanded. Entries, not names: a generator may call a same-named table. */
  stack: ContentEntry[];
  warnings: string[];
}

const MAX_DEPTH = 50;

/** Output formatting applied after `|`, left to right: `{name|lower}`, `{name|title}`. */
const MODIFIERS: Record<string, (text: string) => string> = {
  /** A Tag and Tally tag: lowercased, in square brackets. */
  tag: (t) => `[${t.toLowerCase()}]`,
  lower: (t) => t.toLowerCase(),
  upper: (t) => t.toUpperCase(),
  /** Every word capitalised, the rest lowercase: names. */
  title: (t) =>
    t
      .toLowerCase()
      .split(/(\s+)/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(""),
  /** First letter capitalised, the rest as written. */
  cap: (t) => t.charAt(0).toUpperCase() + t.slice(1),
};
const DICE_EXPR_RE = /^[\d\s+\-*/()dDkKhHlL!%]+$/;

/**
 * Expands content: rolls tables, runs generators, looks up resolutions.
 *
 * Inside any text, everything with meaning is in `{}`:
 *   {name}            a new roll every time
 *   {=name}           the same one: rolled on first use in this generation, reused after
 *   {=name.column}    another column of that same row; `.roll` is the dice total
 *   {name-[other]}    table chosen by the reused value of `other`
 *   {3 name}          three rolls, joined; `{3 unique name}` drops repeats
 *   {name|tag}        modifiers after `|`: tag, lower, upper, title, cap (see MODIFIERS)
 *   {a ?? b}          `a` if it exists, otherwise `b`
 * plus `` `2d4` `` for inline dice and `\{` for a literal brace. Square brackets
 * outside braces are plain text (Tag and Tally tags).
 */
export class ContentEngine {
  constructor(
    private readonly registry: ContentRegistry,
    private readonly roller: Roller = diceRoller,
  ) {}

  /** Expand arbitrary text, e.g. an inline `random: {a} {b}`. */
  expand(text: string, options: ExpandOptions = {}): ExpandResult {
    const ctx = this.context(options);
    return { text: this.expandText(text, ctx), warnings: ctx.warnings };
  }

  /** Run a generator by name, or roll a table if no generator has that name. */
  generate(name: string, options: ExpandOptions = {}): ExpandResult {
    const ctx = this.context(options);
    const slug = slugify(name);
    const generator = this.registry.getGenerator(slug, ctx.setting);
    const text = generator
      ? this.pickedText(slug, { entry: generator, cells: new Map() }, "result", ctx)
      : this.freshValue(slug, "result", ctx);
    return { text, warnings: ctx.warnings };
  }

  /**
   * Roll a table. Pass `roll` to look up that total instead of rolling the
   * table's own formula.
   */
  rollTable(name: string, options: ExpandOptions & { roll?: number } = {}): TableRollResult | null {
    const ctx = this.context(options);
    const entry = this.registry.getTable(name, ctx.setting);
    if (!entry) return null;
    return this.lookupTable(entry, options.roll, ctx);
  }

  /**
   * Look up a resolution entry. The caller rolls (difficulty and likelihood
   * change the dice, which is a fixed rule kept in code) and passes the total,
   * plus `dc` and any other range variables in `params`.
   */
  resolve(name: string, roll: number, options: ExpandOptions = {}): TableRollResult | null {
    const ctx = this.context(options);
    const entry = this.registry.getResolution(name, ctx.setting);
    if (!entry) return null;
    return this.lookupTable(entry, roll, ctx);
  }

  private context(options: ExpandOptions): Context {
    const params = new Map<string, string>();
    for (const [k, v] of Object.entries(options.params ?? {})) params.set(slugify(k), String(v));
    const setting = options.setting ?? params.get("setting");
    return { setting, params, memo: new Map(), stack: [], warnings: [] };
  }

  private lookupTable(entry: TableEntry, roll: number | undefined, ctx: Context): TableRollResult {
    const { row, total, output } = this.pickRow(entry, roll, ctx);
    const text = row ? this.cellText(entry, row, "result", ctx) : `[no result for ${total} on ${entry.name}]`;
    return { entry, row, total, output, text, warnings: ctx.warnings };
  }

  // ── text expansion ──────────────────────────────────────────────────────────

  private expandText(text: string, ctx: Context): string {
    let out = "";
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "\\" && (text[i + 1] === "{" || text[i + 1] === "}")) {
        out += text[++i];
        continue;
      }
      if (ch === "{") {
        const close = text.indexOf("}", i + 1);
        const inner = close === -1 ? "" : text.slice(i + 1, close);
        if (close !== -1 && !inner.includes("{") && inner.trim()) {
          out += this.evaluate(inner.trim(), ctx);
          i = close;
          continue;
        }
      }
      if (ch === "`") {
        const close = text.indexOf("`", i + 1);
        if (close !== -1) {
          const code = text.slice(i + 1, close);
          out += this.inlineDice(code) ?? text.slice(i, close + 1);
          i = close;
          continue;
        }
      }
      out += ch;
    }
    return out;
  }

  /** `` `2d4` `` becomes its total; any other code span is left as written. */
  private inlineDice(code: string): string | null {
    if (!DICE_EXPR_RE.test(code) || !/d/i.test(code)) return null;
    try {
      return String(this.roller.roll(code.trim()).total);
    } catch {
      return null;
    }
  }

  private evaluate(expr: string, ctx: Context): string {
    const [body, ...mods] = expr.split("|").map((p) => p.trim());
    let text = this.evaluateBody(body, ctx);
    for (const mod of mods) {
      const fn = MODIFIERS[mod.toLowerCase()];
      if (fn) text = fn(text);
      else ctx.warnings.push(`Unknown modifier "|${mod}" in {${expr}} (known: ${Object.keys(MODIFIERS).join(", ")})`);
    }
    return text;
  }

  private evaluateBody(expr: string, ctx: Context): string {
    // `{a ?? b}`: the first alternative that exists; the last is used regardless.
    if (expr.includes("??")) {
      const options = expr.split("??").map((o) => o.trim()).filter(Boolean);
      const chosen = options.find((o, i) => i === options.length - 1 || this.exists(o, ctx));
      return this.evaluateBody(chosen ?? "", ctx);
    }

    if (expr.startsWith("=")) {
      const [name, column] = this.splitColumn(this.substitute(expr.slice(1).trim(), ctx));
      return this.sameValue(name, column, ctx);
    }

    const repeat = expr.match(/^(\d*d\d+|\d+)\s+(unique\s+)?(\S.*)$/i);
    if (repeat) {
      const [name, column] = this.splitColumn(this.substitute(repeat[3].trim(), ctx));
      const count = /d/i.test(repeat[1]) ? this.roller.roll(repeat[1]).total : parseInt(repeat[1], 10);
      return this.repeatValues(name, column, count, Boolean(repeat[2]), ctx).join(", ");
    }

    const [name, column] = this.splitColumn(this.substitute(expr, ctx));
    return this.freshValue(name, column, ctx);
  }

  /** Whether a `??` alternative would find something: a param, a remembered pick, or an entry. */
  private exists(option: string, ctx: Context): boolean {
    const bare = option.replace(/^(?:\d*d\d+|\d+)\s+(?:unique\s+)?/i, "").replace(/^=/, "").trim();
    const [name] = this.splitColumn(this.substitute(bare, ctx));
    return ctx.params.has(name) || ctx.memo.has(name) || this.registry.get(name, ctx.setting) !== undefined;
  }

  /** Replace each `[other]` inside a reference with the slug of `{=other}`. */
  private substitute(ref: string, ctx: Context): string {
    return ref.replace(/\[([^\]]+)\]/g, (_, other: string) => slugify(this.sameValue(slugify(other), "result", ctx)));
  }

  private splitColumn(ref: string): [string, string] {
    const dot = ref.indexOf(".");
    if (dot === -1) return [slugify(ref), "result"];
    return [slugify(ref.slice(0, dot)), slugify(ref.slice(dot + 1)) || "result"];
  }

  private repeatValues(name: string, column: string, count: number, unique: boolean, ctx: Context): string[] {
    const results: string[] = [];
    const max = unique ? count * 20 : count;
    for (let attempt = 0; attempt < max && results.length < count; attempt++) {
      const value = this.freshValue(name, column, ctx);
      if (unique && results.includes(value)) continue;
      results.push(value);
    }
    if (results.length < count) {
      ctx.warnings.push(`{${count} unique ${name}}: only ${results.length} different results`);
    }
    return results;
  }

  // ── values ──────────────────────────────────────────────────────────────────

  /** `{=name}`: a passed-in param, else the memoised pick, else a new pick that is remembered. */
  private sameValue(name: string, column: string, ctx: Context): string {
    let picked = ctx.memo.get(name);
    if (!picked) {
      const param = ctx.params.get(name);
      picked =
        param !== undefined
          ? { cells: new Map([["result", param]]) }
          : this.pick(name, ctx);
      ctx.memo.set(name, picked);
    }
    return this.pickedText(name, picked, column, ctx);
  }

  /** `{name}`: always a new pick, not remembered. */
  private freshValue(name: string, column: string, ctx: Context): string {
    return this.pickedText(name, this.pick(name, ctx), column, ctx);
  }

  private pick(name: string, ctx: Context): Picked {
    const entry = this.registry.get(name, ctx.setting);
    if (!entry) return { cells: new Map() };
    if (entry.kind === "generator") return { entry, cells: new Map() };
    const { row, total } = this.pickRow(entry, undefined, ctx);
    return { entry, row, total, cells: new Map() };
  }

  private pickedText(name: string, picked: Picked, column: string, ctx: Context): string {
    const cached = picked.cells.get(column);
    if (cached !== undefined) return cached;

    const { entry, row } = picked;
    let text: string;
    if (!entry) {
      ctx.warnings.push(`Nothing named "${name}"${ctx.setting ? ` in setting "${ctx.setting}" or base` : ""}`);
      text = `[missing: ${name}]`;
    } else if (entry.kind === "generator") {
      if (column !== "result") ctx.warnings.push(`"${name}" is a generator and has no column "${column}"`);
      text = this.withEntry(entry, ctx, () => this.expandText(entry.body, ctx));
    } else if (column === "roll" && (!row || !("roll" in row.cells))) {
      // The dice total, unless the table has a column of its own called Roll.
      text = picked.total === undefined || Number.isNaN(picked.total) ? `[no roll on ${entry.name}]` : String(picked.total);
    } else if (!row) {
      text = `[no result on ${entry.name}]`;
    } else {
      text = this.cellText(entry, row, column, ctx);
    }
    picked.cells.set(column, text);
    return text;
  }

  private cellText(entry: TableEntry, row: TableRow, column: string, ctx: Context): string {
    if (!(column in row.cells)) {
      ctx.warnings.push(`"${entry.name}" has no column "${column}" (columns: ${entry.columns.join(", ")})`);
      return `[no column ${column} on ${entry.name}]`;
    }
    return this.withEntry(entry, ctx, () => this.expandText(row.cells[column], ctx));
  }

  /** Guard against an entry referring back to itself, directly or through others. */
  private withEntry(entry: ContentEntry, ctx: Context, fn: () => string): string {
    if (ctx.stack.includes(entry)) {
      ctx.warnings.push(`Recursive reference: ${[...ctx.stack, entry].map((e) => e.name).join(" → ")}`);
      return `[recursive: ${entry.name}]`;
    }
    if (ctx.stack.length >= MAX_DEPTH) {
      ctx.warnings.push(`References nested more than ${MAX_DEPTH} deep at ${entry.name}`);
      return `[too deep: ${entry.name}]`;
    }
    ctx.stack.push(entry);
    try {
      return fn();
    } finally {
      ctx.stack.pop();
    }
  }

  // ── rows ────────────────────────────────────────────────────────────────────

  private pickRow(
    entry: TableEntry,
    given: number | undefined,
    ctx: Context,
  ): { row: TableRow | null; total: number; output: string } {
    let total: number;
    let output: string;
    if (given !== undefined) {
      total = given;
      output = String(given);
    } else {
      try {
        ({ total, output } = this.roller.roll(entry.formula));
      } catch (e) {
        ctx.warnings.push(`${entry.name}: can't roll "${entry.formula}" (${(e as Error).message})`);
        return { row: null, total: NaN, output: "" };
      }
    }
    for (const row of entry.rows) {
      const min = this.boundValue(row.min, entry, ctx);
      let max = row.max === null ? Infinity : this.boundValue(row.max, entry, ctx);
      if (min === null || max === null) continue;
      // A range whose top falls below its bottom still covers its bottom: at a low DC,
      // "2–dc-6" (Fail, but) keeps the roll of 2, so "dc-5–dc-1" can't claim it.
      if (max < min) max = min;
      if (total >= min && total <= max) return { row, total, output };
    }
    ctx.warnings.push(`${entry.name}: no row covers a roll of ${total}`);
    return { row: null, total, output };
  }

  private boundValue(bound: RangeBound, entry: TableEntry, ctx: Context): number | null {
    if (bound.kind === "num") return bound.value;
    const raw = ctx.params.get(bound.name);
    const value = raw === undefined ? NaN : Number(raw);
    if (Number.isNaN(value)) {
      const msg = `${entry.name}: roll ranges use "${bound.name}" but no number was passed for it`;
      if (!ctx.warnings.includes(msg)) ctx.warnings.push(msg);
      return null;
    }
    return value + bound.offset;
  }
}
