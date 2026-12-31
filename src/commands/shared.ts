import type { SettingDefinitionItem } from "obsidian";

/**
 * Inline commands that another plugin also answers. Each gets its own toggle in
 * settings; while one is off, Tag and Tally leaves that code alone in both
 * Reading view and Live Preview so the other plugin can handle it.
 *
 * To add another, add an entry here. `verb` is the first word inside the
 * backticks (`random`, `resolve`, `dice`, …); nothing else needs changing.
 */
export const SHARED_COMMANDS: readonly { verb: string; desc: string }[] = [
  {
    verb: "pick",
    desc: "Rolls on a table and writes the result into the note. Turn this off if you use the Resolution and Random Tables plugin, which has its own `pick:`.",
  },
];

/** Settings-control key prefix; the rest of the key is the verb. */
const KEY_PREFIX = "sharedCommand:";

interface CommandSettings {
  disabledCommands: string[];
}

/** Whether this inline code (with or without its backticks) is a command the user has turned off. */
export function isCommandOff(settings: CommandSettings, code: string): boolean {
  const verb = code.match(/^\s*`?\s*([a-z][\w-]*)/)?.[1];
  return (
    verb !== undefined &&
    settings.disabledCommands.includes(verb) &&
    SHARED_COMMANDS.some((c) => c.verb === verb)
  );
}

export function sharedCommandSettingDefinitions(): SettingDefinitionItem[] {
  return [
    {
      type: "group",
      heading: "Commands shared with other plugins",
      items: SHARED_COMMANDS.map((c) => ({
        name: `Use Tag and Tally's \`${c.verb}:\``,
        desc: c.desc,
        control: { type: "toggle" as const, key: KEY_PREFIX + c.verb },
      })),
    },
  ];
}

export function isSharedCommandKey(key: string): boolean {
  return key.startsWith(KEY_PREFIX);
}

export function getSharedCommandValue(settings: CommandSettings, key: string): boolean {
  return !settings.disabledCommands.includes(key.slice(KEY_PREFIX.length));
}

export function setSharedCommandValue(settings: CommandSettings, key: string, on: boolean): void {
  const verb = key.slice(KEY_PREFIX.length);
  const others = settings.disabledCommands.filter((v) => v !== verb);
  settings.disabledCommands = on ? others : [...others, verb];
}
