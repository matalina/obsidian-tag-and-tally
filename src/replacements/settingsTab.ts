import type { Setting, SettingDefinitionItem, SettingGroupItem } from "obsidian";
import type TextMapperPlugin from "../main";

/**
 * Declarative definitions for the text-replacement section of the settings tab.
 *
 * `refresh` must call `update()` on the tab rather than re-rendering by hand:
 * adding or deleting a rule changes the shape of the definition list, and
 * `update()` is what re-reads it.
 *
 * The per-rule rows go through `render` because one rule is two text fields in
 * a single row, which the one-control-per-definition model cannot express.
 * They build into the `Setting` they are handed and never into the group's
 * `listEl` — Obsidian finishes each group by calling
 * `listEl.setChildrenInPlace(<the registered definition rows>)`, so anything a
 * render callback appends to `listEl` is dropped the moment it is created.
 */
export function textReplacementSettingDefinitions(
  plugin: TextMapperPlugin,
  refresh: () => void,
): SettingDefinitionItem[] {
  const save = (after?: () => void) => {
    plugin
      .saveSettings()
      .then(() => after?.())
      .catch((err: unknown) => {
        console.error(err);
      });
  };

  return [
    {
      type: "group",
      heading: "Text replacements",
      items: [
        {
          name: "Enable text replacements",
          desc: "Master switch — when off, the command does nothing even if rules are configured.",
          control: { type: "toggle", key: "textReplacementsEnabled" },
        },
        {
          name: "How replacements are applied",
          desc: "Rules replace character combinations at the cursor when you invoke the 'Apply text replacement at cursor' command. Assign it a hotkey in Settings → Hotkeys. Press Backspace immediately after a replacement to restore the original characters.",
        },
      ],
    },
    {
      type: "list",
      heading: "Replacement rules",
      emptyState: "No replacement rules yet.",
      addItem: {
        name: "Add replacement",
        action: () => {
          plugin.settings.textReplacements.push({ trigger: "", replacement: "" });
          save(refresh);
        },
      },
      onDelete: (index: number) => {
        plugin.settings.textReplacements.splice(index, 1);
        save(refresh);
      },
      items: plugin.settings.textReplacements.map(
        (row): SettingGroupItem => ({
          // An empty name keeps the row a bare pair of inputs, as it was before.
          // `render` is what carries it past Obsidian's definition filter, which
          // drops items with no name, control, action, or render.
          name: "",
          searchable: false,
          render: (setting: Setting) => {
            setting.controlEl.setCssStyles({ gap: "var(--size-2-2)" });
            setting
              .addText((t) =>
                t
                  .setPlaceholder("Trigger")
                  .setValue(row.trigger)
                  .onChange((v) => {
                    row.trigger = v;
                    save();
                  }),
              )
              .addText((t) =>
                t
                  .setPlaceholder("Replacement")
                  .setValue(row.replacement)
                  .onChange((v) => {
                    row.replacement = v;
                    save();
                  }),
              );
          },
        }),
      ),
    },
  ];
}
