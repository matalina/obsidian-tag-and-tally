<script setup lang="ts">
import { inject, ref, watch } from "vue";
import { SEND_RESULT_KEY } from "@shared-ui/send-result";
import TagTallyIcon from "./TagTallyIcon.vue";

const props = withDefaults(defineProps<{ text: string; label?: string }>(), {
  label: "Send result",
});

const send = inject(SEND_RESULT_KEY, null);
const state = ref<"idle" | "sending" | "sent">("idle");

// A new roll is a new thing to send.
watch(
  () => props.text,
  () => {
    if (state.value === "sent") state.value = "idle";
  }
);

async function onClick() {
  if (!send || !props.text || state.value === "sending") return;
  const text = props.text;
  state.value = "sending";
  try {
    await send(text);
    state.value = props.text === text ? "sent" : "idle";
    setTimeout(() => {
      if (state.value === "sent") state.value = "idle";
    }, 1500);
  } catch {
    state.value = "idle"; // the host shows the reason
  }
}
</script>

<template>
  <button
    v-if="send"
    type="button"
    :aria-label="state === 'sent' ? 'Sent' : label"
    :title="state === 'sent' ? 'Sent' : label"
    :disabled="!text || state === 'sending'"
    @click="onClick"
  >
    <TagTallyIcon :name="state === 'sent' ? 'check' : 'send'" />
    <slot />
  </button>
</template>
