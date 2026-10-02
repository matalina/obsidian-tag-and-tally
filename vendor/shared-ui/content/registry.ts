import type { ContentEntry, ContentKind, ContentWarning, GeneratorEntry, TableEntry } from "./types";
import { parseContentFile, slugify } from "./parser";

/**
 * Holds every parsed entry and answers lookups with setting fallback.
 *
 * Each kind has its own namespace, so a generator can share a name with a table
 * (the Species generator and the fantasy `species` table). `generate:` asks for
 * generators, `pick:` for tables, `resolve:` for resolutions; a `{reference}`
 * inside text prefers a table and falls back to a generator.
 */
export class ContentRegistry {
  // kind -> name -> setting ("" for base) -> every definition, in load order. The
  // first is the active one; the rest are kept so deleting it lets the next take over.
  private readonly byKind: Record<ContentKind, Map<string, Map<string, ContentEntry[]>>> = {
    table: new Map(),
    generator: new Map(),
    resolution: new Map(),
  };
  private readonly bySource = new Map<string, ContentEntry[]>();
  private parseWarnings: ContentWarning[] = [];

  /** Parse a file and add its entries, replacing anything previously loaded from the same path. */
  addFile(text: string, kind: ContentKind, source: string, frontmatter?: Record<string, unknown>): void {
    this.removeSource(source);
    const parsed = parseContentFile(text, kind, source, frontmatter);
    this.parseWarnings.push(...parsed.warnings);
    for (const entry of parsed.entries) this.add(entry);
  }

  /** Add an already-built entry (e.g. converted from JSON). */
  add(entry: ContentEntry): void {
    const map = this.byKind[entry.kind];
    const key = entry.setting ?? "";
    let bySetting = map.get(entry.name);
    if (!bySetting) {
      bySetting = new Map();
      map.set(entry.name, bySetting);
    }
    const defs = bySetting.get(key) ?? [];
    defs.push(entry);
    bySetting.set(key, defs);
    const list = this.bySource.get(entry.source) ?? [];
    list.push(entry);
    this.bySource.set(entry.source, list);
  }

  removeSource(source: string): void {
    const entries = this.bySource.get(source);
    if (!entries) return;
    for (const entry of entries) {
      const map = this.byKind[entry.kind];
      const bySetting = map.get(entry.name);
      const key = entry.setting ?? "";
      const defs = bySetting?.get(key)?.filter((e) => e !== entry);
      if (defs && defs.length > 0) bySetting!.set(key, defs);
      else bySetting?.delete(key);
      if (bySetting && bySetting.size === 0) map.delete(entry.name);
    }
    this.bySource.delete(source);
    this.parseWarnings = this.parseWarnings.filter((w) => w.source !== source);
  }

  clear(): void {
    for (const map of Object.values(this.byKind)) map.clear();
    this.bySource.clear();
    this.parseWarnings = [];
  }

  /** What a `{reference}` means: a table if there is one, else a generator. */
  get(name: string, setting?: string): ContentEntry | undefined {
    return this.getTable(name, setting) ?? this.getGenerator(name, setting);
  }

  /** The setting's own version first, then base. */
  getTable(name: string, setting?: string): TableEntry | undefined {
    return pick(this.byKind.table.get(slugify(name)), setting) as TableEntry | undefined;
  }

  getGenerator(name: string, setting?: string): GeneratorEntry | undefined {
    return pick(this.byKind.generator.get(slugify(name)), setting) as GeneratorEntry | undefined;
  }

  getResolution(name: string, setting?: string): TableEntry | undefined {
    return pick(this.byKind.resolution.get(slugify(name)), setting) as TableEntry | undefined;
  }

  has(name: string, setting?: string): boolean {
    return this.get(name, setting) !== undefined;
  }

  /** Entries visible under a setting: its own plus base ones it does not override. */
  list(kind: ContentKind, setting?: string): ContentEntry[] {
    const out: ContentEntry[] = [];
    for (const bySetting of this.byKind[kind].values()) {
      const entry = pick(bySetting, setting);
      if (entry) out.push(entry);
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Every setting name used by any entry. */
  settings(): string[] {
    const found = new Set<string>();
    for (const map of Object.values(this.byKind)) {
      for (const bySetting of map.values()) {
        for (const key of bySetting.keys()) if (key) found.add(key);
      }
    }
    return [...found].sort();
  }

  /** Parse problems plus every name defined more than once (the first loaded wins). */
  getWarnings(): ContentWarning[] {
    const out = [...this.parseWarnings];
    for (const map of Object.values(this.byKind)) {
      for (const bySetting of map.values()) {
        for (const [key, defs] of bySetting) {
          for (const dup of defs.slice(1)) {
            out.push({
              source: dup.source,
              entry: dup.name,
              message: `Duplicate name${key ? ` in setting "${key}"` : ""}: already defined in ${defs[0].source}`,
            });
          }
        }
      }
    }
    return out;
  }
}

function pick(bySetting: Map<string, ContentEntry[]> | undefined, setting?: string): ContentEntry | undefined {
  if (!bySetting) return undefined;
  if (setting) {
    const own = bySetting.get(slugify(setting));
    if (own) return own[0];
  }
  return bySetting.get("")?.[0];
}
