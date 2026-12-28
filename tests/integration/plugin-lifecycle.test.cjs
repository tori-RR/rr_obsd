'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadModule } = require('../helpers/load-module.cjs');
const { EventEmitter } = require('node:events');
const { Reconciler } = require('../../src/modules/vault-watch/reconciler');
const { createApplyPath } = require('../../src/modules/vault-watch/obsidian-adapter');
const { EditorRefresh } = require('../../src/modules/vault-watch/editor-refresh');

function deferred() {
  let resolve;
  const promise = new Promise((yes) => { resolve = yes; });
  return { promise, resolve };
}

/** Load the actual vault-watch module with an entirely in-memory vault. */
async function createHarness(t, { manifestDir, configDir = '.obsidian', stored = {} } = {}) {
  const root = path.resolve('entry-fixture-never-created-on-disk');
  const disk = new Map([['', { kind: 'directory' }]]);
  const index = new Map();
  const applied = [];
  const bridges = [];
  const notices = [];
  const saved = [];
  const controls = new Map();
  const descriptions = new Map(), clipboard = [];
  const gates = [];
  let ready;
  let nextGate;
  let adapterTail = Promise.resolve();

  const relativeOf = (target) => {
    const relative = path.relative(root, target).replace(/\\/g, '/');
    assert.ok(relative !== '..' && !relative.startsWith('../') && !path.isAbsolute(relative));
    return relative;
  };
  const lookup = (relative) => {
    const value = disk.get(relative);
    if (!value) throw Object.assign(new Error('In-memory path absent.'), { code: 'ENOENT' });
    return value;
  };
  const fakeFs = {
    async lstat(target) {
      const value = lookup(relativeOf(target));
      return {
        isDirectory: () => value.kind === 'directory',
        isFile: () => value.kind === 'file',
        mtimeMs: 1, ctimeMs: 1, size: value.content?.length ?? 0,
        isSymbolicLink: () => false,
      };
    },
    async readdir(target) {
      const relative = relativeOf(target);
      assert.equal(lookup(relative).kind, 'directory');
      const prefix = relative ? `${relative}/` : '';
      return [...disk.entries()].filter(([key]) => key.startsWith(prefix) &&
        key !== relative && !key.slice(prefix.length).includes('/')).map(([key, value]) => ({
        name: key.slice(prefix.length),
        isDirectory: () => value.kind === 'directory',
        isFile: () => value.kind === 'file',
        isSymbolicLink: () => false,
      }));
    },
  };

  function put(relative, content) {
    const segments = relative.split('/');
    for (let length = 1; length < segments.length; length += 1) {
      disk.set(segments.slice(0, length).join('/'), { kind: 'directory' });
    }
    disk.set(relative, { kind: 'file', content });
  }
  function rename(before, after) {
    const entries = [...disk.entries()].filter(([key]) => key === before || key.startsWith(`${before}/`));
    assert.ok(entries.length);
    for (const [key] of entries) disk.delete(key);
    for (const [key, value] of entries) disk.set(after + key.slice(before.length), value);
  }

  const adapter = {
    getBasePath: () => root,
    queue(operation) {
      const gate = nextGate;
      nextGate = null;
      const queued = adapterTail.then(async () => {
        if (gate) { gate.entered.resolve(); await gate.release.promise; }
        return operation();
      });
      adapterTail = queued.catch(() => {});
      return queued;
    },
    async reconcileFile(realRelative, normalizedRelative, insensitive) {
      applied.push([realRelative, normalizedRelative, insensitive]);
      const value = disk.get(realRelative);
      if (value) index.set(normalizedRelative, { ...value });
      else {
        for (const key of index.keys()) {
          if (key === normalizedRelative || key.startsWith(`${normalizedRelative}/`)) index.delete(key);
        }
      }
    },
  };
  const app = {
    vault: { adapter, configDir, getAbstractFileByPath: key => {
      const entry = index.get(key);
      return entry && (entry.kind === 'directory' ? { children: [] } : { stat: { size: entry.content.length, mtime: 1 } });
    }, getAllLoadedFiles: () => [{ path: '/' }, ...[...index.keys()].map((key) => ({ path: key }))] },
    workspace: { onLayoutReady(callback) { ready = callback; } },
  };
  class FakeHost {
    constructor(currentApp, manifest) { this.app = currentApp; this.manifest = manifest; this.commands = new Map(); }
    addStatusBarItem() { return { style: {}, textContent: '', title: '' }; }
    addCommand(command) { this.commands.set(command.id, command); }
  }
  class Setting {
    setName(name) { this.name = name; return this; }
    setDesc(text) { descriptions.set(this.name, text); return this; }
    control(configure) {
      const control = {
        setValue(value) { this.value = value; return this; },
        onChange(callback) { this.change = callback; return this; },
        setLimits() { return this; },
        setDynamicTooltip() { return this; },
        setButtonText(text) { this.label = text; return this; },
        onClick(callback) { this.click = callback; return this; },
      };
      configure(control);
      controls.set(control.label || this.name, control);
      return this;
    }
    addToggle(configure) { return this.control(configure); }
    addSlider(configure) { return this.control(configure); }
    addButton(configure) { return this.control(configure); }
  }
  class Notice { constructor(message) { notices.push(message); } }
  class StubBridge extends EventEmitter {
    constructor(options) { super(); this.options = options; this.stopped = false; bridges.push(this); }
    async start() { this.started = true; }
    async stop() { this.stopped = true; }
  }
  class MemoryReconciler extends Reconciler {
    constructor(options) { super({ ...options, fs: fakeFs }); }
  }
  const dependencies = {
    obsidian: { Plugin: class {}, PluginSettingTab: class {}, Setting, Notice, normalizePath: (value) => value.replace(/\\/g, '/').normalize('NFC') },
    'node:path': path,
    './native-bridge': { NativeBridge: StubBridge },
    './reconciler': { Reconciler: MemoryReconciler },
    './obsidian-adapter': { createApplyPath },
    './editor-refresh': { EditorRefresh },
  };
  const { VaultWatchModule, VAULT_WATCH_DEFAULTS } = loadModule('vault-watch', dependencies, {
    process: { platform: 'win32' }, Date,
  });
  const manifest = { id: 'rr_obsd', ...(manifestDir ? { dir: manifestDir } : {}) };
  const settings = { ...VAULT_WATCH_DEFAULTS, ...stored };
  const persist = async () => { saved.push(JSON.parse(JSON.stringify(settings))); };
  const host = new FakeHost(app, manifest);
  const plugin = new VaultWatchModule(host, settings, persist);
  const panel = { isConnected: true, open: false, createEl: () => ({}), classList: { add() {} }, querySelector: () => ({}),
    ownerDocument: { defaultView: { navigator: { clipboard: { writeText: async text => clipboard.push(text) } } } } };
  const containerEl = { empty: () => controls.clear(), createEl: tag => tag === 'details' ? panel : {} };
  t.after(async () => {
    plugin.onunload();
    for (const gate of gates) gate.release.resolve();
    await adapterTail;
  });
  await plugin.onload();

  async function launch() {
    ready();
    const bridge = bridges.at(-1);
    assert.ok(bridge?.started, 'layout readiness starts the native bridge');
    bridge.emit('message', { type: 'ready' });
    await plugin.reconciler.flush();
    return bridge;
  }
  function blockNextAdapterCall() {
    const gate = { entered: deferred(), release: deferred() };
    gates.push(gate);
    nextGate = gate;
    return gate;
  }
  return { root, plugin, host, app, adapter, disk, index, applied, bridges, notices, saved, controls,
    put, rename, launch, panel, clipboard, descriptions, ready: () => ready(), blockNextAdapterCall,
    displaySettings: () => plugin.renderSettings(containerEl) };
}

test('the vault-watch module wires ready, file events, offline and reconnect into the real reconciliation engine', async (t) => {
  const h = await createHarness(t, { manifestDir: 'custom-config/plugins/installed-folder', configDir: '.ignored-fallback' });
  h.put('existing/startup.md', 'startup');
  assert.equal(h.bridges.length, 0, 'do not start a watcher before layout readiness');
  h.ready();
  const bridge = h.bridges[0];
  assert.equal(bridge.options.root, h.root);
  assert.equal(bridge.options.helperPath, path.join(h.root, 'custom-config/plugins/installed-folder', 'native', 'watch.ps1'));
  assert.equal(h.index.size, 0, 'do not scan until the native watcher is attached');
  bridge.emit('message', { type: 'ready' });
  await h.plugin.reconciler.flush();
  assert.equal(h.index.get('existing/startup.md')?.content, 'startup');
  assert.equal(h.plugin.status, 'watching');

  h.put('external.md', 'first');
  bridge.emit('message', { type: 'change', kind: 'create', path: 'external.md' });
  await h.plugin.reconciler.flush();
  assert.equal(h.index.get('external.md')?.content, 'first');
  h.put('external.md', 'updated');
  bridge.emit('message', { type: 'change', kind: 'update', path: 'external.md' });
  await h.plugin.reconciler.flush();
  assert.equal(h.index.get('external.md')?.content, 'updated');

  h.rename('existing', 'moved');
  bridge.emit('message', { type: 'change', kind: 'rename', oldPath: 'existing', path: 'moved' });
  await h.plugin.reconciler.flush();
  assert.equal(h.index.has('existing/startup.md'), false);
  assert.equal(h.index.get('moved/startup.md')?.content, 'startup');

  bridge.emit('message', { type: 'offline', reason: 'disconnected' });
  assert.equal(h.plugin.status, 'offline');
  const beforeOffline = h.applied.length;
  h.put('offline.md', 'created while disconnected');
  bridge.emit('message', { type: 'change', kind: 'create', path: 'offline.md' });
  await h.plugin.reconciler.flush();
  assert.equal(h.applied.length, beforeOffline);
  assert.equal(h.index.has('offline.md'), false);
  bridge.emit('message', { type: 'rescan', reason: 'reconnected' });
  await h.plugin.reconciler.flush();
  assert.equal(h.index.get('offline.md')?.content, 'created while disconnected');
  assert.equal(h.plugin.status, 'watching');
  assert.ok(h.applied.every(([real, normalized, insensitive]) => real === normalized && insensitive === true));
  assert.equal(h.plugin.changeCount, h.applied.length);
});

test('settings apply immediately and the fallback helper path respects a custom config directory', async (t) => {
  const h = await createHarness(t, { configDir: '.alternate-settings' });
  const original = await h.launch();
  assert.equal(original.options.helperPath, path.join(h.root, '.alternate-settings/plugins/rr_obsd/native/watch.ps1'));
  h.displaySettings();

  await h.controls.get('状态栏').change(false);
  assert.equal(h.plugin.statusEl.style.display, 'none');
  assert.equal(h.bridges.length, 1, 'status visibility does not restart native monitoring');
  assert.equal(h.saved.at(-1).showStatus, false);

  await h.controls.get('原生文件监听').change(false);
  assert.equal(h.plugin.settings.enabled, false);
  assert.equal(h.plugin.reconciler, null);
  assert.equal(original.stopped, true);
  assert.equal(h.plugin.status, 'stopped');
  h.put('while-paused.md', 'pause fixture');
  original.emit('message', { type: 'change', kind: 'create', path: 'while-paused.md' });
  assert.equal(h.index.has('while-paused.md'), false);

  await h.controls.get('原生文件监听').change(true);
  const resumed = h.bridges.at(-1);
  assert.notEqual(resumed, original);
  assert.equal(h.saved.at(-1).enabled, true);
  resumed.emit('message', { type: 'ready' });
  await h.plugin.reconciler.flush();
  assert.equal(h.index.get('while-paused.md')?.content, 'pause fixture');

  await h.controls.get('合并变化的等待时间').change(750);
  assert.equal(resumed.stopped, false);
  await h.controls.get('活动笔记补查').change(12);
  await h.controls.get('全库兜底检查').change(60);
  assert.equal(h.bridges.length, 2, 'interval changes keep the helper running');
  assert.equal(h.plugin.reconciler.debounceMs, 750);
  assert.equal(h.saved.at(-1).debounceMs, 750);
  h.bridges.at(-1).emit('message', { type: 'ready' });
  await h.plugin.reconciler.flush();
  assert.equal(h.plugin.status, 'watching');
});

for (const action of ['pause', 'unload']) {
  test(`${action} cancels an apply already waiting in the host adapter queue and ignores obsolete bridge messages`, async (t) => {
    const h = await createHarness(t);
    const bridge = await h.launch();
    h.put('waiting.md', 'queued fixture');
    const gate = h.blockNextAdapterCall();
    bridge.emit('message', { type: 'change', kind: 'create', path: 'waiting.md' });
    const engine = h.plugin.reconciler;
    const pending = engine.flush();
    await gate.entered.promise;
    if (action === 'pause') await h.host.commands.get('toggle-watcher').callback();
    else h.plugin.onunload();
    gate.release.resolve();
    await pending;
    assert.equal(bridge.stopped, true);
    assert.equal(h.index.has('waiting.md'), false);
    assert.deepEqual(h.applied, []);
    const bridgeCount = h.bridges.length;
    bridge.emit('message', { type: 'ready' });
    bridge.emit('message', { type: 'change', kind: 'create', path: 'waiting.md' });
    bridge.emit('message', { type: 'rescan', reason: 'reconnected' });
    await Promise.resolve();
    assert.equal(h.bridges.length, bridgeCount);
    assert.equal(h.index.size, 0);
    if (action === 'unload') {
      h.ready();
      assert.equal(h.bridges.length, bridgeCount, 'late layout callbacks cannot resurrect an unloaded plugin');
    }
  });
}

test('an unsupported host adapter reports incompatibility without starting a native helper', async (t) => {
  const h = await createHarness(t);
  delete h.adapter.reconcileFile;
  await h.plugin.restart();
  assert.equal(h.bridges.length, 0);
  assert.equal(h.plugin.status, 'error');
  assert.ok(h.notices.some((message) => message.includes('不兼容')));
});

test('silent adapter failure on an indexed file is retried on the next safety scan', async t => {
  const h = await createHarness(t);
  h.put('entry.md', 'old');
  const bridge = await h.launch();
  const engine = h.plugin.reconciler;
  h.put('entry.md', 'longer');
  const apply = h.adapter.reconcileFile;
  h.adapter.reconcileFile = async () => {};
  bridge.emit('message', { type: 'change', kind: 'update', path: 'entry.md' });
  await engine.flush();
  assert.equal(engine._observed.has('entry.md'), false);
  h.adapter.reconcileFile = apply;
  await engine.rescan('safety');
  assert.equal(h.index.get('entry.md').content, 'longer');
});

test('unloading the toolbox mid-settings read or migration cannot register modules later', async () => {
  for (const migrating of [false, true]) {
    const gate = deferred(), entered = deferred();
    let reads = 0, writes = 0, registrations = 0;
    class Host {
      loadData() { return migrating ? null : gate.promise; }
      saveData() { writes++; }
      addSettingTab() { registrations++; }
      addRibbonIcon() { registrations++; }
      addCommand() { registrations++; }
      addStatusBarItem() { registrations++; return { style: {} }; }
    }
    const Toolbox = loadModule('../main', {
      obsidian: { Plugin: Host, PluginSettingTab: class {}, normalizePath: x => x },
      'node:path': path, './native-bridge': {}, './reconciler': {},
    });
    const plugin = new Toolbox();
    plugin.app = { workspace: { onLayoutReady() { registrations++; } },
      vault: { adapter: { read() { reads++; entered.resolve(); return gate.promise; } } } };
    const loading = plugin.onload();
    if (migrating) await entered.promise;
    plugin.onunload();
    gate.resolve(migrating ? '{}' : {});
    await loading;
    assert.equal(registrations, 0);
    assert.equal(writes, 0);
    assert.equal(reads, Number(migrating));
    assert.equal(plugin.vw, undefined);
  }
});

test('unavailable root backs off without charging an unvisited path', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const h = await createHarness(t);
  h.put('a.md', 'available');
  const apply = h.adapter.reconcileFile;
  h.adapter.reconcileFile = async () => {};
  await h.launch();
  h.adapter.reconcileFile = apply;
  const engine = h.plugin.reconciler, list = engine.fs.readdir;
  engine.fs.readdir = async () => { throw Object.assign(new Error(), { code: 'EIO' }); };
  t.mock.timers.tick(1000);
  await assert.rejects(engine.flush(), { code: 'EIO' });
  assert.deepEqual(engine.retryStats(), { unresolved: 1, pending: 1, attempts: 0 });
  engine.fs.readdir = list;
  t.mock.timers.tick(3000);
  await engine.flush();
  assert.equal(h.index.get('a.md')?.content, 'available');
  assert.equal(engine.retryStats().attempts, 1);
});

test('a denied retry does not spend a healthy sibling budget or lose the original error', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const h = await createHarness(t);
  h.put('a.md', 'blocked');
  h.put('b.md', 'available');
  const apply = h.adapter.reconcileFile;
  h.adapter.reconcileFile = async () => {};
  await h.launch();
  h.adapter.reconcileFile = apply;
  const engine = h.plugin.reconciler, stat = engine.fs.lstat;
  engine.fs.lstat = async name => {
    if (name.endsWith('a.md')) throw Object.assign(new Error(), { code: 'EACCES' });
    return stat(name);
  };
  for (const ms of [1000, 3000, 10000]) {
    t.mock.timers.tick(ms);
    await engine.flush();
    await Promise.resolve();
  }
  assert.equal(h.index.get('b.md')?.content, 'available');
  assert.equal(h.plugin.lastErrorCode, 'EACCES');
  assert.deepEqual(engine.retryStats(), { unresolved: 1, pending: 0, attempts: 4 });
});

test('manual partial result survives unrelated events and retries only the unconfirmed path', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const h = await createHarness(t);
  const bridge = await h.launch();
  h.put('bad.md', 'before');
  h.put('good.md', 'ok');
  const original = h.adapter.reconcileFile;
  let failures = 0;
  h.adapter.reconcileFile = async (...args) => {
    if (args[0] === 'bad.md' && !failures++) return;
    return original(...args);
  };
  await h.host.commands.get('reconcile-now').callback();
  assert.equal(h.plugin.status, 'partial');
  assert.match(h.notices.at(-1), /已确认 1，未确认 1，跳过 0/);
  assert.deepEqual(h.plugin.reconciler.retryStats(), { unresolved: 1, pending: 1, attempts: 0 });
  assert.doesNotMatch(h.notices.at(-1), /核对完成/);
  bridge.emit('message', { type: 'change', kind: 'update', path: 'good.md' });
  await h.plugin.reconciler.flush();
  assert.equal(h.plugin.status, 'partial');
  h.applied.length = 0;
  h.put('bad.md', 'after');
  t.mock.timers.tick(999);
  await h.plugin.reconciler.flush();
  assert.equal(h.applied.length, 0);
  t.mock.timers.tick(1);
  await h.plugin.reconciler.flush();
  assert.deepEqual(h.applied.map(x => x[0]), ['bad.md']);
  assert.equal(h.index.get('bad.md').content, 'after');
  assert.equal(h.plugin.status, 'watching');
  assert.equal(h.plugin.lastErrorCode, '');
  assert.deepEqual(h.plugin.reconciler.retryStats(), { unresolved: 0, pending: 0, attempts: 1 });
});

test('adapter exceptions retry three times, then wait for a successful manual recovery', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const h = await createHarness(t);
  const original = h.adapter.reconcileFile;
  h.put('bad.md', 'text');
  let calls = 0;
  h.adapter.reconcileFile = async () => { calls++; throw Error('failed'); };
  await h.launch();
  const engine = h.plugin.reconciler;
  for (const ms of [1000, 3000, 10000, 60000]) {
    t.mock.timers.tick(ms);
    await engine.flush();
    await Promise.resolve();
  }
  assert.equal(calls, 4);
  assert.deepEqual(engine.retryStats(), { unresolved: 1, pending: 0, attempts: 3 });
  assert.equal(h.plugin.status, 'partial');
  h.adapter.reconcileFile = original;
  await h.host.commands.get('reconcile-now').callback();
  assert.match(h.notices.at(-1), /核对完成/);
  assert.equal(h.plugin.status, 'watching');
});

test('disconnect cancels scheduled index retries and stale manual notices', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const h = await createHarness(t);
  h.put('held.md', 'old');
  let calls = 0;
  h.adapter.reconcileFile = async () => { calls++; };
  const bridge = await h.launch();
  const gate = h.blockNextAdapterCall();
  const pending = h.host.commands.get('reconcile-now').callback();
  await gate.entered.promise;
  bridge.emit('message', { type: 'offline' });
  gate.release.resolve();
  await pending;
  t.mock.timers.tick(15000);
  await h.plugin.reconciler.flush();
  assert.equal(calls, 1);
  assert.deepEqual(h.notices, []);
});

test('diagnostics show live counters, redact inputs and ignore obsolete controls', async t => {
  const h = await createHarness(t);
  const bridge = await h.launch();
  const engine = h.plugin.reconciler;
  assert.ok(engine.lastScan.durationMs >= 0);
  assert.equal(engine.lastSuccessfulScanAt, engine.lastScan.finishedAt);
  h.displaySettings();
  assert.equal(h.descriptions.has('最近全库核对'), false);
  h.panel.open = true;
  h.panel.ontoggle();
  assert.match(h.descriptions.get('最近全库核对'), /启动 · \d+ ms/);
  h.put('confidential.md', 'secret text');
  bridge.emit('message', { type: 'change', kind: 'create', path: 'confidential.md' });
  await engine.flush();
  h.plugin.editorRefresh.onConflict({ path: 'confidential.md' });
  assert.equal(h.descriptions.get('本地编辑保护'), '1 次');
  assert.notEqual(h.descriptions.get('最近文件事件'), '暂无');
  assert.equal(h.descriptions.get('累计索引确认'), '1 次');
  await h.controls.get('立即核对').click();
  assert.match(h.descriptions.get('最近全库核对'), /手动/);
  await engine.rescan('private-trigger');
  bridge.emit('diagnostic', { code: 'confidential.md', message: 'secret text' });
  const copy = h.controls.get('复制诊断信息');
  await copy.click();
  assert.doesNotMatch(h.clipboard[0], /confidential|secret|private-trigger|fixture-never/);
  assert.match(h.clipboard[0], /UNKNOWN/);
  await h.controls.get('暂停监听').click();
  assert.equal(h.plugin.status, 'stopped');
  await copy.click();
  assert.equal(h.clipboard.length, 1);
  const enable = h.controls.get('启用监听');
  h.panel.isConnected = false;
  await enable.click();
  assert.equal(h.bridges.length, 1);
});

test('a partial scan preserves last successful time and copy failure is reported', async t => {
  const h = await createHarness(t);
  h.put('file.md', 'text');
  h.adapter.reconcileFile = async () => {};
  await h.launch();
  assert.equal(h.plugin.reconciler.lastSuccessfulScanAt, null);
  h.displaySettings();
  h.panel.ownerDocument.defaultView.navigator.clipboard.writeText = async () => { throw Error('blocked'); };
  await h.controls.get('复制诊断信息').click();
  assert.match(h.notices.at(-1), /无法写入剪贴板/);
});
