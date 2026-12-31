<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted } from "vue";
import {
  getBases,
  getAspects,
  getTypes,
  getEffectScopes,
  getBasePoints,
  getAspectPoints,
  getTypePoints,
  getAdditionalAxisCost,
  totalPoints,
  pointsToLevel,
  finalLevel,
} from "@shared-ui/spell-calc";
import {
  getMundaneItems,
  findMundaneItem,
  essenceCost,
  enchantedItemLevel,
  augmentationDc,
  rarityFor,
  MAX_ITEM_LEVEL,
  MUNDANE_ITEM_LEVEL,
  MUNDANE_CRAFTING_DC,
  techReachEase,
  mundaneCraftingDc,
  type MundaneItem,
} from "@shared-ui/crafting-calc";
import ResultBox from "./ResultBox.vue";
import TagTallyIcon from "./TagTallyIcon.vue";

const AUGMENT = "__augment__";

const items = ref<MundaneItem[]>([]);
const bases = ref<string[]>([]);
const aspects = ref<string[]>([]);
const types = ref<string[]>([]);
const effectScopes = ref<Array<{ value: string; label: string; pm: number }>>([]);
const basePoints = ref<Record<string, number>>({});
const aspectPoints = ref<Record<string, number>>({});
const typePoints = ref<Record<string, number>>({});

const selectedItem = ref("");
const itemLevel = ref(1);
const existingSpells = ref(0);
const techReach = ref(0);
const selectedBase = ref("");
const selectedAspect = ref("");
const selectedType = ref("");
const selectedScope = ref("");
const additionalAxesList = ref<string[]>([]);
const addAxisRevealed = ref(false);
const addAxisSelectValue = ref("");
const addAxisSelectRef = ref<HTMLSelectElement | null>(null);

onMounted(() => {
  items.value = getMundaneItems();
  bases.value = getBases();
  aspects.value = getAspects();
  types.value = getTypes();
  effectScopes.value = getEffectScopes();
  basePoints.value = getBasePoints();
  aspectPoints.value = getAspectPoints();
  typePoints.value = getTypePoints();
  if (items.value.length) selectedItem.value = items.value[0].name;
  if (bases.value.length) selectedBase.value = bases.value[0];
  if (aspects.value.length) selectedAspect.value = aspects.value[0];
  if (types.value.length) selectedType.value = types.value[0];
  if (effectScopes.value.length) selectedScope.value = effectScopes.value[0].value;
});

const isAugment = computed(() => selectedItem.value === AUGMENT);
const mundaneItem = computed(() => (isAugment.value ? undefined : findMundaneItem(selectedItem.value)));
const currentSpells = computed(() => {
  if (!isAugment.value) return 0;
  const n = Math.floor(Number(existingSpells.value));
  return Number.isFinite(n) ? Math.max(0, n) : 0;
});

const currentTechReach = computed(() => {
  const n = Math.floor(Number(techReach.value));
  return Number.isFinite(n) ? Math.min(10, Math.max(0, n)) : 0;
});

const isChaos = computed(() => selectedBase.value === "Chaos");

interface ItemOption {
  value: string;
  label: string;
  category: string;
}

const itemOptions = computed<ItemOption[]>(() => [
  { value: AUGMENT, label: "Augment (existing item)", category: "" },
  ...items.value.map((i) => ({ value: i.name, label: `${i.name} (${i.cost} ${i.resource})`, category: i.category })),
]);
const selectedItemLabel = computed(
  () => itemOptions.value.find((o) => o.value === selectedItem.value)?.label ?? ""
);

const itemListOpen = ref(false);
const itemQuery = ref("");
const activeItemIndex = ref(0);
const itemListRef = ref<HTMLElement | null>(null);
const itemInputRef = ref<HTMLInputElement | null>(null);

/** Every typed word must appear in the item's label or category, so "armor" lists all armor. */
const filteredItems = computed(() => {
  const words = itemQuery.value.toLowerCase().split(/\s+/).filter(Boolean);
  return itemOptions.value.filter((o) => {
    const text = `${o.label} ${o.category}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
});

function scrollToActiveItem() {
  nextTick(() => itemListRef.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
}

function openItemList() {
  if (itemListOpen.value) return;
  itemQuery.value = "";
  activeItemIndex.value = Math.max(0, itemOptions.value.findIndex((o) => o.value === selectedItem.value));
  itemListOpen.value = true;
  scrollToActiveItem();
}

function closeItemList() {
  itemListOpen.value = false;
}

/** Close but stay in the field, with the name selected so typing again starts a new search. */
function closeAndSelectText() {
  closeItemList();
  nextTick(() => itemInputRef.value?.select());
}

function onItemInput(e: Event) {
  itemListOpen.value = true;
  itemQuery.value = (e.target as HTMLInputElement).value;
  activeItemIndex.value = 0;
  scrollToActiveItem();
}

function moveActiveItem(step: number) {
  if (!itemListOpen.value) return openItemList();
  const last = filteredItems.value.length - 1;
  activeItemIndex.value = Math.max(0, Math.min(last, activeItemIndex.value + step));
  scrollToActiveItem();
}

function selectItem(option: ItemOption | undefined) {
  if (!option) return;
  selectedItem.value = option.value;
  closeAndSelectText();
}

function onItemEnter() {
  if (itemListOpen.value) selectItem(filteredItems.value[activeItemIndex.value]);
  else openItemList();
}

watch(selectedBase, (base, prev) => {
  if (prev === "Chaos" && base !== "Chaos") {
    additionalAxesList.value = [];
    addAxisRevealed.value = false;
    addAxisSelectValue.value = "";
  }
});

function axisName(entry: string): string {
  return entry.startsWith("aspect:") ? entry.slice(7) : entry.slice(5);
}

const aspectsList = computed(() => {
  const list = selectedAspect.value ? [selectedAspect.value] : [];
  if (!isChaos.value) return list;
  additionalAxesList.value.forEach((s) => {
    if (s.startsWith("aspect:")) list.push(s.slice(7));
  });
  return list;
});

const typesList = computed(() => {
  const list = selectedType.value ? [selectedType.value] : [];
  if (!isChaos.value) return list;
  additionalAxesList.value.forEach((s) => {
    if (s.startsWith("type:")) list.push(s.slice(5));
  });
  return list;
});

const addAxisDropdownOptions = computed(() => {
  const n = additionalAxesList.value.length;
  if (n >= 3) return [{ value: "", label: "—" }];
  const axisCost = getAdditionalAxisCost((n + 1) as 1 | 2 | 3);
  const result: Array<{ value: string; label: string }> = [{ value: "", label: "—" }];
  aspects.value.forEach((a) => {
    if (!aspectsList.value.includes(a)) {
      result.push({ value: `aspect:${a}`, label: `${a} (${aspectPoints.value[a] ?? 0} + ${axisCost})` });
    }
  });
  types.value.forEach((t) => {
    if (!typesList.value.includes(t)) {
      result.push({ value: `type:${t}`, label: `${t} (${typePoints.value[t] ?? 0} + ${axisCost})` });
    }
  });
  return result;
});

const showAddAxisDropdown = computed(
  () => isChaos.value && (addAxisRevealed.value || additionalAxesList.value.length > 0)
);

function onAddAxisClick() {
  if (!isChaos.value) selectedBase.value = "Chaos";
  if (additionalAxesList.value.length >= 3) return;
  addAxisRevealed.value = true;
  addAxisSelectRef.value?.focus();
}

function onAddAxisSelect() {
  const val = addAxisSelectValue.value;
  if (!val) return;
  additionalAxesList.value = [...additionalAxesList.value, val];
  addAxisSelectValue.value = "";
}

function removeAdditionalAxis(index: number) {
  additionalAxesList.value = additionalAxesList.value.filter((_, i) => i !== index);
}

function addedAxisLineLabel(entry: string, index: number): string {
  const axisCost = getAdditionalAxisCost((index + 1) as 1 | 2 | 3);
  const name = axisName(entry);
  const pt = aspectPoints.value[name] ?? typePoints.value[name] ?? 0;
  return `${name}: ${pt} + ${axisCost} = ${pt + axisCost}`;
}

const currentLevel = computed(() => {
  if (!isAugment.value) return MUNDANE_ITEM_LEVEL;
  const n = Math.floor(Number(itemLevel.value));
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_ITEM_LEVEL, Math.max(1, n));
});

const spell = computed(() => {
  if (!selectedBase.value) return null;
  const pm = effectScopes.value.find((s) => s.value === selectedScope.value)?.pm ?? 0;
  const { total } = totalPoints(selectedBase.value, aspectsList.value, typesList.value);
  const spellLevel = pointsToLevel(total);
  const effectiveLevel = finalLevel(spellLevel, pm);
  return { total, spellLevel, pm, level: Math.min(10, effectiveLevel) };
});

const essence = computed(() => (spell.value ? essenceCost(spell.value.level, aspectsList.value) : []));

const essenceText = computed(() =>
  essence.value.map((e) => `${e.amount} ${e.aspect} Essence`).join(" + ")
);

const resultLines = computed(() => {
  const lines: string[] = [];
  const m = mundaneItem.value;
  if (m) {
    const ease = techReachEase(currentTechReach.value, MUNDANE_ITEM_LEVEL);
    const dc = ease > 0
      ? `DC ${mundaneCraftingDc(currentTechReach.value)}, Tech Reach ${currentTechReach.value} eases ${ease} step${ease === 1 ? "" : "s"} from DC ${MUNDANE_CRAFTING_DC}`
      : `DC ${MUNDANE_CRAFTING_DC}`;
    lines.push(`Craft: ${m.name} — ${m.cost} ${m.resource}, Level ${MUNDANE_ITEM_LEVEL} Common (${dc})`);
  }
  else if (isAugment.value) lines.push(`Augment: existing Level ${currentLevel.value} ${rarityFor(currentLevel.value, currentSpells.value).name} item with ${currentSpells.value} spell${currentSpells.value === 1 ? "" : "s"}`);
  const s = spell.value;
  if (s && aspectsList.value.length > 0 && typesList.value.length > 0) {
    const parts = [selectedBase.value, ...aspectsList.value, ...typesList.value].join(" + ");
    const scope = effectScopes.value.find((e) => e.value === selectedScope.value)?.label;
    lines.push(`Spell: ${parts}${scope ? `, ${scope}` : ""}`);
    lines.push(`Spell Level: ${s.total} points → Level ${s.spellLevel} + PM ${s.pm} = Level ${s.level}`);
    lines.push(`Essence: ${essenceText.value}`);
    lines.push(`Augmentation DC: ${augmentationDc(s.level)}`);
  }
  return lines;
});

const finalItemLevel = computed(() => {
  const s = spell.value;
  if (!s || aspectsList.value.length === 0 || typesList.value.length === 0) return currentLevel.value;
  return enchantedItemLevel(currentLevel.value, s.level);
});

const hasSpell = computed(() => !!spell.value && aspectsList.value.length > 0 && typesList.value.length > 0);
const finalSpells = computed(() => currentSpells.value + (hasSpell.value ? 1 : 0));
const finalRarity = computed(() => rarityFor(finalItemLevel.value, finalSpells.value));

const shoppingList = computed(() => {
  const parts: string[] = [];
  const m = mundaneItem.value;
  if (m) parts.push(`${m.cost} ${m.resource}`);
  if (essenceText.value) parts.push(essenceText.value);
  return parts.join(" + ");
});

const headline = computed(() => {
  const what = mundaneItem.value ? mundaneItem.value.name : "Augment";
  return shoppingList.value ? `${what} needs ${shoppingList.value}` : what;
});

const levelLine = computed(
  () => `Item Level: ${currentLevel.value} → ${finalItemLevel.value} (${finalRarity.value.name})`
);

const copyText = computed(() => [headline.value, "", ...resultLines.value, levelLine.value].join("\n"));
</script>

<template>
  <div class="crafting-calculator-tab">
    <div class="tag-tally-select-container">
      <label for="craft-item">Item</label>
      <div class="craft-item-combobox">
        <input
          id="craft-item"
          ref="itemInputRef"
          type="text"
          class="tag-tally-select"
          role="combobox"
          aria-autocomplete="list"
          aria-controls="craft-item-list"
          :aria-expanded="itemListOpen"
          :aria-activedescendant="
            itemListOpen && filteredItems.length > 0 ? `craft-item-option-${activeItemIndex}` : undefined
          "
          autocomplete="off"
          :value="itemListOpen ? itemQuery : selectedItemLabel"
          :placeholder="selectedItemLabel"
          @focus="openItemList"
          @click="openItemList"
          @blur="closeItemList"
          @input="onItemInput"
          @keydown.down.prevent="moveActiveItem(1)"
          @keydown.up.prevent="moveActiveItem(-1)"
          @keydown.enter.prevent="onItemEnter"
          @keydown.escape="closeAndSelectText"
        />
        <!-- mousedown.prevent keeps focus in the input, so blur doesn't close the list before the click. -->
        <div
          v-show="itemListOpen"
          id="craft-item-list"
          ref="itemListRef"
          class="craft-item-list"
          role="listbox"
          aria-label="Items"
          @mousedown.prevent
        >
          <template v-for="(o, i) in filteredItems" :key="o.value">
            <div v-if="o.category && o.category !== filteredItems[i - 1]?.category" class="craft-item-category">
              {{ o.category }}
            </div>
            <div
              :id="`craft-item-option-${i}`"
              role="option"
              class="craft-item-option"
              :class="{ 'craft-item-option--active': i === activeItemIndex }"
              :aria-selected="i === activeItemIndex"
              @click="selectItem(o)"
            >
              {{ o.label }}
            </div>
          </template>
          <div v-if="filteredItems.length === 0" class="craft-item-empty">No matching items</div>
        </div>
      </div>
    </div>

    <div v-if="!isAugment" class="tag-tally-select-container">
      <label for="craft-tech-reach">Tech Reach</label>
      <input id="craft-tech-reach" v-model.number="techReach" type="number" min="0" max="10" class="tag-tally-select" />
    </div>

    <div v-if="isAugment" class="tag-tally-select-container">
      <label for="craft-level">Existing Item Level</label>
      <input
        id="craft-level"
        v-model.number="itemLevel"
        type="number"
        min="1"
        :max="MAX_ITEM_LEVEL"
        class="tag-tally-select"
      />
    </div>
    <div v-if="isAugment" class="tag-tally-select-container">
      <label for="craft-spells">Spells Already Bound</label>
      <input id="craft-spells" v-model.number="existingSpells" type="number" min="0" class="tag-tally-select" />
    </div>

    <div class="tag-tally-select-container">
      <label for="craft-base">Base</label>
      <select id="craft-base" v-model="selectedBase" class="tag-tally-select">
        <option v-for="b in bases" :key="b" :value="b">{{ b }} ({{ basePoints[b] ?? 0 }})</option>
      </select>
    </div>

    <div class="tag-tally-select-container">
      <label for="craft-aspect">Aspect</label>
      <select id="craft-aspect" v-model="selectedAspect" class="tag-tally-select">
        <option v-for="a in aspects" :key="a" :value="a">{{ a }} ({{ aspectPoints[a] ?? 0 }})</option>
      </select>
    </div>

    <div class="tag-tally-select-container">
      <label for="craft-type">Type</label>
      <select id="craft-type" v-model="selectedType" class="tag-tally-select">
        <option v-for="t in types" :key="t" :value="t">{{ t }} ({{ typePoints[t] ?? 0 }})</option>
      </select>
    </div>

    <div class="craft-add-axis-row">
      <button
        type="button"
        class="tag-tally-button craft-axis-btn"
        :disabled="additionalAxesList.length >= 3"
        title="Add axis (switches to Chaos if needed)"
        @click="onAddAxisClick"
      >
        <TagTallyIcon name="plus" />
        <span class="craft-axis-label">Axis ({{ additionalAxesList.length }}/3)</span>
      </button>
      <select
        v-if="showAddAxisDropdown"
        ref="addAxisSelectRef"
        v-model="addAxisSelectValue"
        class="tag-tally-select craft-add-axis-select"
        @change="onAddAxisSelect"
      >
        <option v-for="opt in addAxisDropdownOptions" :key="opt.value || 'none'" :value="opt.value">
          {{ opt.label }}
        </option>
      </select>
    </div>
    <div v-if="showAddAxisDropdown && additionalAxesList.length > 0" class="craft-added-axes-list">
      <div v-for="(entry, index) in additionalAxesList" :key="`${index}-${entry}`" class="craft-added-axis-line">
        <span class="craft-added-axis-text">{{ addedAxisLineLabel(entry, index) }}</span>
        <button type="button" class="clickable-icon" aria-label="Remove axis" @click="removeAdditionalAxis(index)">
          <TagTallyIcon name="trash-2" />
        </button>
      </div>
    </div>

    <div class="tag-tally-select-container">
      <label for="craft-scope">Effect Scope</label>
      <select id="craft-scope" v-model="selectedScope" class="tag-tally-select">
        <option v-for="s in effectScopes" :key="s.value" :value="s.value">{{ s.label }} (PM {{ s.pm }})</option>
      </select>
    </div>

    <ResultBox :copy-value="copyText" class="craft-result-box">
      <div class="tag-tally-generated-display">
        <strong>{{ mundaneItem ? mundaneItem.name : "Augment" }}</strong>
        <template v-if="shoppingList"> needs {{ shoppingList }}</template>
      </div>
      <div v-if="resultLines.length > 0" class="craft-calculation">
        <div v-for="(line, idx) in resultLines" :key="idx">{{ line }}</div>
        <div>
          Item Level: {{ currentLevel }} → {{ finalItemLevel }}
          <span class="craft-rarity" :class="`craft-rarity--${finalRarity.color}`">{{ finalRarity.name }}</span>
        </div>
      </div>
    </ResultBox>
  </div>
</template>

<style scoped>
.crafting-calculator-tab {
  display: flex;
  flex-direction: column;
}
.craft-item-combobox {
  position: relative;
  width: 100%;
}
.craft-item-combobox input {
  width: 100%;
  box-sizing: border-box;
}
.craft-item-list {
  position: absolute;
  top: calc(100% + 2px);
  left: 0;
  right: 0;
  z-index: 20;
  max-height: 16rem;
  overflow-y: auto;
  background: var(--background-primary);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-2, 5px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
}
.craft-item-category {
  padding: var(--size-2, 0.5rem) var(--size-3, 1rem) 0;
  font-size: var(--font-size-0, 0.75rem);
  font-weight: 600;
  color: var(--text-muted);
}
.craft-item-option {
  padding: var(--size-2, 0.5rem) var(--size-3, 1rem);
  color: var(--text-normal);
  cursor: pointer;
}
.craft-item-option:hover,
.craft-item-option--active {
  background: var(--background-modifier-hover);
}
.craft-item-empty {
  padding: var(--size-3, 1rem);
  color: var(--text-muted);
}
.craft-add-axis-row {
  display: flex;
  align-items: center;
  gap: var(--size-2, 0.5rem);
  flex-wrap: nowrap;
  margin-bottom: 0.5em;
}
.craft-axis-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--size-1, 0.25rem);
  width: auto;
  flex-shrink: 0;
  padding: var(--size-2, 0.5rem) var(--size-3, 1rem);
  border-radius: var(--radius-2, 5px);
  background: var(--background-secondary);
  color: var(--text-normal);
  cursor: pointer;
  font-weight: 500;
  font-size: var(--font-size-0, 0.75rem);
}
.craft-axis-btn:hover:not(:disabled) {
  background: var(--background-modifier-hover);
}
.craft-axis-btn:disabled {
  opacity: 0.6;
  cursor: default;
}
.craft-axis-label {
  white-space: nowrap;
}
.craft-add-axis-select {
  flex: 1;
  min-width: 0;
  max-width: 200px;
}
.craft-added-axes-list {
  margin-bottom: 0.5em;
}
.craft-added-axis-line {
  display: flex;
  align-items: center;
  gap: var(--size-2, 0.5rem);
  margin-bottom: var(--size-1, 0.25rem);
}
.craft-added-axis-text {
  font-size: var(--font-size-0, 0.75rem);
  color: var(--text-muted);
}
.craft-result-box .tag-tally-generated-display {
  font-size: 100%;
}
.craft-result-box .craft-calculation {
  margin-top: var(--size-2, 0.5rem);
  padding-top: var(--size-2, 0.5rem);
  border-top: 1px solid var(--background-modifier-border);
}
.craft-result-box .craft-calculation div {
  font-size: var(--font-size-0, 0.75rem);
  color: var(--text-muted);
}
.craft-rarity {
  display: inline-block;
  margin-left: var(--size-1, 0.25rem);
  padding: 0 var(--size-1, 0.25rem);
  border-radius: var(--radius-1, 2px);
  font-weight: 600;
  border: 1px solid currentColor;
}
.craft-rarity--white {
  color: var(--text-normal);
}
.craft-rarity--green {
  color: #1e9e3a;
}
.craft-rarity--blue {
  color: #1f6fd1;
}
.craft-rarity--purple {
  color: #8a3fd1;
}
.craft-rarity--orange {
  color: #d9720f;
}
.clickable-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: var(--size-1, 0.25rem);
  min-width: var(--size-4, 1.5rem);
  min-height: var(--size-4, 1.5rem);
  border: none;
  border-radius: var(--radius-1, 2px);
  background: transparent;
  color: var(--gray-6, var(--text-muted));
  cursor: pointer;
}
.clickable-icon:hover {
  color: var(--text-normal);
  background: var(--background-modifier-hover);
}
</style>
