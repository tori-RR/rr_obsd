'use strict';

const { columnWidth, measuredWidth } = require('./labels');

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

function resizeTable(settings, table) {
  const rows = Array.from(table.tBodies).reduce((sum, body) => sum + body.rows.length, 0);
  const width = columnWidth(table, settings, rows) ?? computeWidth(settings, rows);
  if (table.style.getPropertyValue('--rr-trn-width') !== width) table.style.setProperty('--rr-trn-width', width);
}

function resizeAll(settings, root = document) {
  root.querySelectorAll(TABLES).forEach(table => resizeTable(settings, table));
}

function startAutoSize(feature) {
  if (typeof document === 'undefined') return;
  resizeAll(feature.settings);
  const workspace = feature.host.app.workspace;
  const pending = new Set();
  let all = false;
  const active = () => feature.observer === observer && !feature.unloaded && feature.settings.enabled;
  const schedule = () => {
    if (!active() || feature.frame) return;
    // Electron can suspend animation frames for hidden or minimized vaults.
    const hidden = document.hidden;
    feature.cancelFrame = hidden ? clearTimeout : cancelAnimationFrame;
    const enqueue = hidden ? callback => setTimeout(callback, 100) : requestAnimationFrame;
    feature.frame = enqueue(() => {
      if (!active()) return;
      feature.frame = null;
      if (all) resizeAll(feature.settings);
      else for (const table of pending) {
        if (table.isConnected && table.matches(TABLES)) resizeTable(feature.settings, table);
      }
      pending.clear();
      all = false;
    });
  };
  const observer = feature.observer = new MutationObserver(records => {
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
  observer.observe(document.body, { childList: true, subtree: true });
  const refresh = () => { all = true; schedule(); };
  feature.refs = ['layout-change', 'active-leaf-change', 'resize'].map(name => workspace.on(name, refresh));
}

function stopAutoSize(feature) {
  feature.observer?.disconnect();
  feature.observer = null;
  if (feature.frame) feature.cancelFrame(feature.frame);
  feature.frame = null;
  for (const ref of feature.refs || []) feature.host.app.workspace.offref?.(ref);
  feature.refs = [];
}

module.exports = { computeWidth, resizeAll, startAutoSize, stopAutoSize };
