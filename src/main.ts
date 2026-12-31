import './styles-entry.css';
import {
  MarkdownPostProcessorContext,
  Notice,
  Plugin,
  TFile,
  WorkspaceLeaf,
} from 'obsidian';
import { voidAsync } from './utils/async';
import { DEFAULT_SETTINGS, LEGACY_PROMPT_FOLDERS, TextMapperSettings, TextMapperSettingTab } from './settings';
import { TagTallyView, VIEW_TYPE_TAG_TALLY } from './views/TagTallyView';
import { DocumentationView, VIEW_TYPE_DOCUMENTATION } from './views/DocumentationView';
import { MarkdownNoteView, VIEW_TYPE_MARKDOWN_NOTE } from './views/MarkdownNoteView';
import { MarkdownFilePickerModal } from './views/MarkdownFilePickerModal';
import { DiceWidget, DICE_REGEX } from './dice/dice';
import { RollWidget, ROLL_REGEX } from './dice/roll';
import { diceRollExtension } from './dice/live';
import { RandomWidget, RANDOM_REGEX } from './tables/random';
import { PickWidget, PICK_REGEX } from './tables/pick';
import { CustomWidget, CUSTOM_REGEX } from './tables/custom';
import { CUSTOM_RANDOM_REGEX } from './tables/custom-random';
import { randomPickExtension } from './tables/live';
import { getTableStore } from './tables/store';
import { TagWidget, TAG_REGEX } from './tag/tag';
import { tagExtension } from './tag/live';
import { sentenceExtension } from './sentences/live';
import { SentenceWidget, SENTENCE_REGEX } from './sentences/sentence';
import { ResolveWidget, RESOLVE_REGEX } from './resolution/resolve';
import { AiChatView, VIEW_TYPE_AI_CHAT } from './ai/chatView';
import { mergeAiSettings, type AiPluginSettings } from './ai/settings';
import { PromptManager } from './ai/promptManager';
import { AI_REGEX, isAiCommand, kickOffAi, spliceMarker, type AiCommand } from './ai/inline';
import { aiInlineExtension } from './ai/inlineLive';
import { textReplacementExtension, runTextReplacement } from './replacements/extension';
import type { EditorView } from '@codemirror/view';
import { VaultContent, setVaultContent } from './content/vault-content';
import { StarterSetModal, runStarterSetInstall } from './content/starter-set';
import { ContentProblemsModal } from './content/problems-modal';
import { vaultRollInline } from './content/inline';
import { isCommandOff } from './commands/shared';

export default class TextMapperPlugin extends Plugin {
  // `declare`: Plugin now types `settings` itself, and redeclaring it without
  // an initializer would shadow the base property.
  declare settings: TextMapperSettings;
  aiSettings: AiPluginSettings;
  promptManager!: PromptManager;
  gmPromptManager!: PromptManager;
  globalPromptManager!: PromptManager;
  inflightAi: Map<string, AbortController> = new Map();
  refreshedCharacters: Set<string> = new Set();
  /** Tables, generators and resolutions from the vault's game folders. */
  content!: VaultContent;

  // eslint-disable-next-line @typescript-eslint/no-misused-promises -- Obsidian awaits an async onload(); the Promise<void> override is intentional and supported.
  async onload() {
    await this.loadSettings();

    this.content = new VaultContent(this);
    setVaultContent(this.content);
    this.content.watch();
    this.app.workspace.onLayoutReady(voidAsync(async () => {
      await this.content.load();
      if (!this.settings.starterSetOffered && this.content.isEmpty()) {
        new StarterSetModal(this).open();
      }
    }));

    this.promptManager = new PromptManager(this, () => this.settings.systemPromptFolder);
    this.gmPromptManager = new PromptManager(this, () => this.settings.gmPersonalityFolder);
    this.globalPromptManager = new PromptManager(this, () => this.settings.globalPromptFolder);

    this.addSettingTab(new TextMapperSettingTab(this.app, this));

    // Register markdown post-processor for inline command widgets (reading view)
    this.registerMarkdownPostProcessor(this.processInlineCommands);

    // Register editor extension for live preview mode
    this.registerEditorExtension(diceRollExtension(this));
    this.registerEditorExtension(randomPickExtension(this));
    this.registerEditorExtension(tagExtension(this));
    this.registerEditorExtension(sentenceExtension(this));
    this.registerEditorExtension(aiInlineExtension(this));
    this.registerEditorExtension(textReplacementExtension(this));

    // Initialize table store
    const tableStore = getTableStore();
    // Set plugin instance for cache persistence
    tableStore.setPlugin(this);

    // Load custom tables - delay slightly to ensure vault is fully indexed
    // The vault may not have indexed all folders immediately on load
    // Cache will be used first, then files will be checked for updates
    // Note: After parser fixes, tables need to be reloaded to use the new parsing logic
    window.setTimeout(voidAsync(async () => {
      await this.loadCustomTables();
      await this.promptManager.refresh();
      await this.gmPromptManager.refresh();
      await this.globalPromptManager.refresh();
    }), 500);

    // Process when files are opened or rendered
    this.registerEvent(
      this.app.workspace.on('file-open', () => {
        window.setTimeout(() => this.processAllPreviewPanes(), 200);
      }),
    );

    // Process preview panes when workspace layout changes
    this.registerEvent(
      this.app.workspace.on('layout-change', () => {
        window.setTimeout(() => this.processAllPreviewPanes(), 100);
      }),
    );

    // Process on markdown render
    this.registerEvent(
      (this.app.workspace as unknown as { on: (event: string, cb: () => void) => unknown }).on('markdown-render', () => {
        window.setTimeout(() => this.processAllPreviewPanes(), 100);
      }) as never,
    );

    // Also process on active leaf change
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', () => {
        window.setTimeout(() => this.processAllPreviewPanes(), 200);
      }),
    );

    this.registerEvent(
      this.app.workspace.on('active-leaf-change', () => {
        window.setTimeout(() => this.processAllPreviewPanes(), 200);
      }),
    );

    // Initial processing - wait longer for markdown to render
    window.setTimeout(() => {
      this.processAllPreviewPanes();
    }, 1000);

    // Use MutationObserver to watch for code elements being added to the DOM
    const observer = new MutationObserver((mutations) => {
      let shouldProcess = false;
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            const el = node as HTMLElement;
            // Check if the added node or its children contain code elements
            if (el.tagName === 'CODE') {
              shouldProcess = true;
            } else if (el.querySelector('code')) {
              shouldProcess = true;
            }
          }
        });
      });
      if (shouldProcess) {
        window.setTimeout(() => this.processAllPreviewPanes(), 200);
      }
    });

    // Observe markdown preview sections specifically
    const markdownSections = activeDocument.querySelectorAll('.markdown-preview-section, .markdown-reading-view');
    markdownSections.forEach((section) => {
      observer.observe(section, {
        childList: true,
        subtree: true,
      });
    });

    // Also observe the body as fallback
    observer.observe(activeDocument.body, {
      childList: true,
      subtree: true,
    });

    // Register the Tag and Tally sidebar view (left)
    this.registerView(VIEW_TYPE_TAG_TALLY, (leaf) => new TagTallyView(leaf, this));

    // Register the Documentation view (right)
    this.registerView(VIEW_TYPE_DOCUMENTATION, (leaf) => new DocumentationView(leaf, this));

    // Register the Markdown Note view (right)
    this.registerView(VIEW_TYPE_MARKDOWN_NOTE, (leaf) => new MarkdownNoteView(leaf, this));

    // Add ribbon icon to open the sidebar
    this.addRibbonIcon('tally-5', 'Tag and Tally', () => {
      void this.activateTagTallyView();
    });

    // Add command to open documentation
    this.addCommand({
      id: 'open-documentation',
      name: 'Open Documentation',
      callback: () => {
        void this.activateDocumentationView();
      },
    });

    // Add command to create character sheet
    this.addCommand({
      id: 'create-character-sheet',
      name: 'Create Character Sheet',
      callback: async () => {
        await this.createCharacterSheet();
      },
    });

    // Add command to open markdown file in sidebar
    this.addCommand({
      id: 'open-markdown-in-sidebar',
      name: 'Open Markdown File in Sidebar',
      callback: async () => {
        await this.openMarkdownFileInSidebar();
      },
    });

    // Register the integrated Tag and Tally AI chat view + ribbon + command
    // (AI settings render inside TextMapperSettingTab; see renderAiSettings.)
    this.registerView(VIEW_TYPE_AI_CHAT, (leaf) => new AiChatView(leaf, this));
    this.addRibbonIcon('message-square', 'Open Tag and Tally AI chat', () => {
      void this.activateAiChatView();
    });
    this.addCommand({
      id: 'open-ai-chat',
      name: 'Open AI chat',
      callback: () => void this.activateAiChatView(),
    });

    this.addCommand({
      id: 'install-starter-set',
      name: 'Install or update the starter set',
      callback: () => void runStarterSetInstall(this),
    });

    this.addCommand({
      id: 'show-content-problems',
      name: 'Check game content for problems',
      callback: () => new ContentProblemsModal(this).open(),
    });

    this.addCommand({
      id: 'apply-text-replacement',
      name: 'Apply text replacement at cursor',
      editorCallback: (editor) => {
        const cm = (editor as unknown as { cm?: EditorView }).cm;
        if (cm) runTextReplacement(cm, this);
      },
    });
  }

  async activateAiChatView(): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null =
      workspace.getLeavesOfType(VIEW_TYPE_AI_CHAT)[0] ?? null;
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({ type: VIEW_TYPE_AI_CHAT, active: true });
      }
    }
    if (leaf) {
      void workspace.revealLeaf(leaf);
    } else {
      new Notice('Could not open a sidebar for AI chat.');
    }
  }

  async loadSettings() {
    const raw = ((await this.loadData()) ?? {}) as Record<string, unknown>;
    const { ai, ...main } = raw;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, main);
    this.settings.starterSetHashes = { ...(this.settings.starterSetHashes ?? {}) };
    // Prompt folders used to default to _system/...; keep them if the vault never
    // saved a choice but still has prompts there.
    for (const [key, legacy] of Object.entries(LEGACY_PROMPT_FOLDERS)) {
      if (main[key] === undefined && legacy && (await this.app.vault.adapter.exists(legacy))) {
        (this.settings as unknown as Record<string, unknown>)[key] = legacy;
      }
    }
    // Deep-copy arrays so users mutating them don't corrupt DEFAULT_SETTINGS
    this.settings.textReplacements = Array.isArray(this.settings.textReplacements)
      ? this.settings.textReplacements.map((r) => ({ ...r }))
      : [];
    this.settings.disabledCommands = Array.isArray(this.settings.disabledCommands)
      ? [...this.settings.disabledCommands]
      : [];
    this.aiSettings = mergeAiSettings(ai);
  }

  async saveSettings() {
    // Read-merge-write so we don't clobber other keys in data.json
    // (e.g. customTablesCache, tagTallyViewState) written by other features.
    const existing = ((await this.loadData()) ?? {}) as Record<string, unknown>;
    await this.saveData({ ...existing, ...this.settings, ai: this.aiSettings });
  }

  async saveAiSettings() {
    // Read-merge-write so we don't clobber other keys in data.json
    // (e.g. customTablesCache, tagTallyViewState) written by other features.
    const existing = ((await this.loadData()) ?? {}) as Record<string, unknown>;
    await this.saveData({ ...existing, ...this.settings, ai: this.aiSettings });
  }

  /**
   * Load custom tables from the configured folder
   */
  async loadCustomTables(): Promise<void> {
    const tableStore = getTableStore();
    await tableStore.loadCustomTables(this.app, this.settings.customTablesFolder);
  }

  /**
   * Reload custom tables (called when settings change)
   */
  async reloadCustomTables(): Promise<void> {
    await this.loadCustomTables();
  }

  /**
   * Reload system prompts (called when settings change)
   */
  async reloadSystemPrompts(): Promise<void> {
    await this.promptManager.refresh();
  }

  /**
   * Reload GM personalities (called when settings change)
   */
  async reloadGmPersonalities(): Promise<void> {
    await this.gmPromptManager.refresh();
  }

  /**
   * Reload global always-on prompts (called when settings change)
   */
  async reloadGlobalPrompts(): Promise<void> {
    await this.globalPromptManager.refresh();
  }

  processInlineCommands = async (el: HTMLElement, ctx: MarkdownPostProcessorContext): Promise<void> => {
    // Use querySelectorAll to find all code elements, including nested ones
    // Also check if the element itself is a code element
    const nodeList: HTMLElement[] = [];
    if (el.tagName === 'CODE') {
      nodeList.push(el);
    }
    const nestedCodes = el.querySelectorAll('code');
    nestedCodes.forEach((code) => {
      if (!nodeList.includes(code as HTMLElement)) {
        nodeList.push(code as HTMLElement);
      }
    });

    if (!nodeList.length) {
      return;
    }
    const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
    if (!(file instanceof TFile)) {
      return;
    }
    const section = ctx.getSectionInfo(el);

    // Use section info if available, otherwise use fallback values
    // This allows commands to work in all markdown contexts (lists, headers, blockquotes, etc.)
    const lineStart = section?.lineStart ?? 0;
    const lineEnd = section?.lineEnd ?? 9999;
    const indexMap = {
      dice: 0,
      roll: 0,
      random: 0,
      pick: 0,
      custom: 0,
      customRandom: 0,
      tag: 0,
      sentence: 0,
      resolve: 0,
    };

    for (let i = 0; i < nodeList.length; i++) {
      const node = nodeList[i];
      const innerText = node.innerText.trim();
      if (!innerText) continue;

      const mdText = `\`${innerText}\``;
      if (isCommandOff(this.settings, mdText)) continue;

      // Handle dice:1d6 or dice: 1d6
      if (DICE_REGEX.test(mdText)) {
        const widget = new DiceWidget({
          app: this.app,
          file: file,
          lineStart: lineStart,
          lineEnd: lineEnd,
          index: indexMap.dice++,
          originalText: mdText,
        });
        node.replaceWith(widget.toDOM());
      }

      // Handle roll:1d6 or roll: 1d6
      if (ROLL_REGEX.test(mdText)) {
        const widget = new RollWidget({
          app: this.app,
          file: file,
          lineStart: lineStart,
          lineEnd: lineEnd,
          index: indexMap.roll++,
          originalText: mdText,
        });
        void widget.toDOM().then((el) => {
          node.replaceWith(el);
        });
      }

      // Handle random:table-name or random: table-name
      if (RANDOM_REGEX.test(mdText)) {
        const widget = new RandomWidget({
          app: this.app,
          file: file,
          lineStart: lineStart,
          lineEnd: lineEnd,
          index: indexMap.random++,
          originalText: mdText,
        });
        node.replaceWith(widget.toDOM());
      }

      // Handle pick:table-name or pick: table-name
      if (PICK_REGEX.test(mdText)) {
        const widget = new PickWidget({
          app: this.app,
          file: file,
          lineStart: lineStart,
          lineEnd: lineEnd,
          index: indexMap.pick++,
          originalText: mdText,
        });
        void widget.toDOM().then((el) => {
          node.replaceWith(el);
        });
      }

      // Handle custom {table-name} or custom {table-name} {nested-table}
      if (CUSTOM_REGEX.test(mdText)) {
        const widget = new CustomWidget({
          app: this.app,
          file: file,
          lineStart: lineStart,
          lineEnd: lineEnd,
          index: indexMap.custom++,
          originalText: mdText,
        });
        void widget.toDOM().then((el) => {
          node.replaceWith(el);
        });
      }

      // Handle custom-random:table-name or custom-random: table-name
      if (CUSTOM_RANDOM_REGEX.test(mdText)) {
        // For reading view, we need to create a simple display widget
        // The live preview extension handles the interactive widget
        const store = getTableStore();
        try {
          const match = mdText.match(CUSTOM_RANDOM_REGEX);
          if (match) {
            const tableName = match[1].trim();
            const roll = vaultRollInline(tableName, file.path) ?? (() => {
              const tableResult = store.random(tableName);
              return { result: tableResult.result, output: tableResult.roll.output };
            })();
            const formatted = `${roll.result} ← _(${roll.output})_`;
            const el = activeDocument.createElement('span');
            el.textContent = formatted;
            node.replaceWith(el);
          }
        } catch (error) {
          console.error('Error rolling on custom-random table:', error);
        }
      }

      // Handle tag:(type) T(tier) (Tag information) %(tally)
      if (TAG_REGEX.test(mdText)) {
        const widget = new TagWidget({
          app: this.app,
          file: file,
          lineStart: lineStart,
          lineEnd: lineEnd,
          index: indexMap.tag++,
          originalText: mdText,
        });
        node.replaceWith(widget.toDOM());
      }

      // Handle sentence:(type) or sentence: type
      if (SENTENCE_REGEX.test(mdText)) {
        const widget = new SentenceWidget({
          app: this.app,
          file: file,
          lineStart: lineStart,
          lineEnd: lineEnd,
          index: indexMap.sentence++,
          originalText: mdText,
        });
        void widget.toDOM().then((el) => {
          node.replaceWith(el);
        });
      }

      // Handle resolve:type … (hyphenated slugs, level, +/- for oracle/insights/secrets)
      if (RESOLVE_REGEX.test(mdText)) {
        const widget = new ResolveWidget({
          app: this.app,
          file: file,
          lineStart: lineStart,
          lineEnd: lineEnd,
          index: indexMap.resolve++,
          originalText: mdText,
        });
        void widget.toDOM().then((el) => {
          node.replaceWith(el);
        });
      }

      // Handle ai:* commands (with optional :gm-name)
      if (AI_REGEX.test(mdText)) {
        const pill = activeDocument.createElement('span');
        pill.className = 'tag-tally-ai-pending';
        pill.textContent = 'AI generating…';
        node.replaceWith(pill);
        void this.kickOffReadingViewAi(file, mdText);
      }
    }
  };

  /** Reading-view path: load file content via cachedRead, locate the backtick by indexOf, build the prompt snapshot, and fire kickOffAi. */
  private async kickOffReadingViewAi(file: TFile, mdText: string): Promise<void> {
    const m = mdText.match(AI_REGEX);
    if (!m) return;
    const rawCommand = m[1].toLowerCase();
    if (!isAiCommand(rawCommand)) return;
    const command: AiCommand = rawCommand;

    let fileContent: string;
    try {
      fileContent = await this.app.vault.cachedRead(file);
    } catch {
      return;
    }
    const pos = fileContent.indexOf(mdText);
    if (pos === -1) return;

    const snapshot = spliceMarker(fileContent, pos, mdText.length, command);
    await kickOffAi({
      plugin: this,
      file,
      originalBacktick: mdText,
      position: pos,
      documentSnapshot: snapshot,
    });
  }

  processAllPreviewPanes() {
    // Process both reading view and preview mode
    const allPanes = activeDocument.querySelectorAll('.markdown-preview-view, .markdown-reading-view');

    allPanes.forEach((pane) => {
      // Try multiple selectors to find code elements
      const codeElements1 = pane.querySelectorAll('code');
      const codeElements2 = pane.querySelectorAll(
        'p code, li code, h1 code, h2 code, h3 code, h4 code, h5 code, h6 code, blockquote code',
      );

      // Use the most specific selector that finds elements
      const codeElements = codeElements2.length > 0 ? codeElements2 : codeElements1;

      const activeFile = this.app.workspace.getActiveFile();
      if (!activeFile) {
        return;
      }

      let diceIndex = 0;
      let rollIndex = 0;
      let randomIndex = 0;
      let pickIndex = 0;
      let customIndex = 0;
      let tagIndex = 0;
      let sentenceIndex = 0;
      let resolveIndex = 0;

      codeElements.forEach((codeEl) => {
        const codeElement = codeEl as HTMLElement;

        // Skip if already processed
        if (
          codeElement.closest(
            '.tag-tally-dice, .tag-tally-roll, .tag-tally-random, .tag-tally-pick, .tag-tally-custom, .tag-tally-tag, .tag-tally-sentence',
          ) ||
          codeElement.parentElement?.classList.contains('tag-tally-dice') ||
          codeElement.parentElement?.classList.contains('tag-tally-roll') ||
          codeElement.parentElement?.classList.contains('tag-tally-random') ||
          codeElement.parentElement?.classList.contains('tag-tally-pick') ||
          codeElement.parentElement?.classList.contains('tag-tally-custom') ||
          codeElement.parentElement?.classList.contains('tag-tally-tag') ||
          codeElement.parentElement?.classList.contains('tag-tally-sentence')
        ) {
          return;
        }

        const innerText = codeElement.innerText.trim();
        if (!innerText) return;

        const mdText = `\`${innerText}\``;
        if (isCommandOff(this.settings, mdText)) return;

        // Process dice widgets
        if (DICE_REGEX.test(mdText)) {
          const widget = new DiceWidget({
            app: this.app,
            file: activeFile,
            lineStart: 0,
            lineEnd: 9999,
            index: diceIndex++,
            originalText: mdText,
          });
          codeElement.replaceWith(widget.toDOM());
        }

        // Process roll widgets
        if (ROLL_REGEX.test(mdText)) {
          const widget = new RollWidget({
            app: this.app,
            file: activeFile,
            lineStart: 0,
            lineEnd: 9999,
            index: rollIndex++,
            originalText: mdText,
          });
          void widget.toDOM().then((el) => {
            codeElement.replaceWith(el);
          });
        }

        // Process tag widgets
        if (TAG_REGEX.test(mdText)) {
          const widget = new TagWidget({
            app: this.app,
            file: activeFile,
            lineStart: 0,
            lineEnd: 9999,
            index: tagIndex++,
            originalText: mdText,
          });
          codeElement.replaceWith(widget.toDOM());
        }

        // Process sentence widgets
        if (SENTENCE_REGEX.test(mdText)) {
          const widget = new SentenceWidget({
            app: this.app,
            file: activeFile,
            lineStart: 0,
            lineEnd: 9999,
            index: sentenceIndex++,
            originalText: mdText,
          });
          void widget.toDOM().then((el) => {
            codeElement.replaceWith(el);
          });
        }

        // Process resolve:… widgets
        if (RESOLVE_REGEX.test(mdText)) {
          const widget = new ResolveWidget({
            app: this.app,
            file: activeFile,
            lineStart: 0,
            lineEnd: 9999,
            index: resolveIndex++,
            originalText: mdText,
          });
          void widget.toDOM().then((el) => {
            codeElement.replaceWith(el);
          });
        }

        // Process ai:* widgets
        if (AI_REGEX.test(mdText)) {
          const pill = activeDocument.createElement('span');
          pill.className = 'tag-tally-ai-pending';
          pill.textContent = 'AI generating…';
          codeElement.replaceWith(pill);
          void this.kickOffReadingViewAi(activeFile, mdText);
        }

        // Process random widgets
        if (RANDOM_REGEX.test(mdText)) {
          const widget = new RandomWidget({
            app: this.app,
            file: activeFile,
            lineStart: 0,
            lineEnd: 9999,
            index: randomIndex++,
            originalText: mdText,
          });
          codeElement.replaceWith(widget.toDOM());
        }

        // Process pick widgets
        if (PICK_REGEX.test(mdText)) {
          const widget = new PickWidget({
            app: this.app,
            file: activeFile,
            lineStart: 0,
            lineEnd: 9999,
            index: pickIndex++,
            originalText: mdText,
          });
          void widget.toDOM().then((el) => {
            codeElement.replaceWith(el);
          });
        }

        // Process custom widgets
        if (CUSTOM_REGEX.test(mdText)) {
          const widget = new CustomWidget({
            app: this.app,
            file: activeFile,
            lineStart: 0,
            lineEnd: 9999,
            index: customIndex++,
            originalText: mdText,
          });
          void widget.toDOM().then((el) => {
            codeElement.replaceWith(el);
          });
        }

        // Process custom-random widgets
        if (CUSTOM_RANDOM_REGEX.test(mdText)) {
          const store = getTableStore();
          try {
            const match = mdText.match(CUSTOM_RANDOM_REGEX);
            if (match) {
              const tableName = match[1].trim();
              const tableResult = store.random(tableName);
              const formatted = `${tableResult.result} ← _(${tableResult.roll.output})_`;
              const el = activeDocument.createElement('span');
              el.textContent = formatted;
              codeElement.replaceWith(el);
            }
          } catch (error) {
            console.error('Error rolling on custom-random table:', error);
          }
        }
      });
    });
  }

  async activateTagTallyView() {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = null;

    // Check if the view already exists
    workspace.getLeavesOfType(VIEW_TYPE_TAG_TALLY).forEach((existingLeaf) => {
      leaf = existingLeaf;
    });

    if (!leaf) {
      // Create a new leaf in the left sidebar
      leaf = workspace.getLeftLeaf(false);
      await leaf.setViewState({ type: VIEW_TYPE_TAG_TALLY, active: true });
    }

    await workspace.revealLeaf(leaf);
  }

  async activateDocumentationView() {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = null;

    // Check if the view already exists
    workspace.getLeavesOfType(VIEW_TYPE_DOCUMENTATION).forEach((existingLeaf) => {
      leaf = existingLeaf;
    });

    if (!leaf) {
      // Create a new leaf in the right sidebar
      leaf = workspace.getRightLeaf(false);
      await leaf.setViewState({ type: VIEW_TYPE_DOCUMENTATION, active: true });
    }

    await workspace.revealLeaf(leaf);
  }

  async openMarkdownFileInSidebar(): Promise<void> {
    try {
      // Get all markdown files from the vault
      const files = this.app.vault.getMarkdownFiles();

      if (files.length === 0) {
        new Notice('No markdown files found in vault');
        return;
      }

      // Create and open the file picker modal
      const modal = new MarkdownFilePickerModal(this.app, files);
      const selectedFile = await modal.openAndGetFile();

      if (selectedFile) {
        await this.activateMarkdownNoteView(selectedFile.path);
      }
    } catch (error) {
      console.error('Error opening markdown file picker:', error);
      new Notice('Error opening file picker');
    }
  }

  async activateMarkdownNoteView(filePath: string): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = null;

    // Check if the view already exists
    workspace.getLeavesOfType(VIEW_TYPE_MARKDOWN_NOTE).forEach((existingLeaf) => {
      leaf = existingLeaf;
    });

    if (!leaf) {
      // Create a new leaf in the right sidebar
      leaf = workspace.getRightLeaf(false);
      await leaf.setViewState({
        type: VIEW_TYPE_MARKDOWN_NOTE,
        active: true,
        state: { filePath: filePath },
      });
    } else {
      // Update existing view with new file path
      const view = leaf.view;
      if (view instanceof MarkdownNoteView) {
        await view.setFilePath(filePath);
      } else {
        // If view isn't loaded yet, set the state
        await leaf.setViewState({
          type: VIEW_TYPE_MARKDOWN_NOTE,
          active: true,
          state: { filePath: filePath },
        });
      }
    }

    await workspace.revealLeaf(leaf);
  }

  async createCharacterSheet(): Promise<void> {
    // Character sheet template
    const characterTemplate = `**Name** is a \\[descriptor] \\[species] \\[type] who \\[does something].

**Reach**
* Magic: (world + species + type + specialty, if you can use or learn magic)
* Tech: (world + species + type + specialty)
* Status: (world + species + type + specialty) (\\[Above Means/At Means/Below Means]) - \\[In Debt?]
* Reputation: 0

**Childhood**
* (flaw)
* (background)
* ?
* ?

**Adolescent**
* (flaw)
* (background)
* ?
* ?

**Young Adult**
* (flaw)
* (background)
* (occupation)
* ?
* ?

**Descriptor**
* ?

**Species**
* (species sentence)
\t* Magic: \\[Can use / Can learn / Cannot use] \\[Aspects] Aspects.
\t* Reach: (Magic/Tech/Status +1 or -1)
\t* Languages: Common, ?
\t* ?
\t* ?

**Type**
* **Name** is a \\[descriptor] \\[type] who \\[specializes in]
\t* Reach: (Magic/Tech/Status +1 or -1)
\t* (flaw)
\t* ?
\t* ?

**Specialty**
* (does something)
\t* Reach: (Magic/Tech/Status +1 or -1)
\t* ?
\t* ?

**Wounds**
Strain \`boxes:0/5\`
Lingering Trauma \`boxes:0/3\`
Debilitating Injury \`boxes:0/2\`
Lasting Scars \`boxes:0/1\`
* (wound sentence)

**Gear**
* (weapon) (weapon sentence)
* (armor) (armor sentence)
* Tier 1 Belt Pouch
\t1. (item sentence)
\t2. ?
\t3. ?
* Tier 1 Backpack
\t1. (item sentence)
\t2. ?
\t3. ?
\t4. ?
\t5. ?
\t6. ?
\t7. ?
* Tier 1 Resource Bag
\t1. (resource sentence) (stack: x)
\t2. ? (stack: x)
\t3. ? (stack: x)
\t4. ? (stack: x)

**Spells**
* (spell sentence) (Tier X → Level X) **Mastery**

**Character Arcs**
* **Name** is \\[verb] \\[adjective] \\[noun]
\t* (return to) for (reward)
\t* (location found)
\t* (insight)

**Quests**
* \\[verb] \\[adjective] \\[noun] → \`boxes:0/5\`
\t* (return to) for (reward)
\t* (location found)
\t* (insight)

**Relationships**
* (npc sentence) → \\[relationship] (+/- step): known how?

**Factions**
* (faction sentence) → \\[relationship] (+/- step): (known how?)

**Known Locations**
* \\[Residence] - (location sentence)
* \\[Place of Employment] - (location sentence)
`;

    try {
      // Prompt for filename
      const filename = await new Promise<string>((resolve) => {
        const input = activeDocument.createElement('input');
        input.type = 'text';
        input.placeholder = 'Character Name';
        input.setCssStyles({ width: '100%', padding: '8px', marginBottom: '10px' });

        const modal = activeDocument.createElement('div');
        modal.setCssStyles({
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: 'var(--background-primary)',
          border: '1px solid var(--background-modifier-border)',
          borderRadius: '8px',
          padding: '20px',
          zIndex: '10000',
          minWidth: '300px',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
        });

        const title = activeDocument.createElement('div');
        title.textContent = 'Create Character Sheet';
        title.setCssStyles({ fontWeight: 'bold', marginBottom: '10px', fontSize: '16px' });

        const buttonContainer = activeDocument.createElement('div');
        buttonContainer.setCssStyles({ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '10px' });

        const createButton = activeDocument.createElement('button');
        createButton.textContent = 'Create';
        createButton.className = 'mod-cta';
        createButton.setCssStyles({ padding: '6px 12px' });

        const cancelButton = activeDocument.createElement('button');
        cancelButton.textContent = 'Cancel';
        cancelButton.setCssStyles({ padding: '6px 12px' });

        const handleCreate = () => {
          const name = input.value.trim() || 'Character';
          const sanitizedName = name.replace(/[<>:"/\\|?*]/g, ''); // Remove invalid filename characters
          resolve(sanitizedName);
          activeDocument.body.removeChild(modal);
        };

        const handleCancel = () => {
          resolve('');
          activeDocument.body.removeChild(modal);
        };

        createButton.addEventListener('click', handleCreate);
        cancelButton.addEventListener('click', handleCancel);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            handleCreate();
          } else if (e.key === 'Escape') {
            handleCancel();
          }
        });

        modal.appendChild(title);
        modal.appendChild(input);
        buttonContainer.appendChild(cancelButton);
        buttonContainer.appendChild(createButton);
        modal.appendChild(buttonContainer);
        activeDocument.body.appendChild(modal);
        input.focus();
      });

      if (!filename) {
        return; // User cancelled
      }

      // Determine file path
      const activeFile = this.app.workspace.getActiveFile();
      let filePath: string;

      if (activeFile) {
        // Create in same folder as active file
        const folder = activeFile.parent?.path || '';
        filePath = folder ? `${folder}/${filename}.md` : `${filename}.md`;
      } else {
        // Create in vault root
        filePath = `${filename}.md`;
      }

      // Check if file already exists
      const existingFile = this.app.vault.getAbstractFileByPath(filePath);
      if (existingFile) {
        new Notice(`File "${filePath}" already exists. Please choose a different name.`);
        return;
      }

      // Create the file
      const file = await this.app.vault.create(filePath, characterTemplate);

      // Open the file in a new leaf
      const leaf = this.app.workspace.getLeaf(true);
      await leaf.openFile(file);

      new Notice(`Character sheet "${filename}" created successfully!`);
    } catch (error) {
      console.error('Error creating character sheet:', error);
      new Notice(`Error creating character sheet: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  onunload() {
    setVaultContent(null);
    // Abort any in-flight inline AI commands so they don't outlive the plugin.
    for (const controller of this.inflightAi.values()) {
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }
    this.inflightAi.clear();

    // Views are not detached here: Obsidian restores user leaf placement on
    // reload, and detaching in onunload resets it (obsidianmd/detach-leaves).
  }
}
