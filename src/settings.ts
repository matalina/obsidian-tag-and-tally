import { App, PluginSettingTab, type SettingDefinitionItem } from "obsidian";
import type TextMapperPlugin from "./main";
import { renderAiSettings } from "./ai/settingsTab";
import { renderTextReplacementSettings } from "./replacements/settingsTab";

export interface TextReplacement {
    trigger: string;
    replacement: string;
}

export interface TextMapperSettings {
    saveLocation: string;
    customTablesFolder: string;
    systemPromptFolder: string;
    gmPersonalityFolder: string;
    globalPromptFolder: string;
    factionOverlaysVisible: boolean;
    textReplacementsEnabled: boolean;
    textReplacements: TextReplacement[];
}

export const DEFAULT_SETTINGS: TextMapperSettings = {
    saveLocation: "_saved-maps",
    customTablesFolder: "_tables",
    systemPromptFolder: "_system/prompts",
    gmPersonalityFolder: "_system/gm",
    globalPromptFolder: "_system/global",
    factionOverlaysVisible: true,
    textReplacementsEnabled: true,
    textReplacements: [],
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
        key: "saveLocation",
        name: "Save location",
        desc: "Folder path where PNG exports will be saved (default: _saved-maps). Use an empty string to save in the same folder as the current note.",
        placeholder: "_saved-maps",
    },
    {
        key: "customTablesFolder",
        name: "Custom tables folder",
        desc: "Folder path where custom table markdown files are stored (default: _tables). Tables should be defined with '## table name' followed by a markdown table.",
        placeholder: "_tables",
        reload: (plugin) => plugin.reloadCustomTables?.(),
    },
    {
        key: "systemPromptFolder",
        name: "System prompt folder",
        desc: "Folder path where slash-command system prompts are stored (default: _system/prompts). Each markdown file is invokable as /<filename> at the start of a chat message; optional frontmatter 'name' and 'triggers' give it a display label and aliases.",
        placeholder: "_system/prompts",
        reload: (plugin) => plugin.reloadSystemPrompts?.(),
    },
    {
        key: "globalPromptFolder",
        name: "Global prompt folder",
        desc: "Folder path where always-on system prompts are stored (default: _system/global). Every markdown file in this folder is appended to the system prompt on every chat turn, after the selected GM personality. Use this for behavior rules, formatting preferences, or vault-wide instructions that should always apply.",
        placeholder: "_system/global",
        reload: (plugin) => plugin.reloadGlobalPrompts?.(),
    },
    {
        key: "gmPersonalityFolder",
        name: "GM personality folder",
        desc: "Folder path where GM personality prompts are stored (default: _system/gm). Each markdown file becomes a selectable option in the AI chat's GM dropdown. Session defaults to 'System Default' (no personality) on new or cleared chats.",
        placeholder: "_system/gm",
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
     * The text-replacement and AI sections stay imperative: both render a
     * variable number of rows with add/remove affordances, which the control
     * types do not model. They go through `render`, which hands back the
     * group's own list element so they build into the right place.
     */
    getSettingDefinitions(): SettingDefinitionItem[] {
        return [
            {
                type: "group",
                heading: "Text Mapper",
                items: [
                    ...FOLDER_SETTINGS.map((s) => ({
                        name: s.name,
                        desc: s.desc,
                        control: {
                            type: "text" as const,
                            key: s.key,
                            placeholder: s.placeholder,
                        },
                    })),
                    {
                        name: "Plugin version",
                        desc: `Tag and Tally plugin v${this.plugin.manifest.version}`,
                    },
                ],
            },
            {
                name: "Text replacements",
                searchable: false,
                render: (_setting, group) => {
                    // update(), not display(): these sections add and remove
                    // rows, which changes the shape of the definitions. display()
                    // is also deprecated as of 1.13 and is never called while
                    // getSettingDefinitions() returns anything.
                    renderTextReplacementSettings(group.listEl, this.plugin, () =>
                        this.update(),
                    );
                },
            },
            {
                name: "AI",
                searchable: false,
                render: (_setting, group) => {
                    renderAiSettings(group.listEl, this.plugin, () => this.update());
                },
            },
        ];
    }

    /**
     * Normalize folder paths and refresh whatever reads them.
     *
     * The default implementation just writes the key straight to
     * plugin.settings; these paths need leading/trailing slashes stripped
     * first, and several have a loader that must re-run afterwards.
     */
    async setControlValue(key: string, value: unknown): Promise<void> {
        const folder = FOLDER_SETTINGS.find((s) => s.key === key);
        if (!folder) {
            await super.setControlValue(key, value);
            return;
        }

        // These are all text controls, so a non-string here means a wiring
        // mistake rather than user input; String() on an object would silently
        // persist "[object Object]" as a folder path.
        const raw = typeof value === "string" ? value : "";
        const normalized = raw.trim().replace(/^\/+|\/+$/g, "");
        (this.plugin.settings[folder.key] as string) = normalized;
        await this.plugin.saveSettings();
        await folder.reload?.(this.plugin);
    }
}
