import { App, PluginSettingTab, type SettingDefinitionItem } from "obsidian";
import type TextMapperPlugin from "./main";
import {
  aiSettingDefinitions,
  getAiControlValue,
  isAiControlKey,
  setAiControlValue,
} from "./ai/settingsTab";
import {
  getSharedCommandValue,
  isSharedCommandKey,
  setSharedCommandValue,
  sharedCommandSettingDefinitions,
} from "./commands/shared";
import { textReplacementSettingDefinitions } from "./replacements/settingsTab";

export interface TextReplacement {
    trigger: string;
    replacement: string;
}

export interface TextMapperSettings {
    tablesFolder: string;
    generatorsFolder: string;
    resolutionsFolder: string;
    /** Setting used when a note has no `setting:` frontmatter. */
    defaultSetting: string;
    customTablesFolder: string;
    systemPromptFolder: string;
    gmPersonalityFolder: string;
    globalPromptFolder: string;
    textReplacementsEnabled: boolean;
    textReplacements: TextReplacement[];
    /** Inline commands left to another plugin, by verb (see commands/shared.ts). */
    disabledCommands: string[];
    /** Vault path -> hash of the starter-set file as last installed, to spot user edits. */
    starterSetHashes: Record<string, string>;
    /** Whether the one-time "install the starter set?" prompt has been answered. */
    starterSetOffered: boolean;
}

export const DEFAULT_SETTINGS: TextMapperSettings = {
    tablesFolder: "game/tables",
    generatorsFolder: "game/generators",
    resolutionsFolder: "game/resolutions",
    defaultSetting: "fantasy",
    customTablesFolder: "_tables",
    systemPromptFolder: "game/ai/prompts",
    gmPersonalityFolder: "game/ai/gm",
    globalPromptFolder: "game/ai/global",
    textReplacementsEnabled: true,
    textReplacements: [],
    disabledCommands: [],
    starterSetHashes: {},
    starterSetOffered: false,
};

/**
 * Prompt folders defaulted to _system/... before they moved under game/ai/.
 * A vault that never saved its settings but has prompts there keeps them.
 */
export const LEGACY_PROMPT_FOLDERS: Partial<Record<keyof TextMapperSettings, string>> = {
    systemPromptFolder: "_system/prompts",
    gmPersonalityFolder: "_system/gm",
    globalPromptFolder: "_system/global",
};

/**
 * Folder-path settings. Each is a plain text field over a settings key, and
 * each optionally reloads whatever reads that folder once the value changes.
 * Declared as data so getSettingDefinitions() and setControlValue() cannot
 * drift apart.
 */
const FOLDER_SETTINGS: {
    key: keyof TextMapperSettings;
    name: string;
    desc: string;
    placeholder: string;
    reload?: (plugin: TextMapperPlugin) => Promise<void> | undefined;
}[] = [
    {
        key: "tablesFolder",
        name: "Tables folder",
        desc: "Tables for `pick:` and `random:`, and for {references} in generators (default: game/tables). Each '## heading' in a note is a table: a dice table, a bulleted list, or a table with several columns.",
        placeholder: "game/tables",
        reload: (plugin) => plugin.content?.load(),
    },
    {
        key: "generatorsFolder",
        name: "Generators folder",
        desc: "Generators for `generate:` and the Sentences tab (default: game/generators). Each '## heading' is a generator: text with {references} to tables.",
        placeholder: "game/generators",
        reload: (plugin) => plugin.content?.load(),
    },
    {
        key: "resolutionsFolder",
        name: "Resolutions folder",
        desc: "Resolution tables for `resolve:` and the Resolution tab (default: game/resolutions). Roll ranges can use the DC, e.g. 'dc-5–dc-1' or 'dc+5+'.",
        placeholder: "game/resolutions",
        reload: (plugin) => plugin.content?.load(),
    },
    {
        key: "defaultSetting",
        name: "Default setting",
        desc: "Setting used when a note has no 'setting:' in its frontmatter (default: fantasy). Content marked with this setting is preferred over base content.",
        placeholder: "fantasy",
        reload: (plugin) => plugin.content?.load(),
    },
    {
        key: "customTablesFolder",
        name: "Custom tables folder (legacy)",
        desc: "Older custom tables folder (default: _tables). Its tables still load alongside the tables folder; move them there when convenient.",
        placeholder: "_tables",
        reload: async (plugin) => {
            await plugin.reloadCustomTables?.();
            await plugin.content?.load();
        },
    },
    {
        key: "systemPromptFolder",
        name: "System prompt folder",
        desc: "Folder path where slash-command system prompts are stored (default: game/ai/prompts). Each markdown file is invokable as /<filename> at the start of a chat message; optional frontmatter 'name' and 'triggers' give it a display label and aliases.",
        placeholder: "game/ai/prompts",
        reload: (plugin) => plugin.reloadSystemPrompts?.(),
    },
    {
        key: "globalPromptFolder",
        name: "Global prompt folder",
        desc: "Folder path where always-on system prompts are stored (default: game/ai/global). Every markdown file in this folder is appended to the system prompt on every chat turn, after the selected GM personality. Use this for behavior rules, formatting preferences, or vault-wide instructions that should always apply.",
        placeholder: "game/ai/global",
        reload: (plugin) => plugin.reloadGlobalPrompts?.(),
    },
    {
        key: "gmPersonalityFolder",
        name: "GM personality folder",
        desc: "Folder path where GM personality prompts are stored (default: game/ai/gm). Each markdown file becomes a selectable option in the AI chat's GM dropdown. Session defaults to 'System Default' (no personality) on new or cleared chats.",
        placeholder: "game/ai/gm",
        reload: (plugin) => plugin.reloadGmPersonalities?.(),
    },
];

export class TextMapperSettingTab extends PluginSettingTab {
    plugin: TextMapperPlugin;

    constructor(app: App, plugin: TextMapperPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    /**
     * Declarative definitions, so these settings are indexed by Obsidian's
     * settings search. Obsidian calls this once when the tab is registered
     * (for the search index) and again on every render.
     *
     * Everything is declared here rather than drawn by hand. A `render`
     * callback may only build into the `Setting` row it is handed: Obsidian
     * ends each group with `listEl.setChildrenInPlace(<registered rows>)`, so
     * anything a callback appends to the group's `listEl` is discarded as soon
     * as the group finishes rendering.
     */
    getSettingDefinitions(): SettingDefinitionItem[] {
        return [
            {
                type: "group",
                heading: "Folders",
                items: FOLDER_SETTINGS.map((s) => ({
                    name: s.name,
                    desc: s.desc,
                    control: {
                        type: "text" as const,
                        key: s.key,
                        placeholder: s.placeholder,
                    },
                })),
            },
            // Not part of the folder group — a bare top-level item, which
            // Obsidian renders in its own implicit unheaded group.
            {
                name: "Plugin version",
                desc: `Tag and Tally plugin v${this.plugin.manifest.version}`,
            },
            ...sharedCommandSettingDefinitions(),
            // update(), not display(): these sections add and remove rows,
            // which changes the shape of the definitions.
            ...textReplacementSettingDefinitions(this.plugin, () => this.update()),
            ...aiSettingDefinitions(this.plugin),
        ];
    }

    /**
     * AI settings live in `plugin.aiSettings`; everything else in
     * `plugin.settings`. The base implementation only knows about the latter.
     */
    getControlValue(key: string): unknown {
        if (isAiControlKey(key)) {
            return getAiControlValue(this.plugin, key);
        }
        if (isSharedCommandKey(key)) {
            return getSharedCommandValue(this.plugin.settings, key);
        }
        return this.plugin.settings[key as keyof TextMapperSettings];
    }

    /**
     * Route each key to its own storage and normalize on the way in.
     *
     * Deliberately never calls `super.setControlValue()`: the base
     * implementation persists with `saveData(plugin.settings)`, which would
     * drop the `ai` block and every other key data.json holds. The plugin's
     * own `saveSettings()`/`saveAiSettings()` read-merge-write instead.
     */
    async setControlValue(key: string, value: unknown): Promise<void> {
        if (isAiControlKey(key)) {
            await setAiControlValue(this.plugin, key, value);
            return;
        }

        if (isSharedCommandKey(key)) {
            setSharedCommandValue(this.plugin.settings, key, value === true);
            await this.plugin.saveSettings();
            return;
        }

        const folder = FOLDER_SETTINGS.find((s) => s.key === key);
        if (folder) {
            // These are all text controls, so a non-string here means a wiring
            // mistake rather than user input; String() on an object would silently
            // persist "[object Object]" as a folder path.
            const raw = typeof value === "string" ? value : "";
            const normalized = raw.trim().replace(/^\/+|\/+$/g, "");
            (this.plugin.settings[folder.key] as string) = normalized;
            await this.plugin.saveSettings();
            await folder.reload?.(this.plugin);
            return;
        }

        (this.plugin.settings as unknown as Record<string, unknown>)[key] = value;
        await this.plugin.saveSettings();
    }
}
