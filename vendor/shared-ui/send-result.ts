import type { InjectionKey } from "vue";

/**
 * Sends a result somewhere outside the app (the Chrome extension sends it to Dabble).
 * Rejects when the result was not sent; the host shows the reason.
 *
 * Send buttons only appear when the host app provides this, so the website and the
 * Obsidian plugin, which don't, never show them.
 */
export type SendResult = (text: string) => Promise<void>;

export const SEND_RESULT_KEY: InjectionKey<SendResult> = Symbol("send-result");
