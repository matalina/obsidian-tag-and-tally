/**
 * Crafting calculator logic: mundane item costs (Matter / Edible / Reagent)
 * and Essence costs for binding a spell into an item.
 * Mirrors docs/guides/crafting-with-*.md.
 */

export type CraftingResource = "Matter" | "Edible" | "Reagent";

export interface MundaneItem {
  name: string;
  category: string;
  resource: CraftingResource;
  cost: number;
}

const item = (category: string, resource: CraftingResource) => (name: string, cost: number): MundaneItem => ({
  name,
  category,
  resource,
  cost,
});

const weapon = item("Weapons", "Matter");
const armor = item("Armor", "Matter");
const shield = item("Shields", "Matter");
const accessory = item("Accessories", "Matter");
const ration = item("Rations", "Edible");
const reagent = item("Reagent Items", "Reagent");

export const MUNDANE_ITEMS: MundaneItem[] = [
  weapon("Dagger", 1),
  weapon("Wand", 1),
  weapon("Sword", 2),
  weapon("Axe", 2),
  weapon("Mace", 2),
  weapon("Flail", 2),
  weapon("Morningstar", 2),
  weapon("Staff", 2),
  weapon("Spear", 3),
  weapon("Warhammer", 3),
  weapon("Greatsword", 3),
  weapon("Halberd", 4),
  weapon("Bow", 2),
  weapon("Crossbow", 3),

  armor("Light Armor", 2),
  armor("Medium Armor", 4),
  armor("Heavy Armor", 6),

  shield("Buckler", 1),
  shield("Round Shield", 2),
  shield("Kite Shield", 2),
  shield("Tower Shield", 3),

  accessory("Hat", 1),
  accessory("Helmet", 2),
  accessory("Goggles", 1),
  accessory("Mask", 1),
  accessory("Necklace", 1),
  accessory("Scarf", 1),
  accessory("Cloak", 2),
  accessory("Mantle", 3),
  accessory("Bracers", 1),
  accessory("Gloves", 1),
  accessory("Gauntlets", 2),
  accessory("Ring", 1),
  accessory("Belt", 1),
  accessory("Boots", 2),
  accessory("Soft Shoes", 1),
  accessory("Trinket", 1),

  ration("Single Meal", 1),
  ration("Day Ration", 3),
  ration("Shared Meal", 2),
  ration("Group Meal", 3),
  ration("Feast", 4),

  reagent("Potion", 1),
  reagent("Tincture", 3),
  reagent("Salve", 2),
  reagent("Bandages", 1),
  reagent("Poison", 1),
  reagent("Oil & Coating", 1),
  reagent("Throwable", 1),
  reagent("Dye", 1),
  reagent("Writing Ink", 1),
  reagent("Tattoo Ink", 2),
];

export function getMundaneItems(): MundaneItem[] {
  return MUNDANE_ITEMS.slice();
}

export function getMundaneCategories(): string[] {
  return [...new Set(MUNDANE_ITEMS.map((i) => i.category))];
}

export function findMundaneItem(name: string): MundaneItem | undefined {
  return MUNDANE_ITEMS.find((i) => i.name === name);
}

export interface EssenceCost {
  aspect: string;
  amount: number;
}

/**
 * Essence needed to bind a spell of `level` using `aspects`.
 * One Aspect: Essence equal to the level.
 * Two or three Aspects: ceil(level / number of Aspects) + 1 of each.
 */
export function essenceCost(level: number, aspects: string[]): EssenceCost[] {
  const unique = [...new Set(aspects.filter(Boolean))];
  if (unique.length === 0 || level <= 0) return [];
  if (unique.length === 1) return [{ aspect: unique[0], amount: level }];
  const each = Math.ceil(level / unique.length) + 1;
  return unique.map((aspect) => ({ aspect, amount: each }));
}

export const MAX_ITEM_LEVEL = 10;

/** Mundane items are always crafted at Level 1. */
export const MUNDANE_ITEM_LEVEL = 1;

/** DC for crafting any mundane item (Challenging); tags ease it. */
export const MUNDANE_CRAFTING_DC = 15;

/**
 * Steps a crafting roll is eased when Tech Reach is above the level of the item being made.
 * The reverse of the Reach hinder table: 1-3 above → 1, 4-6 → 2, 7-9 → 3. At or below → 0.
 */
export function techReachEase(techReach: number, itemLevel: number): number {
  const diff = Math.floor(techReach) - Math.floor(itemLevel);
  if (!Number.isFinite(diff) || diff <= 0) return 0;
  return Math.min(3, Math.ceil(diff / 3));
}

/** Mundane crafting DC after Tech Reach easing (each step eases 1 level = 3 DC). */
export function mundaneCraftingDc(techReach: number): number {
  return Math.max(0, MUNDANE_CRAFTING_DC - techReachEase(techReach, MUNDANE_ITEM_LEVEL) * 3);
}

/** DC for binding a spell: the spell's final level × 3. */
export function augmentationDc(spellLevel: number): number {
  return Math.max(0, spellLevel) * 3;
}

/** Item level after binding a spell: current level + spell level, capped at 10. */
export function enchantedItemLevel(currentLevel: number, spellLevel: number): number {
  return Math.min(MAX_ITEM_LEVEL, Math.max(0, currentLevel) + Math.max(0, spellLevel));
}

export interface Rarity {
  name: "Common" | "Uncommon" | "Rare" | "Epic" | "Legendary";
  color: "white" | "green" | "blue" | "purple" | "orange";
}

/**
 * Rarity needs both enough bound spells AND enough item level.
 * Common 0/1, Uncommon 1+/2+, Rare 2+/4+, Epic 3+/7+, Legendary 4+/9+.
 */
const RARITY_TIERS: Array<Rarity & { spells: number; level: number }> = [
  { name: "Legendary", color: "orange", spells: 4, level: 9 },
  { name: "Epic", color: "purple", spells: 3, level: 7 },
  { name: "Rare", color: "blue", spells: 2, level: 4 },
  { name: "Uncommon", color: "green", spells: 1, level: 2 },
];

export function rarityFor(level: number, spellsBound: number): Rarity {
  const tier = RARITY_TIERS.find((t) => spellsBound >= t.spells && level >= t.level);
  return tier ? { name: tier.name, color: tier.color } : { name: "Common", color: "white" };
}
