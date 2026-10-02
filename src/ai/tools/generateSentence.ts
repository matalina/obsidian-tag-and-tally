import { coversSetting, slugify } from "@tag-and-tally/shared-ui/logic";
import { generateSentenceByType } from "../../sentences/generator";
import type { ToolModule } from "./types";

/** Older sentence names that differ from generator names. */
const ALIASES: Record<string, string> = { "npc-character": "npc", character: "npc", wound: "wounds" };

/** The tool's older arguments, and the generator option each became. */
const LEGACY_ARGS: Record<string, string> = {
  creatureType: "creature-type",
  itemType: "item-type",
  npcOption: "type-option",
  damageType: "wound-damage",
  injuryType: "wound-injury-type",
};

function optionsFrom(args: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  if (args.options && typeof args.options === "object") {
    for (const [k, v] of Object.entries(args.options as Record<string, unknown>)) {
      if (typeof v === "string" || typeof v === "number") out[k] = String(v);
    }
  }
  for (const [arg, option] of Object.entries(LEGACY_ARGS)) {
    if (typeof args[arg] === "string" && args[arg]) out[option] = args[arg];
  }
  return out;
}

export const generateSentenceTool: ToolModule = {
  schema: {
    type: "function",
    function: {
      name: "generate_sentence",
      description:
        "Run a generator, the same as the `generate:` / `sentence:` inline syntax. Generators come from the user's game generators folder; the Tag and Tally starter set includes scene, creature, quest, npc, species, type, wounds, blood-magic-trauma, faction, location, dungeon, lair, room, armor, item, weapon, trap, consumable, resource, insight and appearance. Call list_tables with kind 'generators' for the full list. Nested table references and dice are resolved automatically.",
      parameters: {
        type: "object",
        properties: {
          type: {
            type: "string",
            description: "Generator name, e.g. 'npc', 'creature', 'blood-magic-trauma'. Older names like 'NPC/Character' also work.",
          },
          setting: {
            type: "string",
            description: "Optional setting (e.g. 'fantasy', 'modern'). Defaults to the user's default setting.",
          },
          theme: {
            type: "string",
            description: "Older name for setting.",
          },
          options: {
            type: "object",
            description:
              "Optional values to fix instead of rolling, keyed by the table the generator reuses, e.g. {\"creature-type\": \"Undead\"} for creature, {\"type-option\": \"Criminal\"} for npc, {\"wound-damage\": \"Fire\", \"wound-injury-type\": \"Strain\"} for wounds.",
            additionalProperties: { type: "string" },
          },
          creatureType: { type: "string", description: "Older form of options['creature-type']." },
          itemType: { type: "string", description: "Older form of options['item-type']." },
          npcOption: { type: "string", description: "Older form of options['type-option'] (class, profession or criminal)." },
          damageType: { type: "string", description: "Older form of options['wound-damage']." },
          injuryType: { type: "string", description: "Older form of options['wound-injury-type']." },
          useFantasySpecies: {
            type: "boolean",
            description: "Modern and monster-hunter NPCs only, while those settings use the bundled sentences.",
          },
        },
        required: ["type"],
      },
    },
  },
  async handler(args, ctx) {
    const type = typeof args.type === "string" ? args.type.trim() : "";
    if (!type) return "Error: missing generator name.";
    const { content } = ctx.plugin;
    const rawSetting = [args.setting, args.theme].find((v) => typeof v === "string" && v.trim()) as string | undefined;
    const setting = rawSetting?.trim() || content.defaultSetting();
    const options = optionsFrom(args);

    const name = ALIASES[slugify(type)] ?? slugify(type);
    if (content.registry.getGenerator(name, setting) && coversSetting(content, setting)) {
      const r = content.engine.generate(name, { setting, params: options });
      return r.warnings.length ? `${r.text}\n\n(Problems: ${r.warnings.join("; ")})` : r.text;
    }

    // The bundled sentence code: settings the vault has no content for, or older names.
    const sentence = generateSentenceByType(type, {
      theme: setting,
      npcOption: options["type-option"]?.toLowerCase(),
      creatureType: options["creature-type"],
      itemType: options["item-type"],
      damageType: options["wound-damage"],
      injuryType: options["wound-injury-type"],
      useFantasySpecies: typeof args.useFantasySpecies === "boolean" ? args.useFantasySpecies : undefined,
    });
    if (sentence) return sentence;
    const names = content.registry.list("generator", setting).map((g) => g.name);
    return `Error: no generator named "${type}". Available: ${names.join(", ") || "none — the generators folder is empty"}.`;
  },
};
