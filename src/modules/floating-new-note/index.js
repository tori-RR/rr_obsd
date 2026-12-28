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
    this.cleanup = new Map();
    this.icons = new WeakMap();
    this.unloaded = false;
  }

  async onload() {
    this.unloaded = false;
    this.host.app.workspace.onLayoutReady(() => this.syncEnabled());
  }

  syncEnabled() {
    if (this.unloaded) return;
    const workspace = this.host.app.workspace;
    if (!this.settings.enabled) {
      this.releaseListeners();
      this.removeAll();
      return;
    }
    this.refs ??= ['layout-change', 'resize', 'window-open', 'window-close']
      .map(name => workspace.on(name, () => this.injectAll()));
    this.injectAll();
  }

  releaseListeners() {
    for (const ref of this.refs || []) this.host.app.workspace.offref?.(ref);
    this.refs = null;
  }

  detach(container) {
    this.cleanup.get(container)?.();
    this.cleanup.delete(container);
    this.buttons.get(container)?.remove();
    this.buttons.delete(container);
  }

  injectAll() {
    if (this.unloaded) return;
    if (typeof this.host.app.workspace.getLeavesOfType !== "function") return;
    if (!this.settings.enabled) {
      this.removeAll();
      return;
    }
    const leaves = this.host.app.workspace.getLeavesOfType("markdown")
      .filter(leaf => !leaf.containerEl?.ownerDocument?.defaultView?.closed);
    const containers = new Set(leaves.map((leaf) => leaf.containerEl).filter(Boolean));
    for (const container of this.buttons.keys()) {
      if (!containers.has(container)) {
        this.detach(container);
      }
    }
    for (const leaf of leaves) {
      const container = leaf.containerEl;
      if (!container) continue;
      if (this.buttons.get(container)?.parentElement === container) {
        continue;
      }
      this.inject(container, leaf);
    }
  }

  inject(container, leaf) {
    if (this.unloaded || !this.settings.enabled) return;
    this.detach(container);
    const fab = container.createDiv({ cls: "rr-fab-container" });
    this.buttons.set(container, fab);
    const btn = fab.createDiv({ cls: "rr-fab-btn" });
    const current = () => !this.unloaded && this.settings.enabled && this.buttons.get(container) === fab &&
      fab.parentElement === container && container.isConnected !== false && !container.ownerDocument?.defaultView?.closed;
    let creating = false;
    const click = async e => {
      e.preventDefault();
      e.stopPropagation();
      if (creating || !current()) return;
      creating = true;
      try { await createNote(this.host.app, this.settings, current, leaf); }
      finally { creating = false; }
    };
    // The zone is transparent to mouse input. Observe pointer motion on the pane.
    const move = e => {
      const box = container.getBoundingClientRect();
      const size = this.settings.zoneSize;
      fab.classList.toggle('rr-fab-near', e.clientX >= box.left && e.clientX <= box.left + size &&
        e.clientY <= box.bottom && e.clientY >= box.bottom - size);
    };
    const leave = () => fab.classList.remove('rr-fab-near');
    container.addEventListener('pointermove', move, { passive: true });
    container.addEventListener('pointerleave', leave);
    btn.addEventListener('click', click);
    this.cleanup.set(container, () => {
      container.removeEventListener?.('pointermove', move);
      container.removeEventListener?.('pointerleave', leave);
      btn.removeEventListener?.('click', click);
    });
    this.updateStyles(container);
  }

  refreshStyles() {
    if (this.unloaded || !this.settings.enabled) return;
    for (const container of this.buttons.keys()) this.updateStyles(container);
  }

  updateStyles(container) {
    const fab = this.buttons.get(container);
    if (!fab) return;
    const { opacity, hoverBlend, btnOpacity } = this.settings;
    const hoverOpacity = opacity + (btnOpacity - opacity) * hoverBlend;
    const activeOpacity = Math.max(btnOpacity, opacity);
    fab.style.setProperty("--rr-fab-zone", `${this.settings.zoneSize}px`);
    fab.style.setProperty("--rr-fab-size", `${this.settings.fabSize}px`);
    fab.style.setProperty("--rr-fab-offset-x", `${this.settings.fabOffsetX}px`);
    fab.style.setProperty("--rr-fab-offset-y", `${this.settings.fabOffsetY}px`);
    fab.style.setProperty("--rr-fab-opacity", `${opacity}`);
    fab.style.setProperty("--rr-fab-hover-opacity", `${hoverOpacity}`);
    fab.style.setProperty("--rr-fab-active-opacity", `${activeOpacity}`);
    fab.style.setProperty("--rr-fab-hover-scale", `${this.settings.debugHoverScale}`);
    fab.style.setProperty("--rr-fab-active-scale", `${this.settings.debugActiveScale}`);
    const btn = fab.querySelector(".rr-fab-btn");
    if (btn && this.settings.icon && this.icons.get(btn) !== this.settings.icon) {
      this.icons.set(btn, this.settings.icon);
      setIcon(btn, this.settings.icon);
    }
  }

  removeAll() {
    for (const container of this.buttons.keys()) this.detach(container);
  }

  onunload() {
    this.unloaded = true;
    this.releaseListeners();
    this.removeAll();
  }

  renderSettings(containerEl) {
    renderSettings(this, containerEl);
  }
}

module.exports = { FloatingNewNoteModule };
