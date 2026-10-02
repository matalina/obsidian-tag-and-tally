import {
  coversSetting,
  keywordsFrom,
  resolutionEffectFrom,
  resolutionTypesFrom,
  slugify,
} from "@tag-and-tally/shared-ui/logic";
import { getVaultContent } from "./vault-content";

/**
 * What the inline verbs produce from vault content. Each returns null when the
 * vault has nothing by that name, so callers fall back to the bundled tables and
 * sentence code — older notes (`pick: fantasy-districts`) and vaults without the
 * starter set keep working until the bundled data is removed.
 */

export interface InlineCall {
  name: string;
  params: Record<string, string>;
}

/**
 * `creature type setting=modern creature-type="Ooze/Slime"` → name "creature type"
 * plus params. Words without `=` make up the name.
 */
export function parseInlineCall(inner: string): InlineCall {
  const params: Record<string, string> = {};
  const words: string[] = [];
  const tokenRe = /([\w-]+)=(?:"([^"]*)"|'([^']*)'|(\S+))|(\S+)/g;
  for (const m of inner.trim().matchAll(tokenRe)) {
    if (m[1]) params[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
    else words.push(m[5]);
  }
  return { name: words.join(" "), params };
}

function settingFor(params: Record<string, string>, sourcePath?: string): string | undefined {
  return params.setting || getVaultContent()?.settingFor(sourcePath);
}

/** One table roll: result text plus the roll shown after it. */
export function vaultRoll(
  name: string,
  sourcePath?: string,
  params: Record<string, string> = {},
): { result: string; output: string } | null {
  const content = getVaultContent();
  if (!content) return null;
  const r = content.engine.rollTable(name, { setting: settingFor(params, sourcePath), params });
  if (!r) return null;
  return { result: r.text, output: r.output };
}

/** `random: name setting=modern` → one roll, parsing params from the text. */
export function vaultRollInline(inner: string, sourcePath?: string): { result: string; output: string } | null {
  const { name, params } = parseInlineCall(inner);
  return vaultRoll(name, sourcePath, params);
}

/** `pick: name …` → "result ← _(1d6: [4] = 4)_", or a generator's text if that is what the name is. */
export function vaultPick(inner: string, sourcePath?: string): string | null {
  const { name, params } = parseInlineCall(inner);
  const roll = vaultRoll(name, sourcePath, params);
  if (roll) return `${roll.result} ← _(${roll.output})_`;
  return vaultGenerate(name, params, sourcePath);
}

/** Old sentence names that differ from the generator names. */
const GENERATOR_ALIASES: Record<string, string> = {
  wound: "wounds",
  character: "npc",
  "npc-character": "npc",
};

/** A generator's text, with `[` escaped so tags are not read as links. */
export function vaultGenerate(
  name: string,
  params: Record<string, string>,
  sourcePath?: string,
): string | null {
  const content = getVaultContent();
  if (!content) return null;
  const slug = slugify(name);
  const target = GENERATOR_ALIASES[slug] ?? slug;
  const setting = settingFor(params, sourcePath);
  if (!content.registry.getGenerator(target, setting)) return null;
  // A built-in setting the vault has no content for yet (modern, monster-hunter)
  // would render as [missing: …]; the bundled sentence code still covers it.
  if (!coversSetting(content, setting)) return null;
  const r = content.engine.generate(target, { setting, params });
  if (r.warnings.length) console.warn(`Tag and Tally: generate ${target}:`, r.warnings);
  return escapeOpeningBrackets(r.text);
}

/**
 * `sentence: npc`, `sentence: npc: modern` (old form, setting after a colon) and
 * `generate: npc setting=modern type-option=class`.
 */
export function vaultGenerateInline(inner: string, sourcePath?: string): string | null {
  const oldForm = inner.trim().match(/^([\w-]+)\s*:\s*([\w-]+)$/);
  if (oldForm) return vaultGenerate(oldForm[1], { setting: oldForm[2] }, sourcePath);
  const { name, params } = parseInlineCall(inner);
  return vaultGenerate(name, params, sourcePath);
}

/**
 * The effect text for a resolution roll from the vault's resolutions, or
 * undefined to let the bundled table answer.
 */
export function vaultResolutionEffect(type: string, roll: number, dc: number, sourcePath?: string): string | undefined {
  const content = getVaultContent();
  return content ? resolutionEffectFrom(content, type, roll, dc, content.settingFor(sourcePath)) : undefined;
}

/** Three distinct keywords from the vault's `keyword` table, or undefined to use the bundled list. */
export function vaultKeywords(count = 3): string[] | undefined {
  const content = getVaultContent();
  return content ? keywordsFrom(content, count) : undefined;
}

/** Resolution types defined in the vault, as `resolve:` spells them ("combat strike"). */
export function vaultResolutionTypes(): string[] {
  const content = getVaultContent();
  return content ? resolutionTypesFrom(content).map((t) => t.id) : [];
}

export function escapeOpeningBrackets(text: string): string {
  return text.replace(/(?<!\\)\[/g, "\\[");
}
