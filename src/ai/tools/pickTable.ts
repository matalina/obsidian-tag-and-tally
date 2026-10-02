import { getTableStore } from "../../tables/store";
import type { ToolModule } from "./types";

function normalizeName(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, "-");
}

function stringParams(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" || typeof v === "number") out[k] = String(v);
  }
  return out;
}

export const pickTableTool: ToolModule = {
  schema: {
    type: "function",
    function: {
      name: "pick_from_table",
      description:
        "Roll on a table, the same as the `pick:table-name` inline syntax. Tables come from the user's game tables folder (the Tag and Tally starter set plus anything they added), falling back to the bundled Tag and Tally tables for older names. Returns the roll and the result with nested table references and dice already resolved. Call list_tables first if you are unsure of a name.",
      parameters: {
        type: "object",
        properties: {
          table: {
            type: "string",
            description: "Table name, e.g. 'scene-type', 'creature descriptor', 'quest-type'.",
          },
          setting: {
            type: "string",
            description: "Optional setting (e.g. 'fantasy'). Defaults to the user's default setting.",
          },
          options: {
            type: "object",
            description:
              "Optional values the table's references reuse, e.g. {\"creature-type\": \"Undead\"}.",
            additionalProperties: { type: "string" },
          },
        },
        required: ["table"],
      },
    },
  },
  async handler(args, ctx) {
    const raw = typeof args.table === "string" ? args.table.trim() : "";
    if (!raw) return "Error: missing table name.";
    const { content } = ctx.plugin;
    const setting = typeof args.setting === "string" && args.setting.trim() ? args.setting.trim() : content.defaultSetting();
    const fromVault = content.engine.rollTable(raw, { setting, params: stringParams(args.options) });
    if (fromVault) {
      return `${raw} [${fromVault.output}]: ${fromVault.text}`;
    }
    const store = getTableStore();
    const normalized = normalizeName(raw);
    if (store.hasTable(normalized)) {
      const result = store.random(normalized);
      return `${raw} [${result.roll.notation} = ${result.roll.total}]: ${result.result}`;
    }
    return `Error: no table named "${raw}". Call list_tables to see the available names.`;
  },
};
