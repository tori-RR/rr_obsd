'use strict';

const path = require('node:path');
const nativeFs = require('node:fs').promises;
const RETRY_DELAYS = [1000, 3000, 10000];
const DIRECTORY_BATCH = 4;
const EVENT_CHECKPOINT = 16;

/** Accept vault-relative paths only. Do not case-fold: case-only renames matter. */
function normalizeRelativePath(value) {
  if (typeof value !== 'string' || /[\x00-\x1f]/.test(value)) return null;
  const slashed = value.replace(/\\/g, '/');
  if (!slashed || slashed.startsWith('/') || /^[a-z]:/i.test(slashed)) return null;
  const segments = slashed.split('/').filter(Boolean);
  if (!segments.length || segments.some((segment) => segment === '..' || segment.includes(':') ||
    (segment !== '.' && /[. ]$/.test(segment)))) return null;
  const normalized = segments.filter((segment) => segment !== '.').join('/');
  return normalized || null;
}

function defaultIgnorePath(relativePath) {
  return relativePath.split('/').some((segment) => segment.startsWith('.'));
}

// Find the outermost event in a path without comparing every pair of names.
function coveringScope(relative, paths) {
  for (let i = relative.indexOf('/'); i !== -1; i = relative.indexOf('/', i + 1)) {
    const parent = relative.slice(0, i);
    if (paths.has(parent)) return parent;
  }
  return relative;
}

function depth(value) {
  return value.split('/').length;
}

/**
 * Read-only, serialized reconciliation of external file events.
 *
 * applyPath(relativePath, { isCurrent }) must await the host's real index API,
 * checking isCurrent() again INSIDE any host queue before it mutates the index.
 * getLoadedPaths() returns the host's current file AND folder paths.
 * The injected fs needs promises.readdir/lstat; file contents are never read.
 * A failed complete enumeration never produces a partial reconciliation plan.
 */
class Reconciler {
  constructor({ root, applyPath, getLoadedPaths, inventory, matchesLoaded, fs = nativeFs, onStatus = () => {},
    debounceMs = 150, ignorePath = defaultIgnorePath } = {}) {
    if (typeof root !== 'string' || !root) throw new TypeError('A vault root is required.');
    if (typeof applyPath !== 'function' || typeof getLoadedPaths !== 'function') {
      throw new TypeError('applyPath and getLoadedPaths callbacks are required.');
    }
    this.root = path.resolve(root);
    this.applyPath = applyPath;
    this.getLoadedPaths = getLoadedPaths;
    this.inventory = inventory;
    this.matchesLoaded = matchesLoaded;
    this.fs = fs;
    this.onStatus = onStatus;
    this.ignorePath = ignorePath;
    this.debounceMs = Math.max(0, Number(debounceMs) || 0);
    this.running = false;
    this.online = false;
    this._epoch = 0;
    this._pending = new Set();
    this._timer = null;
    this._tail = Promise.resolve(false);
    this._lastQueued = this._tail;
    this._scan = null;
    this._scanAgain = null;
    this._observed = new Map();
    this._failed = new Map();
    this._retryTimer = null;
    this.lastScan = null;
    this.lastSuccessfulScanAt = null;
    this.retryCount = 0;
  }

  start() {
    if (this.running && this.online) return this._lastQueued;
    this.running = true;
    this.online = true;
    this._epoch += 1;
    return this.rescan('startup');
  }

  stop() {
    this.running = false;
    this.online = false;
    this._invalidate();
    this._status({ state: 'stopped' });
  }

  /** Call true only after the replacement native watcher is attached. */
  setOnline(online) {
    if (!this.running || this.online === Boolean(online)) return Promise.resolve(false);
    this.online = Boolean(online);
    this._invalidate();
    if (!this.online) {
      this._status({ state: 'offline' });
      return Promise.resolve(false);
    }
    return this.rescan('reconnect');
  }

  /** Supported events include create/change/delete and rename with oldPath. */
  handleEvent(event) {
    if (!this.running || !this.online || !event || typeof event !== 'object') return false;
    if (event.type === 'overflow') {
      void this.rescan('overflow').catch(() => {});
      return true;
    }
    const first = this._pending.size === 0;
    let accepted = false;
    for (const candidate of [event.oldPath, event.path]) {
      const relative = this._normalize(candidate);
      if (relative === null) continue;
      this._pending.add(relative);
      accepted = true;
    }
    if (accepted && first) {
      this._timer = setTimeout(() => {
        this._timer = null;
        // A running scan drains due events between blocks, on the same queue.
        if (this._scan?.started) { this._wakeInventory?.(); return; }
        void this._drainPending().catch(() => {});
      }, this.debounceMs);
      this._timer.unref?.();
    }
    return accepted;
  }

  /** Share queued scans; a running scan may have only one pending catch-up. */
  rescan(reason = 'manual') {
    if (!this.running || !this.online) return Promise.resolve(false);
    // Only a pure startup may reuse matching host metadata. A coalesced manual
    // or recovery request must still pass every path through the adapter.
    const force = ['reconnect', 'manual', 'overflow', 'retry'].includes(reason);
    if (this._scan) {
      if (!this._scan.started) {
        this._scan.force ||= force;
        return this._scan.promise;
      }
      this._scanAgain ||= this._scanTicket(reason, force);
      this._scanAgain.force ||= force;
      return this._scanAgain.promise;
    }
    const ticket = this._scanTicket(reason, force);
    this._queueScan(ticket);
    return ticket.promise;
  }

  _scanTicket(reason, force) {
    const ticket = { epoch: this._epoch, reason, force, started: false };
    ticket.promise = new Promise((resolve, reject) => {
      ticket.resolve = resolve;
      ticket.reject = reject;
    });
    return ticket;
  }

  _queueScan(ticket) {
    this._scan = ticket;
    const queued = this._enqueue(() => {
      ticket.started = true;
      return this._fullScan(ticket.epoch, ticket.reason, ticket.force);
    }, ticket.epoch, ticket.reason);
    // Schedule catch-up after the running scan, never ahead of accumulated
    // real events. A slow NAS therefore cannot build an unbounded scan queue.
    queued.then((result) => this._finishScan(ticket, null, result),
      (error) => this._finishScan(ticket, error));
  }

  _finishScan(ticket, error, result) {
    if (this._scan === ticket) {
      this._scan = null;
      const next = this._scanAgain;
      this._scanAgain = null;
      if (this._eventsDue() || (next && this._pending.size)) void this._drainPending().catch(() => {});
      if (next && this._active(next.epoch)) {
        this._queueScan(next);
      } else if (next) {
        next.resolve(false);
      }
    }
    if (error) ticket.reject(error);
    else ticket.resolve(result);
  }

  async _readInventory(epoch) {
    const controller = this._inventoryController = new AbortController();
    const result = Promise.resolve()
      .then(() => this.inventory(controller.signal, name => this._normalize(name)))
      .then(entries => entries ?? null, () => null);
    try {
      // The reader runs independently. Handle due events only on this queue.
      while (this._active(epoch)) {
        if (this._eventsDue()) await this._serveEvents(epoch);
        if (!this._active(epoch)) break;
        const wake = new Promise(resolve => { this._wakeInventory = () => resolve(undefined); });
        const value = await Promise.race([result, wake]);
        if (value !== undefined) return value;
      }
      return null;
    } finally {
      controller.abort();
      this._inventoryController = this._wakeInventory = null;
    }
  }

  async _fullScan(epoch, reason, force = false) {
    const started = performance.now();
    this._status({ state: 'scanning', reason });
    const directories = new Map();
    const batch = !force && this.inventory ? await this._readInventory(epoch) : null;
    if (!this._active(epoch)) return false;
    const snapshot = batch ? new Map(Array.from(batch, ([name, info]) => [name, info.kind]))
      : await this._snapshot(null, epoch, false, directories);
    if (!snapshot || !this._active(epoch)) return false;
    // Recheck availability after the entire walk, before considering removals.
    await this._assertRoot();
    if (!this._active(epoch)) return false;
    const loaded = this._loadedPaths();
    const counts = { confirmed: 0, failed: 0, skipped: 0 };
    // A vanished path absent from both inventories needs no more index work.
    for (const name of this._failed.keys()) {
      if (!snapshot.has(name) && !loaded.has(name)) this._failed.delete(name);
    }
    for (const observed of this._observed.keys()) {
      if (!snapshot.has(observed)) this._observed.delete(observed);
    }
    const startup = reason === 'startup';
    await this._applySnapshot(snapshot, loaded, epoch, force || (startup && !batch), counts, directories, batch, startup);
    if (!this._active(epoch)) return false;
    this.lastScan = { ...counts, reason, inventory: batch ? 'batch' : !force && this.inventory ? 'fallback' : 'standard',
      finishedAt: Date.now(), durationMs: Math.round(performance.now() - started) };
    if (!counts.failed && !this._failed.size) this.lastSuccessfulScanAt = this.lastScan.finishedAt;
    return this._result(reason);
  }

  /** Flush debounce work and wait until this epoch's serialized queue settles. */
  async flush() {
    for (;;) {
      const queued = this._drainPending();
      await queued;
      if (!this._pending.size && queued === this._lastQueued) return;
    }
  }

  _invalidate() {
    this._epoch += 1;
    this._inventoryController?.abort();
    this._wakeInventory?.();
    this._pending.clear();
    this._clearTimer();
    clearTimeout(this._retryTimer);
    this._retryTimer = null;
    this._failed.clear();
    this._scanAgain?.resolve(false);
    this._scanAgain = null;
    this._scan = null;
    // Reconnect must recover missed events even when filesystem timestamps
    // were preserved. The cache is only a best-effort periodic-scan shortcut.
    this._observed.clear();
  }

  _clearTimer() {
    if (this._timer !== null) clearTimeout(this._timer);
    this._timer = null;
  }

  _active(epoch) {
    return this.running && this.online && this._epoch === epoch;
  }

  _status(status) {
    // Observers must not be able to break the file-event queue. No paths or file
    // contents are included in diagnostics; code alone is enough for the UI.
    try { this.onStatus(status); } catch (_) { /* observer failure */ }
  }

  _normalize(value) {
    const relative = normalizeRelativePath(value);
    if (relative === null || defaultIgnorePath(relative) || this.ignorePath(relative)) return null;
    return relative;
  }

  _absolute(relative) {
    const target = path.resolve(this.root, ...relative.split('/'));
    const check = path.relative(this.root, target);
    if (!check || check === '..' || check.startsWith(`..${path.sep}`) || path.isAbsolute(check)) {
      const error = new Error('Path is outside the vault.');
      error.code = 'INVALID_PATH';
      throw error;
    }
    return target;
  }

  _loadedPaths() {
    const loaded = this.getLoadedPaths();
    if (!loaded || typeof loaded[Symbol.iterator] !== 'function') {
      throw new TypeError('getLoadedPaths must return an iterable of relative paths.');
    }
    const paths = new Set();
    for (const candidate of loaded) {
      const relative = this._normalize(candidate);
      if (relative !== null) paths.add(relative);
    }
    return paths;
  }

  _enqueue(operation, epoch, reason) {
    const queued = this._tail.then(async () => {
      if (!this._active(epoch)) return false;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          return await operation();
        } catch (error) {
          if (!this._active(epoch)) return false;
          if (error.code === 'SCAN_CHANGED' && attempt === 0) {
            // A directory rename during enumeration invalidates the snapshot.
            // One delayed complete retry recovers it without a polling loop.
            await new Promise((resolve) => setTimeout(resolve, 100));
            if (!this._active(epoch)) return false;
            operation = () => this._fullScan(epoch, 'retry', true);
            continue;
          }
          this._status({ state: 'error', reason, code: error.code || 'RECONCILE_FAILED' });
          throw error;
        }
      }
    });
    this._lastQueued = queued;
    // Keep the queue usable after a failure, without swallowing the promise
    // returned to the explicit caller of rescan/flush.
    this._tail = queued.catch(() => false).then(result => {
      if (this._active(epoch)) this._scheduleRetry(epoch);
      return result;
    });
    return queued;
  }

  _drainPending() {
    this._clearTimer();
    if (!this.running || !this.online || !this._pending.size) return this._lastQueued;
    const epoch = this._epoch;
    const paths = [...this._pending];
    this._pending.clear();
    return this._enqueue(() => this._reconcileEvents(paths, epoch), epoch, 'events');
  }

  async _assertRoot() {
    // A cached ENOENT for a child must never be interpreted as deletion when
    // the share root itself cannot be enumerated.
    await this.fs.readdir(this.root, { withFileTypes: true });
  }

  async activeFileSignature(name) {
    const relative = this._normalize(name);
    if (!relative || !this.running || !this.online) return false;
    const info = await this._pathInfo(relative);
    return info.kind === 'file' ? info.signature : false;
  }

  async _pathInfo(relative, parentChecked = false) {
    const segments = relative.split('/');
    let stat;
    // lstat each ancestor: a junction or symlink must not escape this vault.
    for (let count = parentChecked ? segments.length : 1; count <= segments.length; count += 1) {
      try {
        stat = await this.fs.lstat(this._absolute(segments.slice(0, count).join('/')));
      } catch (error) {
        if (error.code === 'ENOENT') return { kind: 'missing' };
        throw error;
      }
      if (stat.isSymbolicLink()) return { kind: 'ignored' };
      if (count < segments.length && !stat.isDirectory()) return { kind: 'missing' };
    }
    const kind = stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'ignored';
    if (kind !== 'ignored') {
      const metadata = [stat.mtimeMs, stat.ctimeMs, stat.size];
      const signature = metadata.every(Number.isFinite) ? `${kind}:${metadata.join(':')}` : null;
      return { kind, signature, mtimeMs: stat.mtimeMs, size: stat.size };
    }
    return { kind: 'ignored' };
  }

  async _snapshot(scope, epoch, parentChecked = false, directoryInfo) {
    const snapshot = new Map();
    if (scope !== null) {
      const info = await this._pathInfo(scope, parentChecked);
      if (!this._active(epoch)) return null;
      if (info.kind === 'ignored') return null;
      if (info.kind === 'missing') return snapshot;
      snapshot.set(scope, info.kind);
      if (info.kind !== 'directory') return snapshot;
    }
    const readDirectory = async directory => {
      if (directory !== null) {
        const info = await this._pathInfo(directory);
        if (!this._active(epoch)) return null;
        if (info.kind !== 'directory') {
          const error = new Error('Directory changed during enumeration; retry the scan.');
          error.code = 'SCAN_CHANGED';
          throw error;
        }
        directoryInfo?.set(directory, info);
      }
      let entries;
      try {
        entries = await this.fs.readdir(directory === null ? this.root : this._absolute(directory),
          { withFileTypes: true });
      } catch (error) {
        if (directory !== null && error.code === 'ENOENT') {
          const changed = new Error('Directory changed during enumeration; retry the scan.');
          changed.code = 'SCAN_CHANGED';
          throw changed;
        }
        throw error;
      }
      return entries;
    };
    // Event preflight already runs siblings concurrently. Only widen full walks.
    const directories = [scope];
    const limit = scope === null ? DIRECTORY_BATCH : 1;
    while (directories.length) {
      if (!this._active(epoch)) return null;
      const batch = directories.splice(-limit);
      const results = await Promise.allSettled(batch.map(readDirectory));
      if (!this._active(epoch)) return null;
      for (const [i, result] of results.entries()) {
        if (result.status === 'rejected') throw result.reason;
        const directory = batch[i];
        for (const entry of result.value) {
          const relative = this._normalize(directory === null ? entry.name : `${directory}/${entry.name}`);
          if (relative === null || entry.isSymbolicLink()) continue;
          if (entry.isDirectory()) {
            snapshot.set(relative, 'directory');
            directories.push(relative);
          } else if (entry.isFile()) {
            snapshot.set(relative, 'file');
          }
        }
      }
    }
    return snapshot;
  }

  // Reuse directory metadata only to skip unchanged, already indexed folders.
  // Launch each sibling batch after validating its parent chain. Every actual
  // apply still revalidates the full path.
  async _unchanged(snapshot, loaded, epoch, directories) {
    const groups = new Map(), stable = new Set();
    for (const [name, kind] of snapshot) {
      if (!loaded.has(name) || !this._observed.has(name)) continue;
      if (kind === 'directory') {
        const signature = directories.get(name)?.signature;
        if (signature && signature === this._observed.get(name)) stable.add(name);
        continue;
      }
      const parent = name.substring(0, name.lastIndexOf('/'));
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent).push(name);
    }
    for (const [parent, names] of groups) {
      for (let i = 0; i < names.length; i += 16) {
        if (!this._active(epoch)) return stable;
        if (this._eventsDue()) await this._serveEvents(epoch);
        if (!this._active(epoch)) return stable;
        if (parent && (await this._pathInfo(parent)).kind !== 'directory') break;
        if (!this._active(epoch)) return stable;
        const batch = names.slice(i, i + 16);
        const results = await Promise.allSettled(batch.map(name => this._pathInfo(name, true)));
        for (const [j, result] of results.entries()) {
          if (result.status === 'rejected') throw result.reason;
          if (result.value.signature && result.value.signature === this._observed.get(batch[j])) stable.add(batch[j]);
        }
      }
    }
    return stable;
  }

  _eventsDue() {
    return this._pending.size > 0 && this._timer === null;
  }

  async _serveEvents(epoch) {
    if (!this._active(epoch)) return;
    const paths = [...this._pending];
    this._pending.clear();
    await this._reconcileEvents(paths, epoch, true);
  }

  _batchStable(batch, loaded, startup) {
    const stable = new Set();
    for (const [name, info] of batch) {
      if (!info.signature || !loaded.has(name) || this._failed.has(name)) continue;
      if (!startup && this._observed.get(name) !== info.signature) continue;
      try {
        if (!this.matchesLoaded?.(name, info)) continue;
      } catch { continue; } // A host lookup failure cannot certify a skip.
      stable.add(name);
      this._remember(name, info);
    }
    return stable;
  }

  async _applySnapshot(snapshot, loaded, epoch, force, counts, directories, batch, startup) {
    // Remove children before missing parents; create parents before children.
    const missing = [...loaded].filter((relative) => !snapshot.has(relative))
      .sort((a, b) => depth(b) - depth(a) || a.localeCompare(b));
    const stable = force ? null : batch ? this._batchStable(batch, loaded, startup)
      : await this._unchanged(snapshot, loaded, epoch, directories);
    if (!this._active(epoch)) return;
    counts.skipped += stable?.size || 0;
    const present = [...snapshot.keys()].filter(name => !stable?.has(name)).sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
    let processed = 0;
    for (const relative of missing) {
      if (directories && processed++ % EVENT_CHECKPOINT === 0 && this._eventsDue()) {
        await this._serveEvents(epoch);
      }
      if (!this._active(epoch)) return;
      // Guard each removal in case the connection failed during a long apply.
      await this._assertRoot();
      const info = await this._pathInfo(relative); // permission/network errors are not absence
      if (!this._active(epoch)) return;
      await this._apply(relative, info, epoch, counts);
    }
    for (const relative of present) {
      if (directories && processed++ % EVENT_CHECKPOINT === 0 && this._eventsDue()) {
        await this._serveEvents(epoch);
      }
      if (!this._active(epoch)) return;
      // Guard host adapters that incorrectly interpret any stat error as deletion.
      const info = await this._pathInfo(relative);
      if (!this._active(epoch)) return;
      if (info.kind === 'missing') await this._assertRoot();
      if (!this._active(epoch)) return;
      if (!force && !batch && loaded.has(relative) && info.signature !== null &&
        info.signature !== undefined && this._observed.get(relative) === info.signature) {
        counts.skipped++;
        continue;
      }
      await this._apply(relative, info, epoch, counts);
    }
  }

  async _apply(relative, info, epoch, counts) {
    // A forced update can fail even when the old and new signatures match.
    this._observed.delete(relative);
    if (info.kind === 'ignored') {
      this._failed.delete(relative);
      counts.skipped++;
      return;
    }
    let confirmed;
    try {
      confirmed = await this.applyPath(relative, { info, isCurrent: () => this._active(epoch) });
    } catch {
      // Adapter rejection is local to this path. Enumeration errors still abort the batch.
      confirmed = false;
    }
    if (!this._active(epoch)) return;
    if (confirmed === false) {
      counts.failed++;
      if (!this._failed.has(relative)) this._failed.set(relative, { attempts: 0, due: Date.now() + RETRY_DELAYS[0] });
      return;
    }
    counts.confirmed++;
    this._failed.delete(relative);
    this._remember(relative, info);
  }

  _result(reason) {
    const ok = !this._failed.size;
    this._status(ok ? { state: 'watching', reason } :
      { state: 'partial', reason, code: 'INDEX_UPDATE_UNCONFIRMED' });
    return ok;
  }

  retryStats() {
    let pending = 0;
    for (const item of this._failed.values()) if (Number.isFinite(item.due)) pending++;
    return { pending, unresolved: this._failed.size, attempts: this.retryCount };
  }

  // Share one timer across paths. Exhausted failures remain visible until confirmed.
  _scheduleRetry(epoch) {
    clearTimeout(this._retryTimer);
    this._retryTimer = null;
    let next = Infinity;
    for (const item of this._failed.values()) next = Math.min(next, item.due);
    if (!Number.isFinite(next)) return;
    this._retryTimer = setTimeout(() => {
      this._retryTimer = null;
      if (!this._active(epoch)) return;
      void this._enqueue(() => this._retryDue(epoch), epoch, 'index-retry').catch(() => {});
    }, Math.max(0, next - Date.now()));
    this._retryTimer.unref?.();
  }

  async _retryDue(epoch) {
    const now = Date.now();
    const due = [...this._failed].filter(([, item]) => item.due <= now);
    if (!due.length) return false;
    try {
      await this._assertRoot();
    } catch (error) {
      // Back off the share independently. No individual path has been tried.
      for (const [, item] of due) {
        const failures = item.rootFailures ?? 0;
        item.rootFailures = failures + 1;
        item.due = Date.now() + (RETRY_DELAYS[failures + 1] ?? Infinity);
      }
      throw error;
    }
    const counts = { confirmed: 0, failed: 0, skipped: 0 };
    let code;
    for (const [name, item] of due) {
      if (!this._active(epoch)) return false;
      this.retryCount++;
      item.rootFailures = 0;
      try {
        const info = await this._pathInfo(name);
        if (!this._active(epoch)) return false;
        if (info.kind === 'missing') await this._assertRoot();
        if (!this._active(epoch)) return false;
        await this._apply(name, info, epoch, counts);
      } catch (error) {
        code ??= error.code || 'RECONCILE_FAILED';
      } finally {
        item.due = Date.now() + (RETRY_DELAYS[++item.attempts] ?? Infinity);
      }
    }
    if (code && this._active(epoch)) {
      this._status({ state: 'partial', reason: 'index-retry', code });
      return false;
    }
    return this._active(epoch) && this._result('index-retry');
  }

  _remember(relative, info) {
    if (info.kind === 'missing') {
      for (const observed of this._observed.keys()) {
        if (observed === relative || observed.startsWith(`${relative}/`)) this._observed.delete(observed);
      }
    } else if (info.signature !== null && info.signature !== undefined) {
      this._observed.set(relative, info.signature);
    } else {
      this._observed.delete(relative);
    }
  }

  async _reconcileEvents(paths, epoch, duringScan = false) {
    await this._assertRoot();
    if (!this._active(epoch)) return false;
    // An ancestor event covers its whole subtree. Do not fold filename case.
    const candidates = new Set(paths);
    const scopes = new Map();
    for (const name of paths) {
      if (coveringScope(name, candidates) === name) scopes.set(name, new Set());
    }
    for (const name of this._loadedPaths()) scopes.get(coveringScope(name, scopes))?.add(name);
    // Read every affected subtree before applying any of this batch. A denied
    // or disconnected subtree cannot produce a partial deletion plan.
    const plans = [];
    const entries = [...scopes];
    for (let i = 0; i < entries.length;) {
      // Share one parent check for up to 16 consecutive siblings, keeping the
      // plan in event order. Actual applies still validate the entire path.
      const parent = path.posix.dirname(entries[i][0]);
      let end = i + 1;
      while (end < entries.length && end - i < 16 && path.posix.dirname(entries[end][0]) === parent) end++;
      const batch = entries.slice(i, end);
      i = end;
      const checked = batch.length > 1 && parent !== '.' && (await this._pathInfo(parent)).kind === 'directory';
      if (!this._active(epoch)) return false;
      const results = await Promise.allSettled(batch.map(([scope]) => this._snapshot(scope, epoch, checked)));
      if (!this._active(epoch)) return false;
      for (const [j, result] of results.entries()) {
        if (result.status === 'rejected') throw result.reason;
        const snapshot = result.value;
        if (snapshot === null) continue;
        const [scope, loaded] = batch[j];
        // A deletion must reach the host even if its old entry is not listed.
        if (!snapshot.size) loaded.add(scope);
        plans.push({ snapshot, loaded });
      }
    }
    await this._assertRoot();
    if (!this._active(epoch)) return false;
    const counts = { confirmed: 0, failed: 0, skipped: 0 };
    for (const plan of plans) {
      // Events remain authoritative even when an external writer restores
      // timestamps or writes an equal-length replacement.
      await this._applySnapshot(plan.snapshot, plan.loaded, epoch, true, counts);
      if (!this._active(epoch)) return false;
    }
    return duringScan ? !this._failed.size : this._result('events');
  }
}

module.exports = { Reconciler, normalizeRelativePath, defaultIgnorePath };
