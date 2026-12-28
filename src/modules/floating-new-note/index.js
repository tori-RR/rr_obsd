'use strict';

const { setIcon } = require('obsidian');
const { createNote } = require('./create-note');
const { renderSettings } = require('./settings');

class FloatingNewNoteModule {
  constructor(host, settings, persist) {
    this.host = host;
    this.settings = settings;
    this.persist = persist;
    this.buttons = new Map();
    this.unloaded = false;
  }

  async onload() {
    this.unloaded = false;
    this.host.registerEvent(
      this.host.app.workspace.on("layout-change", () => this.injectAll())
    );
    this.host.registerEvent(
      this.host.app.workspace.on("resize", () => this.injectAll())
    );
    this.host.app.workspace.onLayoutReady(() => this.injectAll());
  }

  injectAll() {
    if (this.unloaded) return;
    if (typeof this.host.app.workspace.getLeavesOfType !== "function") return;
    if (!this.settings.enabled) {
      this.removeAll();
      return;
    }
    const leaves = this.host.app.workspace.getLeavesOfType("markdown");
    const containers = new Set(leaves.map((leaf) => leaf.containerEl).filter(Boolean));
    for (const [container, fab] of this.buttons) {
      if (!containers.has(container)) {
        fab.remove();
        this.buttons.delete(container);
      }
    }
    for (const leaf of leaves) {
      const container = leaf.containerEl;
      if (!container) continue;
      if (this.buttons.get(container)?.parentElement === container) {
        this.updateStyles(container);
        continue;
      }
      this.inject(container);
    }
  }

  inject(container) {
    if (this.unloaded || !this.settings.enabled) return;
    this.buttons.get(container)?.remove();
    const fab = container.createDiv({ cls: "fab-container" });
    this.buttons.set(container, fab);
    const btn = fab.createDiv({ cls: "fab-btn" });
    setIcon(btn, this.settings.icon);
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.unloaded || !this.settings.enabled) return;
      await createNote(this.host.app, this.settings);
    });
    this.updateStyles(container);
  }

  updateStyles(container) {
    const fab = this.buttons.get(container);
    if (!fab) return;
    const { opacity, hoverBlend, btnOpacity } = this.settings;
    const hoverOpacity = opacity + (btnOpacity - opacity) * hoverBlend;
    const activeOpacity = Math.max(btnOpacity, opacity);
    fab.style.setProperty("--fab-zone", `${this.settings.zoneSize}px`);
    fab.style.setProperty("--fab-size", `${this.settings.fabSize}px`);
    fab.style.setProperty("--fab-offset-x", `${this.settings.fabOffsetX}px`);
    fab.style.setProperty("--fab-offset-y", `${this.settings.fabOffsetY}px`);
    fab.style.setProperty("--fab-opacity", `${opacity}`);
    fab.style.setProperty("--fab-hover-opacity", `${hoverOpacity}`);
    fab.style.setProperty("--fab-active-opacity", `${activeOpacity}`);
    fab.style.setProperty("--fab-hover-scale", `${this.settings.debugHoverScale}`);
    fab.style.setProperty("--fab-active-scale", `${this.settings.debugActiveScale}`);
    const btn = fab.querySelector(".fab-btn");
    if (btn && this.settings.icon) {
      setIcon(btn, this.settings.icon);
    }
  }

  removeAll() {
    for (const fab of this.buttons.values()) fab.remove();
    this.buttons.clear();
  }

  onunload() {
    this.unloaded = true;
    this.removeAll();
  }

  renderSettings(containerEl, rerender) {
    renderSettings(this, containerEl, rerender);
  }
}

module.exports = { FloatingNewNoteModule };
