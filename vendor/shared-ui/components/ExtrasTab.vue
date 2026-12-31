<script setup lang="ts">
import { computed, inject, ref } from "vue";
import { EXTRAS_KEY, type ExtrasSet, type ExtrasStore } from "@shared-ui/extras";
import { toHtml } from "@shared-ui/result-html";
import ResultBox from "./ResultBox.vue";
import TagTallyIcon from "./TagTallyIcon.vue";

const store = inject<ExtrasStore | null>(EXTRAS_KEY, null);

/** The store isn't reactive, so take a fresh list after each change. */
const sets = ref<ExtrasSet[]>([]);
const problems = ref<Record<string, string[]>>({});
function refresh() {
  sets.value = [...(store?.sets() ?? [])];
  problems.value = Object.fromEntries(sets.value.map((s) => [s.extras.id, store!.problems(s.extras.id)]));
}
refresh();

const messages = ref<{ text: string; error: boolean }[]>([]);
/** The set whose Remove button was pressed once. */
const removing = ref("");

/** The generator last pressed, with the choices made for it; "" rolls. */
const active = ref<{ id: string; name: string } | null>(null);
const choices = ref<Record<string, string>>({});
const result = ref("");

const options = computed(() => (store && active.value ? store.options(active.value.id, active.value.name) : []));

function buttons(set: ExtrasSet) {
  return set.on ? set.extras.generators.filter((g) => !g.hidden) : [];
}

function summary({ extras }: ExtrasSet): string {
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const parts = [];
  if (extras.version) parts.push(`Version ${extras.version}`);
  if (extras.tables.length) parts.push(count(extras.tables.length, "table"));
  if (extras.changes.length) parts.push(count(extras.changes.length, "core table change"));
  return parts.join(" · ");
}

function change(fn: () => void) {
  try {
    fn();
    messages.value = [];
  } catch (err) {
    messages.value = [{ text: (err as Error).message, error: true }];
  }
  removing.value = "";
  active.value = null;
  refresh();
}

async function addFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  const report: typeof messages.value = [];
  for (const file of files) {
    try {
      const { extras, replaced } = store!.add(await file.text());
      report.push({ text: `${replaced ? "Updated" : "Added"} ${extras.name}.`, error: false });
    } catch (err) {
      report.push({ text: `${file.name}: ${(err as Error).message}`, error: true });
    }
  }
  // Lets the same file be picked again after it's fixed.
  input.value = "";
  removing.value = "";
  active.value = null;
  refresh();
  messages.value = report;
}

function roll() {
  if (!store || !active.value) return;
  const picked = Object.fromEntries(Object.entries(choices.value).filter(([, v]) => v));
  result.value = store.generate(active.value.id, active.value.name, picked);
}

function press(id: string, name: string) {
  if (active.value?.id !== id || active.value.name !== name) {
    active.value = { id, name };
    choices.value = Object.fromEntries(options.value.map((o) => [o.name, ""]));
  }
  roll();
}
</script>

<template>
  <div v-if="store" class="tag-tally-extras">
    <p v-if="!sets.length" class="tag-tally-extras__note">
      Have an extras file from a book or setting? Add it here to roll its tables. It stays on this device.
    </p>

    <section v-for="set in sets" :key="set.extras.id" class="tag-tally-extras__set">
      <header class="tag-tally-extras__header">
        <h3 class="tag-tally-extras__name">{{ set.extras.name }}</h3>
        <label class="tag-tally-extras__switch">
          <input
            type="checkbox"
            :checked="set.on"
            :aria-label="`Use ${set.extras.name}`"
            @change="change(() => store!.setOn(set.extras.id, !set.on))"
          />
          On
        </label>
      </header>
      <p v-if="set.extras.description" class="tag-tally-extras__note">{{ set.extras.description }}</p>

      <div v-if="buttons(set).length" class="tag-tally-extras__buttons">
        <button
          v-for="g in buttons(set)"
          :key="g.name"
          type="button"
          class="tag-tally-extras__btn"
          :class="{ 'tag-tally-extras__btn--active': active?.id === set.extras.id && active.name === g.name }"
          @click="press(set.extras.id, g.name)"
        >
          <TagTallyIcon name="dices" />
          {{ g.name }}
        </button>
      </div>

      <template v-if="active?.id === set.extras.id">
        <div v-for="opt in options" :key="opt.name" class="tag-tally-select-container">
          <label :for="`extras-option-${opt.name}`">{{ opt.label }}</label>
          <select :id="`extras-option-${opt.name}`" v-model="choices[opt.name]" class="tag-tally-select" @change="roll">
            <option value="">Roll it</option>
            <option v-for="v in opt.values" :key="v" :value="v">{{ v }}</option>
          </select>
        </div>
        <ResultBox
          class="tag-tally-extras__result"
          aria-live="polite"
          :copy-value="result"
          :content="toHtml(result)"
          content-mode="html"
        />
      </template>

      <p v-if="set.on && set.extras.tables.length" class="tag-tally-extras__note">
        Roll single tables in Random Tables, under the preset “{{ set.extras.name }}”.
      </p>
      <details v-if="problems[set.extras.id]?.length" class="tag-tally-extras__problems">
        <summary>Problems in this file: {{ problems[set.extras.id].length }}</summary>
        <ul>
          <li v-for="p in problems[set.extras.id]" :key="p">{{ p }}</li>
        </ul>
      </details>

      <footer class="tag-tally-extras__footer">
        <span>{{ summary(set) }}</span>
        <span v-if="removing === set.extras.id" class="tag-tally-extras__confirm">
          <button type="button" class="tag-tally-extras__btn" @click="removing = ''">Keep</button>
          <button
            type="button"
            class="tag-tally-extras__btn tag-tally-extras__btn--danger"
            @click="change(() => store!.remove(set.extras.id))"
          >
            Remove
          </button>
        </span>
        <button
          v-else
          type="button"
          class="tag-tally-extras__btn"
          :aria-label="`Remove ${set.extras.name}`"
          title="Remove"
          @click="removing = set.extras.id"
        >
          <TagTallyIcon name="trash-2" />
        </button>
      </footer>
    </section>

    <label class="tag-tally-extras__btn tag-tally-extras__add">
      <TagTallyIcon name="plus" />
      Add extras file
      <input type="file" accept=".json,application/json" multiple @change="addFiles" />
    </label>
    <div role="status">
      <p
        v-for="m in messages"
        :key="m.text"
        class="tag-tally-extras__note"
        :class="{ 'tag-tally-extras__note--error': m.error }"
      >
        {{ m.text }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.tag-tally-extras__set {
  padding: 0.75rem;
  margin-bottom: 1rem;
  background: var(--background-primary);
  border: 1px solid var(--background-modifier-border);
}
.tag-tally-extras__header,
.tag-tally-extras__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.tag-tally-extras__name {
  margin: 0;
  font-size: 1.1rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.tag-tally-extras__switch {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  flex-shrink: 0;
  cursor: pointer;
}
.tag-tally-extras__switch input {
  width: 1.1rem;
  height: 1.1rem;
  accent-color: var(--interactive-accent);
}
.tag-tally-extras__note {
  margin: 0.5rem 0;
  font-size: 0.9rem;
  color: var(--text-muted);
}
.tag-tally-extras__note--error {
  color: var(--text-error);
}
.tag-tally-extras__buttons {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
  gap: 0.5rem;
  margin: 0.75rem 0;
}
.tag-tally-extras__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 2.25rem;
  padding: 0.35rem 0.6rem;
  background: var(--background-secondary);
  color: var(--text-normal);
  border: 1px solid var(--background-modifier-border);
  cursor: pointer;
}
.tag-tally-extras__btn:hover,
.tag-tally-extras__btn--active {
  border-color: var(--interactive-accent);
  color: var(--interactive-accent);
}
.tag-tally-extras__btn--danger,
.tag-tally-extras__btn--danger:hover {
  color: var(--text-error);
  border-color: var(--text-error);
}
.tag-tally-extras__result {
  margin: 0.75rem 0;
}
.tag-tally-extras__problems {
  margin: 0.5rem 0;
  font-size: 0.85rem;
  color: var(--text-error);
}
.tag-tally-extras__problems ul {
  margin: 0.25rem 0;
  padding-left: 1.25rem;
}
.tag-tally-extras__footer {
  font-size: 0.8rem;
  color: var(--text-muted);
}
.tag-tally-extras__confirm {
  display: inline-flex;
  gap: 0.5rem;
}
.tag-tally-extras__add {
  position: relative;
  width: 100%;
  box-sizing: border-box;
}
/* Covers the label but unseen, so it still takes keyboard focus. */
.tag-tally-extras__add input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.tag-tally-extras__add:focus-within {
  outline: 2px solid var(--interactive-accent);
  outline-offset: 2px;
}
</style>
