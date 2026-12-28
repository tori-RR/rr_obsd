'use strict';

const { PluginSettingTab, normalizePath } = require('obsidian');
const { DEFAULTS: trn } = require('./modules/table-row-number/settings');
const { DEFAULTS: fnn } = require('./modules/floating-new-note/settings');
const { DEFAULTS: vw } = require('./modules/vault-watch/settings');

async function loadSettings(plugin) {
  const stored = await plugin.loadData();
  plugin.settings = {
    trn: { ...trn, ...stored?.trn },
    fnn: { ...fnn, ...stored?.fnn },
    vw: { ...vw, ...stored?.vw }
  };
  await migrateLegacySettings(plugin, stored == null);
}

// 一次性迁移：首次安装时读取旧独立插件（table-row-number / floating-new-note）的 data.json。
async function migrateLegacySettings(plugin, freshInstall) {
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
    if (trn) { plugin.settings.trn = { ...plugin.settings.trn, ...trn }; migrated = true; }
    const fnn = await readJson('floating-new-note');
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
    const rerender = () => this.display();
    containerEl.empty();

    containerEl.createEl('h2', { text: '表格行号 · Table Row Number' });
    plugin.trn.renderSettings(containerEl, rerender);

    containerEl.createEl('hr');
    containerEl.createEl('h2', { text: '悬浮新建笔记 · Floating New Note' });
    plugin.fnn.renderSettings(containerEl);

    containerEl.createEl('hr');
    containerEl.createEl('h2', { text: 'NAS 原生监听 · Vault Watch' });
    plugin.vw.renderSettings(containerEl, rerender);
  }
}

module.exports = { loadSettings, RRObsdSettingTab };
