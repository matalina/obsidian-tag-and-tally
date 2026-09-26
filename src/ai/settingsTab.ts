import type { Setting, SettingDefinitionItem } from "obsidian";
import type TextMapperPlugin from "../main";
import { DEFAULT_AI_SETTINGS, type AiPluginSettings } from "./settings";

/**
 * AI settings live in `plugin.aiSettings` (persisted under the `ai` key of
 * data.json), not in `plugin.settings`, so their control keys carry this prefix
 * and the settings tab routes them here instead of writing them straight to the
 * main settings object.
 */
const AI_KEY_PREFIX = "ai.";

/** Stored as a string[], edited as one entry per line in a textarea. */
const LINE_LISTS = new Set<keyof AiPluginSettings>(["allowedFolders", "allowedFiles"]);

/** Numeric, and only meaningful above zero. */
const POSITIVE_NUMBERS = new Set<keyof AiPluginSettings>([
  "maxToolOutputChars",
  "maxSearchMatches",
]);

/** Trimmed, and falls back to the packaged default when cleared. */
const TRIMMED_WITH_DEFAULT = new Set<keyof AiPluginSettings>([
  "conversationFolder",
  "summaryPromptFile",
  "evalPromptFile",
  "askPromptFile",
  "rulePromptFile",
]);

/** Trimmed, but may legitimately be left empty. */
const TRIMMED = new Set<keyof AiPluginSettings>(["lmStudioBaseUrl", "model"]);

export function isAiControlKey(key: string): boolean {
  return key.startsWith(AI_KEY_PREFIX);
}

function aiKey(key: string): keyof AiPluginSettings {
  return key.slice(AI_KEY_PREFIX.length) as keyof AiPluginSettings;
}

export function getAiControlValue(
  plugin: TextMapperPlugin,
  key: string,
): unknown {
  const k = aiKey(key);
  if (LINE_LISTS.has(k)) {
    return (plugin.aiSettings[k] as string[]).join("\n");
  }
  return plugin.aiSettings[k];
}

export async function setAiControlValue(
  plugin: TextMapperPlugin,
  key: string,
  value: unknown,
): Promise<void> {
  const k = aiKey(key);
  const ai = plugin.aiSettings;

  if (LINE_LISTS.has(k)) {
    (ai[k] as string[]) = (typeof value === "string" ? value : "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (POSITIVE_NUMBERS.has(k)) {
    // The number control's `min` already rejects these inline; this keeps a
    // bad value from being persisted if it ever arrives another way.
    const n =
      typeof value === "number"
        ? value
        : typeof value === "string"
          ? Number.parseInt(value, 10)
          : Number.NaN;
    if (Number.isNaN(n) || n <= 0) return;
    (ai[k] as number) = n;
  } else if (TRIMMED_WITH_DEFAULT.has(k)) {
    const trimmed = (typeof value === "string" ? value : "").trim();
    (ai[k] as string) = trimmed || (DEFAULT_AI_SETTINGS[k] as string);
  } else if (TRIMMED.has(k)) {
    (ai[k] as string) = (typeof value === "string" ? value : "").trim();
  } else {
    (ai[k] as string) = typeof value === "string" ? value : "";
  }

  await plugin.saveAiSettings();
}

/**
 * Declarative definitions for the AI section of the settings tab.
 *
 * These live under the same "Tag and Tally" pane as the rest of the plugin's
 * settings: the manifest name is shared across a plugin's tabs, so two tabs
 * would both display as "Tag and Tally" — merge them into one instead.
 *
 * The access-mode dropdown drives the `visible` predicates on the allowed
 * folders/files inputs. No manual re-render is needed: Obsidian calls
 * `refreshDomState()` after every control change, which re-evaluates them.
 */
export function aiSettingDefinitions(
  plugin: TextMapperPlugin,
): SettingDefinitionItem[] {
  return [
    {
      type: "group",
      heading: "Tag and Tally AI",
      items: [
        {
          name: "LM Studio connection",
          desc: "Connect to a local LM Studio server (OpenAI-compatible API). Requests use Node networking (desktop), so LM Studio does not need CORS enabled.",
        },
        {
          name: "LM Studio base URL",
          desc: "Must include /v1, e.g. http://127.0.0.1:1234/v1",
          control: {
            type: "text",
            key: "ai.lmStudioBaseUrl",
            placeholder: "http://127.0.0.1:1234/v1",
          },
        },
        {
          name: "Model",
          desc: "Exact model id as shown in LM Studio (load the model there first).",
          control: { type: "text", key: "ai.model" },
        },
        {
          name: "API key (optional)",
          desc: "LM Studio often accepts any non-empty key or none; leave blank if not required.",
          // Rendered by hand because there is no password control type and the
          // key should not sit on screen in plain text. Builds into the row it
          // is given, which survives the group's setChildrenInPlace pass.
          render: (setting: Setting) => {
            setting.addText((text) => {
              text.inputEl.type = "password";
              text.setValue(plugin.aiSettings.apiKey).onChange((v) => {
                plugin.aiSettings.apiKey = v;
                plugin.saveAiSettings().catch((err: unknown) => {
                  console.error(err);
                });
              });
            });
          },
        },
        {
          name: "Access mode",
          desc: "What vault paths tools may read, write, and search.",
          control: {
            type: "dropdown",
            key: "ai.accessMode",
            options: {
              whole_vault: "Whole vault",
              folders: "Specific folders only",
              files: "Specific files only",
            },
          },
        },
        {
          name: "Allowed folders",
          desc: "One vault-relative folder per line, e.g. Rules or GM/Secrets",
          visible: () => plugin.aiSettings.accessMode === "folders",
          control: { type: "textarea", key: "ai.allowedFolders", rows: 6 },
        },
        {
          name: "Allowed files",
          desc: "One vault-relative path per line",
          visible: () => plugin.aiSettings.accessMode === "files",
          control: { type: "textarea", key: "ai.allowedFiles", rows: 8 },
        },
        {
          name: "Conversation folder",
          desc: "Saved chat logs go here. This folder is always readable/writable by tools for logs and when you ask about past chats.",
          control: { type: "text", key: "ai.conversationFolder" },
        },
        {
          name: "Max chars per read_file result",
          control: { type: "number", key: "ai.maxToolOutputChars", min: 1 },
        },
        {
          name: "Max search matches",
          control: { type: "number", key: "ai.maxSearchMatches", min: 1 },
        },
      ],
    },
    {
      type: "group",
      heading: "Inline AI commands",
      items: [
        {
          name: "How inline commands build their prompt",
          desc: "The inline `ai:*` commands always send a built-in base prompt (marker location, resolution-block format, character-context awareness, etc.). The files below supply the user-style portion (length, tone, output format) appended after the base. Files are looked up in the system prompt folder (default: _system/prompts); if a file isn't found, a built-in default user-style prompt is used.",
        },
        {
          name: "Summary prompt filename",
          desc: "Filename (without .md) inside the system prompt folder (default: _system/prompts) supplying the user-style portion of `ai:summary` (appended to the built-in base).",
          control: {
            type: "text",
            key: "ai.summaryPromptFile",
            placeholder: "summary",
          },
        },
        {
          name: "Eval prompt filename",
          desc: "Filename (without .md) inside the system prompt folder (default: _system/prompts) supplying the user-style portion of `ai:eval` (appended to the built-in base).",
          control: { type: "text", key: "ai.evalPromptFile", placeholder: "eval" },
        },
        {
          name: "Ask prompt filename",
          desc: "Filename (without .md) inside the system prompt folder supplying the user-style portion of `ai:ask`. The question is the paragraph immediately above the marker; the rest of the note is sent as context.",
          control: { type: "text", key: "ai.askPromptFile", placeholder: "ask" },
        },
        {
          name: "Rule prompt filename",
          desc: "Filename (without .md) inside the system prompt folder supplying the user-style portion of `ai:rule`. The question is the paragraph immediately above the marker; the bundled Tag & Tally rulebook is sent as context (the rest of the note is NOT sent).",
          control: { type: "text", key: "ai.rulePromptFile", placeholder: "rule" },
        },
      ],
    },
  ];
}
