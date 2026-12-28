'use strict';

const { PluginSettingTab, normalizePath } = require('obsidian');
const { DEFAULTS: trn } = require('./modules/table-row-number/settings');
const { DEFAULTS: fnn } = require('./modules/floating-new-note/settings');
const { DEFAULTS: vw } = require('./modules/vault-watch/settings');

async function loadSettings(plugin, current) {
  const stored = await plugin.loadData();
  if (!current()) return;
  plugin.settings = {
    trn: { ...trn, ...stored?.trn },
    fnn: { ...fnn, ...stored?.fnn },
    vw: { ...vw, ...stored?.vw }
  };
  await migrateLegacySettings(plugin, stored == null, current);
}

// 一次性迁移：首次安装时读取旧独立插件（table-row-number / floating-new-note）的 data.json。
async function migrateLegacySettings(plugin, freshInstall, current) {
  if (!freshInstall) return;
  try {
    const adapter = plugin.app.vault.adapter;
    if (typeof adapter?.read !== 'function') return;
    const configDir = plugin.app.vault.configDir;
    const readJson = async (id) => {
      try { return JSON.parse(await adapter.read(normalizePath(`${configDir}/plugins/${id}/data.json`))); }
      catch { return null; }
    };
    let migrated = false;
    const trn = await readJson('table-row-number');
    if (!current()) return;
    if (trn) { plugin.settings.trn = { ...plugin.settings.trn, ...trn }; migrated = true; }
    const fnn = await readJson('floating-new-note');
    if (!current()) return;
    if (fnn) { plugin.settings.fnn = { ...plugin.settings.fnn, ...fnn }; migrated = true; }
    if (migrated) await plugin.saveData(plugin.settings);
  } catch (error) {
    console.warn('[RR Obsd] legacy settings migration skipped:', error);
  }
}

class RRObsdSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  hide() {
    this.plugin.vw.updatePanel = null;
    void this.plugin.writer?.flush();
  }

  display() {
    const { containerEl, plugin } = this;
    const rerender = () => {
      if (!plugin.vw.unloaded && containerEl.isConnected) this.display();
    };
    const expanded = new Set(Array.from(containerEl.querySelectorAll('details[data-rr-group][open]'),
      item => item.dataset.rrGroup));
    const top = containerEl.scrollTop;
    plugin.vw.updatePanel = null;
    containerEl.empty();
    for (const [title, feature] of [['表格行号', plugin.trn], ['悬浮新建笔记', plugin.fnn], ['Vault Watch', plugin.vw]]) {
      const section = containerEl.createEl('section', { cls: 'rr-settings-section' });
      section.createEl('h2', { text: title });
      feature.renderSettings(section, rerender);
    }
    for (const item of containerEl.querySelectorAll('details[data-rr-group]')) {
      if (expanded.has(item.dataset.rrGroup)) item.open = true;
    }
    plugin.vw.updatePanel?.();
    containerEl.scrollTop = top;
  }
}

module.exports = { loadSettings, RRObsdSettingTab };
