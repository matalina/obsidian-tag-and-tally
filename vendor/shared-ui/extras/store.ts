/**
 * A table store of the core tables plus the player's extras. Extras are kept on
 * the device (localStorage) and never sent anywhere. While a set is on, its
 * tables and its changes to core tables apply everywhere the store is used.
 */
import { ContentEngine } from "../content/engine";
import { slugify } from "../content/parser";
import { ContentRegistry } from "../content/registry";
import { diceRoller } from "../content/roller";
import { generatorOptions, type ContentSource, type GeneratorOption } from "../content/source";
import type { Roller, TableEntry } from "../content/types";
import { createTableStoreFromSources, type TableSourceInput } from "../logic/table-store";
import type { TablePreset } from "../table-presets";
import type { ITableStore, TableResult } from "../table-store";
import { parseExtrasFile, readExtras, type Extras } from "./file";

export interface ExtrasSet {
  extras: Extras;
  on: boolean;
}

export interface ExtrasStore extends ITableStore {
  /** Sets in the order they were added; a later set wins where two change the same table. */
  sets(): readonly ExtrasSet[];
  /** Add a file's contents. Throws ExtrasFileError, or a plain Error if it can't be saved. */
  add(json: string): { extras: Extras; replaced: boolean };
  setOn(id: string, on: boolean): void;
  remove(id: string): void;
  /** Things in a set that won't work, such as a misspelled table name. */
  problems(id: string): string[];
  generate(id: string, generator: string, choices?: Record<string, string>): string;
  /** Results the player can choose instead of rolling. */
  options(id: string, generator: string): GeneratorOption[];
}

export const EXTRAS_KEY = "extrasStore";

const STORAGE_KEY = "sparks-extras";

interface RawTable {
  name: string;
  formula?: string;
  table: { min: number | null; max: number | null; value: string }[];
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

/** Everything derived from the sets that are on. Rebuilt whenever they change. */
interface World {
  base: ITableStore;
  /** Tables that come from extras, including replaced core ones. */
  owned: Map<string, string>;
  /** Tables the player shouldn't see in a list. */
  hidden: Set<string>;
  source: ContentSource;
  presets: TablePreset[];
}

export function createExtrasStore(
  sources: TableSourceInput[],
  storage: Storage | null,
  roller: Roller = diceRoller,
): ExtrasStore {
  let sets = load(storage);
  let world = build(sources, sets, roller);

  /** Save first, so a full disk leaves both the saved and the running state as they were. */
  function update(next: ExtrasSet[]): void {
    const saved = JSON.stringify(next.map(({ extras, on }) => ({ on, extras: toFile(extras) })));
    try {
      storage?.setItem(STORAGE_KEY, saved);
    } catch {
      throw new Error("There isn't room to save this on your device.");
    }
    sets = next;
    world = build(sources, sets, roller);
  }

  return {
    hasTable: (name) => world.owned.has(slugify(name)) || world.base.hasTable(name),
    random(name): TableResult {
      if (!world.owned.has(slugify(name))) return world.base.random(name);
      const rolled = world.source.engine.rollTable(name);
      return { result: rolled?.text ?? `[Table not found: ${name}]`, roll: { total: rolled?.total ?? 0 } };
    },
    getTableValues(name) {
      const entry = world.owned.has(slugify(name)) ? world.source.registry.getTable(name) : undefined;
      return entry ? [...new Set(entry.rows.map((r) => r.cells.result))] : world.base.getTableValues(name);
    },
    listTableNames: () =>
      [...new Set([...world.base.listTableNames(), ...world.owned.keys()])].filter((n) => !world.hidden.has(slugify(n))),
    getTablesBySource: () => world.base.getTablesBySource?.() ?? [],
    getTableDisplayName: (name) => world.owned.get(slugify(name)) ?? world.base.getTableDisplayName?.(name) ?? name,
    getPresets: () => world.presets,

    sets: () => sets,
    add(json) {
      const extras = parseExtrasFile(json);
      const replaced = sets.some((s) => s.extras.id === extras.id);
      update(
        replaced
          ? sets.map((s) => (s.extras.id === extras.id ? { ...s, extras } : s))
          : [...sets, { extras, on: true }],
      );
      return { extras, replaced };
    },
    setOn: (id, on) => update(sets.map((s) => (s.extras.id === id ? { ...s, on } : s))),
    remove: (id) => update(sets.filter((s) => s.extras.id !== id)),
    problems(id) {
      const set = sets.find((s) => s.extras.id === id);
      // Checked on its own, so another set can't hide a missing table.
      return set ? findProblems(set.extras, sources, roller) : [];
    },
    generate: (id, generator, params) => world.source.engine.generate(generator, { setting: id, params }).text,
    options: (id, generator) =>
      generatorOptions(world.source, generator, id)
        // A result that rolls something else can't be passed in as a choice.
        .map((o) => ({ ...o, values: o.values.filter((v) => !/[{`]/.test(v)) }))
        .filter((o) => o.values.length > 0),
  };
}

function load(storage: Storage | null): ExtrasSet[] {
  let saved: unknown;
  try {
    saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((s) => {
    try {
      return [{ extras: readExtras(s.extras), on: s.on !== false }];
    } catch {
      return [];
    }
  });
}

/** Saved in the file's own format, so loading goes through the same checks as adding. */
function toFile({ tables, ...rest }: Extras): unknown {
  return { sparksExtras: 1, ...rest, tables: tables.map((t) => ({ name: t.name, formula: t.formula, hidden: t.hidden, table: t.rows })) };
}

function build(sources: TableSourceInput[], sets: ExtrasSet[], roller: Roller): World {
  const active = sets.filter((s) => s.on).map((s) => s.extras);

  const core = new Map<string, RawTable>();
  for (const { tables } of sources) {
    if (!Array.isArray(tables)) continue;
    for (const t of tables as RawTable[]) if (t?.name) core.set(slugify(t.name), t);
  }

  const registry = new ContentRegistry();
  const merged = new Map(core);
  const owned = new Map<string, string>();
  const hidden = new Set<string>();
  const changed = new Map<string, Set<string>>();
  for (const extras of active) {
    const touched = new Set<string>();
    changed.set(extras.id, touched);
    for (const t of extras.tables) {
      const slug = slugify(t.name);
      merged.set(slug, { name: t.name, formula: t.formula, table: t.rows });
      owned.set(slug, core.has(slug) ? displayName(slug) : t.name);
      // As with the entries, the last set to add a table decides.
      if (t.hidden) hidden.add(slug);
      else hidden.delete(slug);
      touched.add(slug);
      // A set's own generators always see its own version of a table.
      registry.add(toEntry(t.name, merged.get(slug)!, extras.id));
    }
    for (const { table, swap } of extras.changes) {
      const slug = slugify(table);
      const old = merged.get(slug);
      if (!old) continue;
      const next = { ...old, table: old.table.map((r) => ({ ...r, value: swapped(swap, r.value) })) };
      merged.set(slug, next);
      touched.add(slug);
    }
    for (const g of extras.generators) {
      registry.add({
        kind: "generator",
        name: slugify(g.name),
        label: g.name,
        setting: extras.id,
        meta: {},
        source: extras.id,
        body: g.text,
      });
    }
  }
  for (const [slug, t] of merged) registry.add(toEntry(owned.get(slug) ?? displayName(slug), t));

  // Swap changed core tables in place: the core store also finds tables by partial name.
  const base = createTableStoreFromSources(
    sources.map(({ source, tables }) => ({
      source,
      tables: Array.isArray(tables)
        ? (tables as RawTable[]).map((t) => (t?.name ? { ...merged.get(slugify(t.name))!, name: t.name } : t))
        : tables,
    })),
  );

  return {
    base,
    owned,
    hidden,
    source: {
      registry,
      engine: new ContentEngine(registry, roller),
      defaultSetting: () => "",
      onChange: () => () => {},
    },
    presets: active
      .map((e) => ({ id: `extras:${e.id}`, name: e.name, tables: [...changed.get(e.id)!].filter((t) => !hidden.has(t)) }))
      .filter((p) => p.tables.length > 0),
  };
}

function swapped(swap: Record<string, string>, value: string): string {
  return Object.prototype.hasOwnProperty.call(swap, value) ? swap[value] : value;
}

function displayName(slug: string): string {
  return slug
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function toEntry(label: string, t: RawTable, setting?: string): TableEntry {
  return {
    kind: "table",
    name: slugify(t.name),
    label,
    setting,
    meta: {},
    source: setting ?? "core",
    formula: t.formula || "1d1",
    columns: ["result"],
    description: "",
    rows: (t.table ?? []).map((r) => ({
      min: { kind: "num", value: r.min ?? -Infinity },
      max: r.max === null ? null : { kind: "num", value: r.max },
      cells: { result: r.value },
    })),
  };
}

function findProblems(extras: Extras, sources: TableSourceInput[], roller: Roller): string[] {
  const out = new Set<string>();
  const { registry } = build(sources, [{ extras: { ...extras, changes: [] }, on: true }], roller).source;

  for (const { table, swap } of extras.changes) {
    const entry = registry.getTable(table);
    if (!entry) {
      out.add(`There is no core table called "${table}" to change.`);
      continue;
    }
    const values = new Set(entry.rows.map((r) => r.cells.result));
    for (const old of Object.keys(swap)) {
      if (!values.has(old)) out.add(`"${table}" has no entry that says "${old}".`);
    }
  }

  const texts = [
    ...extras.generators.map((g) => ({ name: g.name, text: g.text })),
    ...extras.tables.flatMap((t) => t.rows.map((r) => ({ name: t.name, text: r.value }))),
  ];
  for (const { name, text } of texts) {
    for (const [, inner] of text.matchAll(/(?<!\\)\{([^{}]+)\}/g)) {
      // `{a ?? b}` is the author saying that a may be missing.
      if (inner.includes("??")) continue;
      const ref = inner
        .split("|")[0]
        .trim()
        .replace(/^=\s*/, "")
        .replace(/^(?:\d*d\d+|\d+)\s+(?:unique\s+)?/i, "")
        .replace(/\.[^.\]]*$/, "");
      for (const target of possibleNames(ref, extras, registry)) {
        if (!registry.has(target, extras.id)) out.add(`"${name}" uses "${target}", which doesn't exist.`);
      }
    }
  }
  return [...out];
}

/** Every name a reference can turn into: `beast-[terrain]` is one per terrain. */
function possibleNames(ref: string, extras: Extras, registry: ContentRegistry): string[] {
  const inner = ref.match(/\[([^\]]+)\]/);
  if (!inner) return [slugify(ref)];
  const table = registry.getTable(inner[1], extras.id);
  if (!table) return registry.has(inner[1], extras.id) ? [] : [slugify(inner[1])];
  const values = [...new Set(table.rows.map((r) => r.cells.result))].filter((v) => !/[{`]/.test(v));
  return values.flatMap((v) => possibleNames(ref.replace(inner[0], () => slugify(v)), extras, registry));
}
