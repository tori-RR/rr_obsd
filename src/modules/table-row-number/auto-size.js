'use strict';

const { columnWidth, measuredWidth, resetWidths } = require('./labels');
const { applyStyle } = require('./styles');

const CHAR_WIDTH = {
  "decimal": 0.62, "lower-alpha": 0.55, "upper-alpha": 0.72,
  "lower-roman": 0.5, "upper-roman": 0.72
};

function fontSizeFactor(settings) {
  const s = (settings.fontSize || "1em").trim();
  const m = s.match(/^([\d.]+)\s*(em|px|%)?$/i);
  if (!m) return 1;
  const num = parseFloat(m[1]);
  const unit = (m[2] || "em").toLowerCase();
  if (unit === "em") return num;
  if (unit === "%") return num / 100;
  if (unit === "px") return num / 16;
  return 1;
}

function computeWidth(settings, rowCount) {
  if (rowCount <= 0) return "3em";
  const fmt = settings.format;
  const maxLabelLen = measuredWidth({ ...settings, separator: '' }, rowCount, text => text.length);
  const charW = CHAR_WIDTH[fmt] || 0.62;
  const sepW = (settings.separator || "").length * 0.35;
  const sizeFactor = fontSizeFactor(settings);
  const decorMul = (settings.fontFamilyPreset === "display" ||
                    settings.fontFamilyPreset === "rounded") ? 1.15 : 1.0;
  const em = (maxLabelLen * charW + sepW) * sizeFactor * decorMul + 1.0;
  return em.toFixed(2) + "em";
}

const TABLES = '.markdown-preview-view table, .markdown-source-view.is-live-preview table';
const WIDTH = '--rr-trn-width';
const ownedWidths = new WeakMap();

function resizeTable(settings, table) {
  const rows = Array.from(table.tBodies).reduce((sum, body) => sum + body.rows.length, 0);
  const width = columnWidth(table, settings, rows) ?? computeWidth(settings, rows);
  const style = table.style;
  const previous = style.getPropertyValue(WIDTH);
  if (previous === width) return;
  let owned = ownedWidths.get(table);
  if (!owned || previous !== owned.width) {
    owned = { previous, priority: style.getPropertyPriority?.(WIDTH) };
    ownedWidths.set(table, owned);
  }
  style.setProperty(WIDTH, width);
  owned.width = width;
}

function restoreWidth(table) {
  const owned = ownedWidths.get(table);
  if (!owned) return;
  ownedWidths.delete(table);
  if (table.style.getPropertyValue(WIDTH) !== owned.width) return;
  if (owned.previous) table.style.setProperty(WIDTH, owned.previous, owned.priority);
  else table.style.removeProperty?.(WIDTH);
}

function resizeAll(settings, root = document) {
  root.querySelectorAll(TABLES).forEach(table => resizeTable(settings, table));
}

function observeDocument(feature, doc) {
  const win = doc.defaultView || globalThis;
  const pending = new Set();
  let all = false, frame = null, cancel, disposed = false;
  const active = () => !disposed && !win.closed && !feature.unloaded && feature.settings.enabled;
  const style = applyStyle(doc, feature.settings);
  resizeAll(feature.settings, doc);
  const schedule = () => {
    if (!active() || frame !== null) return;
    // Electron can suspend animation frames for hidden or minimized vaults.
    const hidden = doc.hidden;
    cancel = hidden ? id => win.clearTimeout(id) : id => win.cancelAnimationFrame(id);
    const enqueue = hidden ? callback => win.setTimeout(callback, 100) : callback => win.requestAnimationFrame(callback);
    frame = enqueue(() => {
      if (!active()) return;
      frame = null;
      if (all) resizeAll(feature.settings, doc);
      else for (const table of pending) {
        if (table.isConnected && (!table.ownerDocument || table.ownerDocument === doc) &&
            table.matches(TABLES)) resizeTable(feature.settings, table);
      }
      pending.clear();
      all = false;
    });
  };
  const observer = new win.MutationObserver(records => {
    if (!active() || all) return;
    for (const { target, addedNodes } of records) {
      const table = target.closest?.(TABLES);
      if (table) pending.add(table);
      for (const node of addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches(TABLES)) pending.add(node);
        else if (node.childElementCount) node.querySelectorAll(TABLES).forEach(t => pending.add(t));
      }
    }
    if (pending.size) schedule();
  });
  observer.observe(doc.body, { childList: true, subtree: true });
  const refresh = () => { all = true; schedule(); };
  const invalidate = () => { resetWidths(doc); refresh(); };
  doc.fonts?.addEventListener('loadingdone', invalidate);
  doc.fonts?.addEventListener('loadingerror', invalidate);
  return {
    refresh, invalidate,
    restyle() {
      applyStyle(doc, feature.settings, style);
      resizeAll(feature.settings, doc);
    },
    dispose() {
      disposed = true;
      observer.disconnect();
      if (frame !== null) cancel(frame);
      pending.clear();
      doc.fonts?.removeEventListener('loadingdone', invalidate);
      doc.fonts?.removeEventListener('loadingerror', invalidate);
      resetWidths(doc);
      doc.querySelectorAll(TABLES).forEach(restoreWidth);
      style.remove();
    },
  };
}

function startAutoSize(feature) {
  if (typeof document === 'undefined') return;
  if (feature.documents) {
    for (const state of feature.documents.values()) state.restyle();
    return;
  }
  const workspace = feature.host.app.workspace;
  const docs = feature.documents = new Map();
  const sync = () => {
    if (feature.documents !== docs || feature.unloaded || !feature.settings.enabled) return;
    const open = new Set([document]);
    for (const leaf of workspace.getLeavesOfType?.('markdown') || []) {
      const doc = leaf.containerEl?.ownerDocument;
      if (doc?.body && !doc.defaultView?.closed) open.add(doc);
    }
    for (const [doc, state] of docs) {
      if (!open.has(doc)) { state.dispose(); docs.delete(doc); }
    }
    for (const doc of open) {
      if (docs.has(doc)) docs.get(doc).refresh();
      else docs.set(doc, observeDocument(feature, doc));
    }
  };
  feature.refs = ['layout-change', 'active-leaf-change', 'window-open', 'window-close']
    .map(name => workspace.on(name, sync));
  feature.refs.push(workspace.on('resize', () => { for (const state of docs.values()) state.refresh(); }));
  feature.refs.push(workspace.on('css-change', () => { for (const state of docs.values()) state.invalidate(); }));
  sync();
}

function stopAutoSize(feature) {
  if (feature.documents) {
    for (const state of feature.documents.values()) state.dispose();
    feature.documents.clear();
    feature.documents = null;
  }
  for (const ref of feature.refs || []) feature.host.app.workspace.offref?.(ref);
  feature.refs = [];
}

module.exports = { computeWidth, resizeAll, startAutoSize, stopAutoSize };
