'use strict';

const { resolveFontFamily } = require('./fonts');

// Keep the dynamic stylesheet scoped to the enabled module.
function applyStyle(settings) {
  if (typeof document === "undefined") return;
  removeStyle();
  if (!settings.enabled) return;

  const offset = settings.startFrom - 1;
  const sepRaw = settings.separator || "";
  const sepTrimmed = sepRaw.replace(/\s+$/, "");
  const trailingSpaces = sepRaw.length - sepTrimmed.length;
  const sep = sepTrimmed.replace(/"/g, '\\"');
  const padRight = (0.4 + trailingSpaces * 0.35).toFixed(2) + "em";
  const fmt = settings.format;
  const fontFamily = resolveFontFamily(settings);
  const fontSize = settings.fontSize || "1em";
  const fontWeight = settings.fontWeight || "600";

  const style = document.createElement("style");
  style.id = "table-row-number-style";
  style.textContent = `
.markdown-preview-view table,
.markdown-source-view.is-live-preview table {
  counter-reset: row-num ${offset};
}
.markdown-preview-view table tbody tr,
.markdown-source-view.is-live-preview table tbody tr {
  counter-increment: row-num;
}
.markdown-preview-view table thead tr th:first-child,
.markdown-preview-view table tbody tr td:first-child,
.markdown-source-view.is-live-preview table thead tr th:first-child,
.markdown-source-view.is-live-preview table tbody tr td:first-child {
  padding-left: var(--trn-width, 3em) !important;
  position: relative;
}
.markdown-preview-view table tbody tr td:first-child::before,
.markdown-source-view.is-live-preview table tbody tr td:first-child::before {
  content: counter(row-num, ${fmt}) "${sep}";
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: var(--trn-width, 3em);
  padding-right: ${padRight};
  box-sizing: border-box;
  text-align: right;
  color: var(--text-muted);
  font-family: ${fontFamily};
  font-size: ${fontSize};
  font-weight: ${fontWeight};
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  user-select: none;
  white-space: nowrap;
  overflow: hidden;
}
.side-dock-ribbon-action.is-active[aria-label*="行号"] {
  color: var(--interactive-accent);
}
/* 字体输入行的 refresh 按钮悬停 */
.trn-font-refresh {
  cursor: pointer;
}
.trn-font-refresh svg {
  transition: transform 0.3s;
}
.trn-font-refresh.is-loading svg {
  animation: trn-spin 0.8s linear infinite;
  transform-origin: center;
}
@keyframes trn-spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }
`;
  document.head.appendChild(style);
}

function removeStyle() {
  if (typeof document === "undefined") return;
  const el = document.getElementById("table-row-number-style");
  if (el) el.remove();
}

module.exports = { applyStyle, removeStyle };
