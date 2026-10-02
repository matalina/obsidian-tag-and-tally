<script setup lang="ts">
import { inject, onMounted, watch, provide } from "vue";
import { storeToRefs } from "pinia";
import {
  type TabName,
  ResolutionTab,
  SentencesTab,
  SpellCalculatorTab,
  CardsTab,
  DiceTab,
  RandomTablesTab,
  setTableStore,
  type ITableStore,
} from "@tag-and-tally/shared-ui";
import { getTableStore } from "@/tables/store";
import { getVaultContent } from "@/content/vault-content";
import { CONTENT_SOURCE_KEY } from "@tag-and-tally/shared-ui/logic";
import TabButton from "./TabButton.vue";
import TravelTab from "./TravelTab.vue";

// Adapter: plugin table store implements ITableStore for shared-ui
const pluginTableStore = getTableStore();
const bundledTableStore: ITableStore = {
  hasTable: (name) => pluginTableStore.hasTable(name),
  random: (name) => {
    const r = pluginTableStore.random(name);
    return { result: r.result, roll: r.roll ? { total: r.roll.total } : undefined };
  },
  getTableValues: (name) => pluginTableStore.getTableValues(name),
  listTableNames: () => pluginTableStore.getTableNames(),
  getTablesBySource: () => pluginTableStore.getTablesBySource(),
  getTableDisplayName: (name: string) => pluginTableStore.getTableDisplayName(name),
};
// The bundled sentence code (used for settings the vault has no content for)
// asks for bundled table names, so it keeps the bundled store.
setTableStore(bundledTableStore);

// The tabs see the vault's tables first, falling back to bundled names the
// vault lacks (table presets, older notes).
const content = getVaultContent();
const vaultFirstTableStore: ITableStore = content
  ? {
      hasTable: (name) => !!content.registry.getTable(name, content.defaultSetting()) || bundledTableStore.hasTable(name),
      random: (name) => {
        const r = content.engine.rollTable(name, { setting: content.defaultSetting() });
        return r ? { result: r.text, roll: Number.isNaN(r.total) ? undefined : { total: r.total } } : bundledTableStore.random(name);
      },
      getTableValues: (name) => {
        const table = content.registry.getTable(name, content.defaultSetting());
        return table
          ? [...new Set(table.rows.map((r) => r.cells.result).filter(Boolean))]
          : bundledTableStore.getTableValues(name);
      },
      // With vault tables present, list those rather than both sets side by side.
      listTableNames: () => {
        const names = content.registry.list("table", content.defaultSetting()).map((e) => e.name);
        return names.length ? names : bundledTableStore.listTableNames();
      },
      getTablesBySource: () => {
        const entries = content.registry.list("table", content.defaultSetting());
        if (!entries.length) return bundledTableStore.getTablesBySource?.() ?? [];
        const bySource = new Map<string, string[]>();
        for (const e of entries) bySource.set(e.source, [...(bySource.get(e.source) ?? []), e.name]);
        return [...bySource].map(([source, tableNames]) => ({ source, tableNames }));
      },
      getTableDisplayName: (name: string) =>
        content.registry.getTable(name, content.defaultSetting())?.label ?? bundledTableStore.getTableDisplayName?.(name) ?? name,
    }
  : bundledTableStore;
provide("tableStore", vaultFirstTableStore);
if (content) provide(CONTENT_SOURCE_KEY, content);

const plugin = inject<{ loadData: () => Promise<unknown>; saveData: (data: unknown) => Promise<void> }>("obsidianPlugin");
const store = inject("sidebarStore")! as ReturnType<typeof import("@tag-and-tally/shared-ui").useSidebarStore>;
const { activeTab } = storeToRefs(store);

const tabs: { name: TabName; label: string; icon: string }[] = [
    { name: "resolution", label: "Resolution", icon: "scale" },
    { name: "travel", label: "Travel", icon: "hexagon" },
    { name: "sentences", label: "Sentences", icon: "scroll-text" },
    { name: "spell", label: "Spell Calculator", icon: "sparkles" },
    { name: "cards", label: "Cards", icon: "layers" },
    { name: "dice", label: "Dice", icon: "dices" },
    { name: "tables", label: "Random Tables", icon: "table" },
];

function setActiveTab(name: TabName) {
    store.activeTab = name;
}

// Persist store to Obsidian (merge with existing plugin data)
async function persist() {
    if (!plugin) return;
    const data = (await plugin.loadData()) as Record<string, unknown> || {};
    data.tagTallyViewState = {
        activeTab: store.activeTab,
        selectedMapPath: store.selectedMapPath ?? undefined,
        hexInputValue: store.hexInputValue,
        theme: store.theme,
        sentencesTheme: store.sentencesTheme,
        selectedSentenceType: store.selectedSentenceType,
        locationType: store.locationType,
        useFantasySpecies: store.useFantasySpecies,
        cardsState: store.cardsState ?? undefined,
        diceState: store.diceState ?? undefined,
    };
    await plugin.saveData(data);
}

let persistTimeout: ReturnType<typeof setTimeout> | null = null;
function schedulePersist() {
    if (persistTimeout) clearTimeout(persistTimeout);
    persistTimeout = setTimeout(() => {
        persistTimeout = null;
        persist();
    }, 300);
}

onMounted(async () => {
    if (plugin) {
        const data = (await plugin.loadData()) as { tagTallyViewState?: Parameters<typeof store.hydrate>[0] } | null;
        store.hydrate(data?.tagTallyViewState ?? null);
    }
});

watch(
    () => ({ ...store.$state }),
    () => schedulePersist(),
    { deep: true }
);
</script>

<template>
    <div class="tag-tally-main-content tag-tally-vue-sidebar">
        <div class="tag-tally-tab-bar">
            <TabButton
                v-for="tab in tabs"
                :key="tab.name"
                :icon="tab.icon"
                :label="tab.label"
                :active="activeTab === tab.name"
                @click="setActiveTab(tab.name)"
            />
        </div>
        <div class="tag-tally-tab-content-container">
            <div class="tag-tally-tab-content active">
                <ResolutionTab v-if="activeTab === 'resolution'" />
                <TravelTab v-else-if="activeTab === 'travel'" />
                <SentencesTab v-else-if="activeTab === 'sentences'" />
                <SpellCalculatorTab v-else-if="activeTab === 'spell'" />
                <CardsTab v-else-if="activeTab === 'cards'" />
                <DiceTab v-else-if="activeTab === 'dice'" />
                <RandomTablesTab v-else-if="activeTab === 'tables'" />
            </div>
        </div>
    </div>
</template>

<style scoped>
.tag-tally-vue-sidebar {
    padding: var(--size-3, 1rem);
    min-width: 12rem;
}
.tag-tally-vue-placeholder {
    color: var(--gray-7, var(--text-muted));
    font-size: var(--font-size-0, 0.75rem);
}
</style>
