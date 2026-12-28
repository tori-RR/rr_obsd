'use strict';

const { Plugin } = require('obsidian');
const { loadSettings, RRObsdSettingTab } = require('./settings');
const { VaultWatchModule } = require('./modules/vault-watch');
const { TableRowNumberModule } = require('./modules/table-row-number');
const { FloatingNewNoteModule } = require('./modules/floating-new-note');

module.exports = class RRObsdToolbox extends Plugin {
  async onload() {
    await loadSettings(this);

    const persist = () => this.saveData(this.settings);
    this.trn = new TableRowNumberModule(this, this.settings.trn, persist);
    this.fnn = new FloatingNewNoteModule(this, this.settings.fnn, persist);
    this.vw = new VaultWatchModule(this, this.settings.vw, persist);

    this.addSettingTab(new RRObsdSettingTab(this.app, this));
    await this.trn.onload();
    await this.fnn.onload();
    await this.vw.onload();
  }

  onunload() {
    this.trn?.onunload();
    this.fnn?.onunload();
    this.vw?.onunload();
  }
};
