'use strict';
// Vault Watch — Windows 原生文件监听模块（自 obsidian-vault-watch v0.1.0 移植）。
// The index pipeline and clean-editor loading have separate cancellation guards.
const { Notice, normalizePath } = require('obsidian');
const path = require('node:path');
const { NativeBridge } = require('./native-bridge');
const { Reconciler } = require('./reconciler');
const { createApplyPath, indexedEntryMatches } = require('./obsidian-adapter');
const { EditorRefresh } = require('./editor-refresh');
const { DEFAULTS, LABELS, renderSettings } = require('./settings');
const { stopTimers, startTimers } = require('./scheduler');
const { safeCode } = require('./diagnostics');

class VaultWatchModule {
  constructor(host, settings, persist) {
    this.host = host;
    this.settings = settings;
    this.persist = persist;
    this.unloaded = false;
    this._activeTimer = null;
    this._safetyTimer = null;
    this.timerEpoch = 0;
    this.online = false;
  }

  async onload() {
    this.settings.debounceMs = Math.max(100, Math.min(1000, Number(this.settings.debounceMs) || DEFAULTS.debounceMs));
    this.settings.activeCheckSeconds = Math.max(0, Math.min(30, Number(this.settings.activeCheckSeconds ?? DEFAULTS.activeCheckSeconds) || 0));
    this.settings.safetyScanSeconds = Math.max(0, Math.min(600, Number(this.settings.safetyScanSeconds ?? DEFAULTS.safetyScanSeconds) || 0));
    if (this.settings.safetyScanSeconds > 0) this.settings.safetyScanSeconds = Math.max(30, this.settings.safetyScanSeconds);
    this.status = 'stopped';
    this.lifecycle = 0;
    this.resetStats();
    this.statusEl = this.host.addStatusBarItem();
    this.statusEl.title = 'Vault Watch：Windows 原生文件通知';
    this.host.addCommand({ id: 'reconcile-now', name: '核对外部文件变化', callback: () => this.reconcileNow() });
    this.host.addCommand({ id: 'restart-watcher', name: '重启原生监听', callback: () => void this.restart() });
    this.host.addCommand({ id: 'toggle-watcher', name: '启用／暂停原生监听', callback: () => this.toggle() });
    this.host.app.workspace.onLayoutReady(() => { if (!this.unloaded) void this.restart(); });
    if (typeof this.host.app.workspace.on === 'function' && typeof this.host.registerEvent === 'function') {
      this.host.registerEvent(this.host.app.workspace.on('editor-change', editor => this.editorRefresh?.markEdited(editor)));
      this.host.registerEvent(this.host.app.workspace.on('file-open', () => { void this.editorRefresh?.refreshActive(); }));
      this.host.registerEvent(this.host.app.workspace.on('active-leaf-change', () => { void this.editorRefresh?.refreshActive(); }));
    }
    this.renderStatus();
  }

  resetStats() {
    this.changeCount = this.conflictCount = 0;
    this.lastEventAt = this.lastConflictAt = this.lastIssue = null;
    this.lastErrorCode = '';
  }

  async toggle() {
    if (this.unloaded) return;
    this.settings.enabled = !this.settings.enabled;
    await this.persist();
    if (!this.unloaded) await this.restart();
  }

  async reconcileNow() {
    const engine = this.reconciler, epoch = this.timerEpoch;
    const current = () => !this.unloaded && engine === this.reconciler && epoch === this.timerEpoch;
    if (!engine) return void new Notice('请先启用 Vault Watch 原生监听。');
    if (!this.online) return void new Notice('Vault Watch：当前未连接，稍后再试。');
    try {
      const done = await engine.rescan('manual');
      if (!current()) return;
      const { confirmed, failed, skipped } = engine.lastScan;
      if (done) await this.editorRefresh?.refreshOpen();
      if (current()) new Notice(`Vault Watch：${done ? '核对完成' : '部分索引未确认'}。已确认 ${confirmed}，未确认 ${failed}，跳过 ${skipped}。`);
    } catch {
      if (current()) this.fail('Vault Watch：核对失败，请检查连接后重试。');
    }
  }

  async restart() {
    if (this.unloaded) return;
    const lifecycle = ++this.lifecycle;
    this.online = false;
    this.stopTimers();
    this.editorRefresh?.stop();
    this.editorRefresh = null;
    this.reconciler?.stop();
    this.reconciler = null;
    const previous = this.bridge;
    this.bridge = null;
    if (previous) await previous.stop();
    if (lifecycle !== this.lifecycle || this.unloaded) return;
    this.resetStats();
    if (!this.settings.enabled) return this.setStatus('stopped');
    if (process.platform !== 'win32') return this.setStatus('unsupported');
    const adapter = this.host.app.vault.adapter;
    if (!['getBasePath', 'queue', 'reconcileFile'].every(key => typeof adapter?.[key] === 'function')) {
      return this.fail('当前 Obsidian 版本的刷新接口不兼容，原生监听未启用。');
    }
    const root = adapter.getBasePath();
    const helperPath = path.join(root, this.host.manifest.dir || normalizePath(`${this.host.app.vault.configDir}/plugins/${this.host.manifest.id}`), 'native', 'watch.ps1');
    const isCurrent = () => !this.unloaded && lifecycle === this.lifecycle;
    const refresh = new EditorRefresh({ app: this.host.app, isCurrent, normalizePath,
      getSignature: name => engine.activeFileSignature(name),
      onConflict: () => {
        if (!isCurrent()) return;
        this.conflictCount++;
        this.updatePanel?.();
        const now = Date.now();
        if (!this.lastConflictAt || now - this.lastConflictAt > 30000) {
          this.lastConflictAt = now;
          new Notice('Vault Watch：检测到本地编辑与磁盘内容不同，已保留你的输入。');
        }
      },
      onError: info => { if (isCurrent()) this.recordIssue(info.code); }
    });
    this.editorRefresh = refresh;
    let engineStarted = false;
    const bridge = new NativeBridge({ root, helperPath });
    const engine = new Reconciler({ root, debounceMs: this.settings.debounceMs,
      inventory: bridge.inventory?.bind(bridge),
      matchesLoaded: (name, info) => indexedEntryMatches(this.host.app.vault.getAbstractFileByPath?.(name), name, info),
      getLoadedPaths: () => this.host.app.vault.getAllLoadedFiles().map(file => file.path).filter(p => p && p !== '/'),
      applyPath: createApplyPath(adapter, normalizePath, isCurrent, relative => { this.changeCount++; refresh.request(relative); },
        path => this.host.app.vault.getAbstractFileByPath?.(path)),
      onStatus: info => {
        if (isCurrent()) this.setStatus(info.state, info.code || info.errorCode || '');
      }
    });
    this.reconciler = engine;
    this.bridge = bridge;
    this.setStatus('starting');
    const run = promise => Promise.resolve(promise).catch(() => { if (isCurrent()) this.fail(); });
    const afterScan = promise => {
      const timerEpoch = this.timerEpoch;
      // Once attached, active-note checks need not wait behind a long inventory.
      if (!this.timersReady) {
        this.waitingForInventory = true;
        this.startTimers(lifecycle);
      }
      return run(Promise.resolve(promise).then(async done => {
        if (!isCurrent() || timerEpoch !== this.timerEpoch) return;
        if (done) await refresh.refreshOpen();
      }).finally(() => {
        if (isCurrent() && this.online && timerEpoch === this.timerEpoch) {
          this.waitingForInventory = false;
          this.startTimers(lifecycle);
        }
      }));
    };
    bridge.on('message', message => {
      if (!isCurrent()) return;
      switch (message.type) {
        case 'ready':
          this.online = true;
          refresh.setOnline(true);
          if (!engineStarted) { engineStarted = true; afterScan(engine.start()); }
          else afterScan(engine.setOnline(true));
          break;
        case 'change':
          if (engine.handleEvent({ type: message.kind, path: message.path, oldPath: message.oldPath })) {
            this.lastEventAt = Date.now();
          }
          if (message.kind === 'update') refresh.request(message.path);
          break;
        case 'offline':
          engine.setOnline(false);
          this.online = false;
          refresh.setOnline(false);
          this.stopTimers();
          this.setStatus('offline');
          break;
        case 'rescan':
          if (message.reason === 'reconnected') {
            this.online = true;
            refresh.setOnline(true);
            afterScan(engine.setOnline(true));
          } else afterScan(engine.rescan(message.reason));
          break;
        case 'error':
          engine.setOnline(false);
          this.online = false;
          refresh.setOnline(false);
          this.stopTimers();
          this.fail('原生监听启动失败，请查看设置页并重启监听。');
          break;
      }
    });
    bridge.on('diagnostic', detail => { if (isCurrent()) this.recordIssue(detail.code); });
    try { await bridge.start(); } catch { if (isCurrent()) this.fail(); }
  }

  recordIssue(code) {
    this.lastErrorCode = safeCode(code);
    this.lastIssue = { code: this.lastErrorCode, at: Date.now() };
    this.updatePanel?.();
  }

  setStatus(state, code = '') {
    this.status = state;
    if (code) this.recordIssue(code);
    else if (['watching', 'starting', 'stopped'].includes(state)) this.lastErrorCode = '';
    this.renderStatus();
  }

  renderStatus() {
    this.updatePanel?.();
    if (!this.statusEl) return;
    this.statusEl.textContent = `Vault Watch · ${LABELS[this.status] || this.status}`;
    this.statusEl.style.display = this.settings.showStatus ? '' : 'none';
  }

  fail(message = 'Vault Watch 暂停刷新，请检查连接并重启监听。') {
    this.setStatus('error');
    const now = Date.now();
    if (!this.lastNoticeAt || now - this.lastNoticeAt > 30000) { this.lastNoticeAt = now; new Notice(message); }
  }

  onunload() {
    this.unloaded = true;
    this.updatePanel = null;
    ++this.lifecycle;
    this.online = false;
    this.stopTimers();
    this.editorRefresh?.stop();
    this.reconciler?.stop();
    void this.bridge?.stop();
  }

  stopTimers() {
    stopTimers(this);
  }

  reschedule(key) {
    if (!this.timersReady || this.runningTimers?.has(this[key])) return;
    clearTimeout(this[key]);
    this[key] = null;
    this.startTimers(this.lifecycle);
  }

  startTimers(lifecycle) {
    startTimers(this, lifecycle);
  }

  renderSettings(containerEl, rerender) {
    renderSettings(this, containerEl, rerender);
  }
}

module.exports = { VaultWatchModule, VAULT_WATCH_DEFAULTS: DEFAULTS, VAULT_WATCH_LABELS: LABELS };
