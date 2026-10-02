import type { ContentKind } from "@tag-and-tally/shared-ui/logic";
import { getTableStore } from "../../tables/store";
import type { ToolContext, ToolModule } from "./types";

const MAX_NAMES = 300;

type Kind = "tables" | "generators" | "resolutions" | "bundled" | "all";
const KIND_TO_CONTENT: Record<Exclude<Kind, "bundled" | "all">, ContentKind> = {
  tables: "table",
  generators: "generator",
  resolutions: "resolution",
};

/** Names grouped by the note they are defined in, optionally only notes whose path contains `source`. */
function renderVault(ctx: ToolContext, kind: keyof typeof KIND_TO_CONTENT, source?: string): string {
  const { content } = ctx.plugin;
  const entries = content.registry
    .list(KIND_TO_CONTENT[kind], content.defaultSetting())
    .filter((e) => !source || e.source.toLowerCase().includes(source.toLowerCase()));
  if (entries.length === 0) {
    return source ? `No ${kind} in notes matching "${source}".` : `No ${kind} in the vault.`;
  }
  const bySource = new Map<string, string[]>();
  for (const e of entries) bySource.set(e.source, [...(bySource.get(e.source) ?? []), e.name]);
  return capped(`# ${kind}`, [...bySource].sort(([a], [b]) => a.localeCompare(b)));
}

/** The bundled tables, which answer names the vault lacks (older notes, the Travel tab). */
function renderBundled(source?: string): string {
  const groups = getTableStore()
    .getTablesBySource()
    .filter((g) => !source || g.source === source)
    .map((g): [string, string[]] => [g.source, [...g.tableNames].sort()]);
  if (groups.length === 0) return source ? `No bundled source named "${source}".` : "No bundled tables loaded.";
  return capped("# bundled tables", groups);
}

function capped(title: string, groups: [string, string[]][]): string {
  const lines = [title];
  let total = 0;
  for (const [source, names] of groups) {
    lines.push(`## ${source}`);
    for (const n of names) {
      if (total >= MAX_NAMES) {
        lines.push(`... (truncated at ${MAX_NAMES} names; call again with a 'source' to narrow down)`);
        return lines.join("\n");
      }
      lines.push(n);
      total++;
    }
  }
  return lines.join("\n");
}

export const listTablesTool: ToolModule = {
  schema: {
    type: "function",
    function: {
      name: "list_tables",
      description:
        "List the names you can use with pick_from_table, generate_sentence and run_resolution, so you don't have to guess. Tables, generators and resolutions come from the user's game folders, grouped by the note they are defined in. 'bundled' lists the older built-in table names, which pick_from_table also accepts.",
      parameters: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: ["tables", "generators", "resolutions", "bundled", "all"],
            description: "Which names to list. Defaults to 'all' (tables, generators and resolutions).",
          },
          source: {
            type: "string",
            description: "Optional filter: only notes whose path contains this text, e.g. 'creature' or 'fantasy'.",
          },
        },
      },
    },
  },
  async handler(args, ctx) {
    const kind: Kind =
      typeof args.kind === "string" && ["tables", "generators", "resolutions", "bundled", "all"].includes(args.kind)
        ? (args.kind as Kind)
        : "all";
    const source = typeof args.source === "string" && args.source.trim() ? args.source.trim() : undefined;
    if (kind === "bundled") return renderBundled(source);
    if (kind !== "all") return renderVault(ctx, kind, source);
    return (["tables", "generators", "resolutions"] as const).map((k) => renderVault(ctx, k, source)).join("\n\n");
  },
};
