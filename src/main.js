'use strict';

const { createSettingsWriter } = require('./settings-writer');
const { Plugin, Notice } = require('obsidian');
const { loadSettings, RRObsdSettingTab } = require('./settings');
const { VaultWatchModule } = require('./modules/vault-watch');
const { TableRowNumberModule } = require('./modules/table-row-number');
const { FloatingNewNoteModule } = require('./modules/floating-new-note');

module.exports = class RRObsdToolbox extends Plugin {
  async onload() {
    const generation = this.loadGeneration = Symbol();
    const current = () => this.loadGeneration === generation;
    await loadSettings(this, current);
    if (!current()) return;

    this.writer = createSettingsWriter(
      () => this.saveData(this.settings),
      (_, retrying) => new Notice(retrying ? '工具箱设置未保存，正在自动重试。' : '工具箱设置未保存，请检查仓库连接和写入权限。')
    );
    const persist = this.writer.schedule;
    this.trn = new TableRowNumberModule(this, this.settings.trn, persist);
    this.fnn = new FloatingNewNoteModule(this, this.settings.fnn, persist);
    this.vw = new VaultWatchModule(this, this.settings.vw, persist);

    this.addSettingTab(new RRObsdSettingTab(this.app, this));
    for (const feature of [this.trn, this.fnn, this.vw]) {
      if (!current()) return;
      await feature.onload();
    }
  }

  onunload() {
    this.loadGeneration = null;
    this.trn?.onunload();
    this.fnn?.onunload();
    this.vw?.onunload();
    void this.writer?.close();
  }
};
