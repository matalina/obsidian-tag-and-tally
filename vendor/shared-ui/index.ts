import "./styles/callouts-custom.css";

// Tab components (use in plugin sidebar and app pages)
export { default as ResolutionTab } from "./components/ResolutionTab.vue";
export { default as SentencesTab } from "./components/SentencesTab.vue";
export { default as SpellCalculatorTab } from "./components/SpellCalculatorTab.vue";
export { default as CraftingCalculatorTab } from "./components/CraftingCalculatorTab.vue";
export { default as CardsTab } from "./components/CardsTab.vue";
export { default as DiceTab } from "./components/DiceTab.vue";
export { default as RandomTablesTab } from "./components/RandomTablesTab.vue";
export { default as ExtrasTab } from "./components/ExtrasTab.vue";
export { default as ResultBox } from "./components/ResultBox.vue";
export { default as RulebookPanel } from "./components/RulebookPanel.vue";
export { default as RulebookRoot } from "./components/RulebookRoot.vue";
export { default as RulebookApp } from "./components/RulebookApp.vue";
export { createRulebookRouter } from "./rulebook-router";

// Rulebook
export {
  createRulebookRenderer,
  createJournalRenderer,
  buildJournalLookup,
  buildCrossLinkLookup,
  type CrossLinkSources,
  type RulebookPage,
  type RulebookPageForLookup,
  type RulebookPayload,
} from "./rulebook/rulebook-markdown";

// Send a result to the host app (the Chrome extension)
export { SEND_RESULT_KEY, type SendResult } from "./send-result";

// Sidebar store (Pinia)
export {
  useSidebarStore,
  type TabName,
  type SidebarState,
} from "./stores/sidebar";

// Table store abstraction (for SentencesTab; plugin/app provide implementation)
export {
  setTableStore,
  getTableStore,
  type ITableStore,
  type TableResult,
  type TablesBySource,
} from "./table-store";

// Extras: tables the player adds from a file
export { EXTRAS_KEY, type ExtrasStore } from "./extras";

// Resolution
export {
  runResolution,
  formatResolveOutput,
  parseResolveInline,
  BINARY_TYPES,
  type ResolutionResult,
  type ParseResolveInlineResult,
} from "./resolution/runResolution";
export {
  DIFFICULTY_LEVELS,
  LIKELIHOOD_OPTIONS,
  RESOLUTION_TYPES,
  type DifficultyLevel,
  type LikelihoodOption,
  type ResolutionType,
} from "./resolution/types";

// Spell calc
export * from "./spell-calc";

// Crafting calc
export * from "./crafting-calc";

// Cards
export { getCardStore } from "./cards/store";
export type {
  Card,
  Deck,
  DeckConfigType,
  DeckState,
  CardsTabState,
  DeckConfig,
} from "./cards/types";
export { DECK_CONFIGS } from "./cards/types";

// Dice
export type { DiceTabState } from "./dice/types";

// Sentences (for consumers that need generateSentenceByType)
export {
  generateSentenceByType,
  type GenerateSentenceOptions,
} from "./sentences/generator";
export { generateNPCAppearance } from "./sentences/npc-appearance";
export {
  getTableRefsForSentenceType,
  resolveTableRefsToNames,
  getSentenceTypeKeys,
} from "./sentences/template-refs";
export {
  TABLE_PRESETS,
  getTableNamesForPreset,
  TABLE_ROLLS_ON,
  resolveRollOn,
  type TablePreset,
  type TablePresetEntry,
} from "./table-presets";

// Rulebook search
export {
  useRulebookSearch,
  type RulebookSearchHit,
} from "./composables/useRulebookSearch";
