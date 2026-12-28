'use strict';

const { Notice } = require('obsidian');
const { FONT_PRESETS } = require('./fonts');
const { applyStyle, removeStyle } = require('./styles');
const { startAutoSize, stopAutoSize, resizeAll } = require('./auto-size');
const { renderSettings } = require('./settings');

class TableRowNumberModule {
  constructor(host, settings, persist) {
    this.host = host;
    this.settings = settings;
    this.persist = persist;
    this._fontsCache = null;
  }

  async onload() {
    this.unloaded = false;
    this.reapply();
    this.addRibbonToggle();
    this.host.addCommand({
      id: "toggle-table-row-number",
      name: "切换表格行号显示",
      callback: () => this.toggleEnabled()
    });
  }

  onunload() {
    this.unloaded = true;
    removeStyle(this);
    stopAutoSize(this);
  }

  addRibbonToggle() {
    this.ribbonIconEl = this.host.addRibbonIcon("list-ordered", "切换表格行号显示",
      () => this.toggleEnabled());
    this.updateRibbonState();
  }

  updateRibbonState() {
    if (this.unloaded || !this.ribbonIconEl) return;
    this.ribbonIconEl.addClass("rr-trn-toggle");
    if (this.settings.enabled) {
      this.ribbonIconEl.addClass("is-active");
      this.ribbonIconEl.setAttribute("aria-label", "表格行号：已开启");
    } else {
      this.ribbonIconEl.removeClass("is-active");
      this.ribbonIconEl.setAttribute("aria-label", "表格行号：已关闭");
    }
  }

  async toggleEnabled() {
    if (this.unloaded) return;
    this.settings.enabled = !this.settings.enabled;
    await this.persist();
    if (this.unloaded) return;
    this.reapply();
    this.updateRibbonState();
    new Notice(this.settings.enabled ? "表格行号：已开启" : "表格行号：已关闭", 1500);
  }

  reapply() {
    if (this.unloaded) return;
    applyStyle(this);
    if (!this.settings.enabled) stopAutoSize(this);
    else if (!this.observer) startAutoSize(this);
    else resizeAll(this.settings);
  }

  renderSettings(containerEl) {
    renderSettings(this, containerEl);
  }
}

module.exports = { TableRowNumberModule, TABLE_ROW_NUMBER_PRESETS: FONT_PRESETS };
