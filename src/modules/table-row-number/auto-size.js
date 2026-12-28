'use strict';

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
  let maxLabelLen;
  const fmt = settings.format;
  if (fmt === "decimal") {
    const maxNum = settings.startFrom + rowCount - 1;
    maxLabelLen = String(Math.max(1, maxNum)).length;
  } else if (fmt === "lower-alpha" || fmt === "upper-alpha") {
    maxLabelLen = rowCount <= 26 ? 1 : rowCount <= 702 ? 2 : 3;
  } else {
    maxLabelLen = rowCount < 4 ? 1 : rowCount < 9 ? 3 : rowCount < 39 ? 5 : 7;
  }
  const charW = CHAR_WIDTH[fmt] || 0.62;
  const sepW = (settings.separator || "").length * 0.35;
  const sizeFactor = fontSizeFactor(settings);
  const decorMul = (settings.fontFamilyPreset === "display" ||
                    settings.fontFamilyPreset === "rounded") ? 1.15 : 1.0;
  const em = (maxLabelLen * charW + sepW) * sizeFactor * decorMul + 1.0;
  return em.toFixed(2) + "em";
}

function resizeAll(settings, root) {
  if (typeof document === "undefined") return;
  const scope = root || document;
  const tables = scope.querySelectorAll(
    ".markdown-preview-view table, .markdown-source-view.is-live-preview table"
  );
  tables.forEach((tbl) => {
    const rows = tbl.querySelectorAll("tbody tr").length;
    if (rows === 0) return;
    tbl.style.setProperty("--trn-width", computeWidth(settings, rows));
  });
}

function startAutoSize(feature) {
  if (typeof document === "undefined") return;
  resizeAll(feature.settings);
  let raf = 0;
  const debounced = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; resizeAll(feature.settings); });
  };
  feature.observer = new MutationObserver(debounced);
  feature.observer.observe(document.body, { childList: true, subtree: true });
  feature.host.registerEvent(feature.host.app.workspace.on("layout-change", debounced));
  feature.host.registerEvent(feature.host.app.workspace.on("active-leaf-change", debounced));
  feature.host.registerEvent(feature.host.app.workspace.on("resize", debounced));
}

function stopAutoSize(feature) {
  if (feature.observer) { feature.observer.disconnect(); feature.observer = null; }
}

module.exports = { computeWidth, resizeAll, startAutoSize, stopAutoSize };
