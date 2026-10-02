import { Modal } from "obsidian";
import type TextMapperPlugin from "../main";

/** Lists parse problems and duplicate names across the game content folders. */
export class ContentProblemsModal extends Modal {
  constructor(private readonly plugin: TextMapperPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    const { contentEl } = this;
    const { registry } = this.plugin.content;
    const warnings = this.plugin.content.warnings();
    const counts = (["table", "generator", "resolution"] as const)
      .map((k) => `${registry.list(k).length} ${k}s`)
      .join(", ");

    this.titleEl.setText("Game content");
    contentEl.createEl("p", { text: `Loaded ${counts}.` });
    if (warnings.length === 0) {
      contentEl.createEl("p", { text: "No problems found." });
      return;
    }

    const bySource = new Map<string, string[]>();
    for (const w of warnings) {
      const list = bySource.get(w.source) ?? [];
      list.push(w.entry ? `${w.entry}: ${w.message}` : w.message);
      bySource.set(w.source, list);
    }
    for (const [source, messages] of [...bySource].sort(([a], [b]) => a.localeCompare(b))) {
      const link = contentEl.createEl("a", { text: source, href: "#" });
      link.addEventListener("click", (e) => {
        e.preventDefault();
        this.close();
        void this.app.workspace.openLinkText(source, "", false);
      });
      const ul = contentEl.createEl("ul");
      for (const m of messages) ul.createEl("li", { text: m });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
