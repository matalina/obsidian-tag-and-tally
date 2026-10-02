import { TFile, type TAbstractFile } from "obsidian";
import {
  ContentEngine,
  ContentRegistry,
  type ContentKind,
  type ContentSource,
  type ContentWarning,
} from "@tag-and-tally/shared-ui/logic";
import type TextMapperPlugin from "../main";

export interface ContentFolder {
  kind: ContentKind;
  path: string;
}

let active: VaultContent | null = null;

/** The loaded game content, for widgets that are not handed the plugin. Null before onload. */
export function getVaultContent(): VaultContent | null {
  return active;
}

export function setVaultContent(content: VaultContent | null): void {
  active = content;
}

function normalizeFolder(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/^\/+|\/+$/g, "");
}

/**
 * Tables, generators and resolutions read from the vault folders set in the
 * plugin settings, kept current as files change. See
 * plans/vault-content-and-generators.md.
 */
export class VaultContent implements ContentSource {
  readonly registry = new ContentRegistry();
  readonly engine = new ContentEngine(this.registry);
  private readonly listeners = new Set<() => void>();
  private changeTimer: number | null = null;
  private loadedOnce = false;

  constructor(private readonly plugin: TextMapperPlugin) {}

  /** The configured folders, most specific first so nested folders win in kindOf(). */
  folders(): ContentFolder[] {
    const s = this.plugin.settings;
    const folders: ContentFolder[] = [
      { kind: "table", path: normalizeFolder(s.tablesFolder) },
      { kind: "generator", path: normalizeFolder(s.generatorsFolder) },
      { kind: "resolution", path: normalizeFolder(s.resolutionsFolder) },
      // The old custom tables use the same format, so they keep working as tables.
      { kind: "table", path: normalizeFolder(s.customTablesFolder) },
    ];
    return folders.filter((f) => f.path).sort((a, b) => b.path.length - a.path.length);
  }

  kindOf(path: string): ContentKind | null {
    if (!path.toLowerCase().endsWith(".md")) return null;
    const folder = this.folders().find((f) => path.startsWith(`${f.path}/`));
    return folder?.kind ?? null;
  }

  get loaded(): boolean {
    return this.loadedOnce;
  }

  /** Read every file in the content folders. Sorted by path so duplicate names resolve predictably. */
  async load(): Promise<void> {
    this.registry.clear();
    const files = this.plugin.app.vault
      .getMarkdownFiles()
      .filter((f) => this.kindOf(f.path))
      .sort((a, b) => a.path.localeCompare(b.path));
    for (const file of files) await this.loadFile(file);
    this.loadedOnce = true;
    this.emitChange();
  }

  /** Keep the registry in step with the vault. Call once from onload(). */
  watch(): void {
    const { plugin } = this;
    const { vault } = plugin.app;
    const reload = async (file: TAbstractFile) => {
      if (!(file instanceof TFile)) return;
      if (this.kindOf(file.path)) await this.loadFile(file);
      else this.registry.removeSource(file.path);
      this.scheduleChange();
    };
    plugin.registerEvent(vault.on("create", (f) => void reload(f)));
    plugin.registerEvent(vault.on("modify", (f) => void reload(f)));
    plugin.registerEvent(
      vault.on("delete", (f) => {
        this.registry.removeSource(f.path);
        this.scheduleChange();
      }),
    );
    plugin.registerEvent(
      vault.on("rename", (f, oldPath) => {
        this.registry.removeSource(oldPath);
        void reload(f);
      }),
    );
  }

  defaultSetting(): string {
    return this.plugin.settings.defaultSetting || "fantasy";
  }

  /** The setting a note plays in: its `setting:` frontmatter, else the plugin default. */
  settingFor(sourcePath?: string): string {
    if (sourcePath) {
      const file = this.plugin.app.vault.getAbstractFileByPath(sourcePath);
      const fm = file instanceof TFile ? this.plugin.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
      if (typeof fm?.setting === "string" && fm.setting.trim()) return fm.setting.trim();
    }
    return this.defaultSetting();
  }

  warnings(): ContentWarning[] {
    return this.registry.getWarnings();
  }

  isEmpty(): boolean {
    return (["table", "generator", "resolution"] as const).every((k) => this.registry.list(k).length === 0);
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private async loadFile(file: TFile): Promise<void> {
    const kind = this.kindOf(file.path);
    if (!kind) return;
    try {
      const text = await this.plugin.app.vault.cachedRead(file);
      this.registry.addFile(text, kind, file.path);
    } catch (e) {
      console.error(`Tag and Tally: could not read ${file.path}`, e);
    }
  }

  /** Editing a table fires many modify events; tell listeners once things settle. */
  private scheduleChange(): void {
    if (this.changeTimer !== null) window.clearTimeout(this.changeTimer);
    this.changeTimer = window.setTimeout(() => {
      this.changeTimer = null;
      this.emitChange();
    }, 250);
  }

  private emitChange(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (e) {
        console.error("Tag and Tally: content change listener threw", e);
      }
    }
  }
}
