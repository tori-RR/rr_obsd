'use strict';

const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'],
  [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];

function labelFor(value, format) {
  if (value < 1 || !Number.isSafeInteger(value)) return String(value);
  let text = '';
  if (format === 'upper-alpha' || format === 'lower-alpha') {
    for (let n = value; n; n = Math.floor((n - 1) / 26)) text = String.fromCharCode(65 + (n - 1) % 26) + text;
  } else if ((format === 'upper-roman' || format === 'lower-roman') && value <= 3999) {
    for (const [number, label] of ROMAN) {
      while (value >= number) { text += label; value -= number; }
    }
  } else return String(value);
  return format.startsWith('lower') ? text.toLowerCase() : text;
}

function measuredWidth(settings, rows, measure) {
  const suffix = (settings.separator || '').trimEnd();
  const first = settings.startFrom;
  const last = first + rows - 1;
  // Decimal counters use tabular numbers. Only the endpoints can have the most digits.
  if (settings.format === 'decimal') return Math.max(measure(first + suffix), measure(last + suffix));
  let widest = 0;
  for (let i = 0; i < rows; i++) widest = Math.max(widest, measure(labelFor(first + i, settings.format) + suffix));
  return widest;
}

const cache = new WeakMap();

// Store only record highs. Appending rows measures the new suffix, while a
// deletion (or another, shorter table) can reuse the earlier maximum.
function cachedWidth(state, settings, font, rows) {
  const suffix = (settings.separator || '').trimEnd();
  const key = JSON.stringify([font, settings.startFrom, settings.format, suffix]);
  let entry = state.widths.get(key);
  if (entry) state.widths.delete(key);
  else {
    if (state.widths.size >= 16) state.widths.delete(state.widths.keys().next().value);
    entry = { count: 0, peaks: [] };
  }
  state.widths.set(key, entry);
  const measure = text => state.context.measureText(text).width;
  if (settings.format === 'decimal') {
    entry.decimal ??= new Map();
    if (!entry.decimal.has(rows)) {
      state.context.font = font;
      if (entry.decimal.size >= 64) entry.decimal.delete(entry.decimal.keys().next().value);
      entry.decimal.set(rows, measuredWidth(settings, rows, measure));
    }
    return entry.decimal.get(rows);
  }
  const peaks = entry.peaks;
  if (rows > entry.count) {
    state.context.font = font;
    for (let i = entry.count; i < rows; i++) {
      const width = measure(labelFor(settings.startFrom + i, settings.format) + suffix);
      if (!peaks.length || width > peaks[peaks.length - 1].width) peaks.push({ row: i + 1, width });
    }
    entry.count = rows;
  }
  for (let i = peaks.length - 1; i >= 0; i--) {
    if (peaks[i].row <= rows) return peaks[i].width;
  }
  return 0;
}

function columnWidth(table, settings, rows) {
  const cell = table.tBodies[0]?.rows[0]?.cells[0];
  const doc = table.ownerDocument;
  if (!cell || !doc?.defaultView) return null;
  const style = doc.defaultView.getComputedStyle(cell, '::before');
  const font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');
  const padding = parseFloat(style.paddingRight) || 0;
  let state = cache.get(doc);
  if (!state) {
    const context = doc.createElement('canvas').getContext('2d');
    if (!context) return null;
    state = { context, widths: new Map() };
    cache.set(doc, state);
  }
  const width = cachedWidth(state, settings, font, rows);
  return Math.ceil(width + padding + (parseFloat(style.fontSize) || 16) * 0.6) + 'px';
}

function resetWidths(doc) {
  cache.delete(doc);
}

module.exports = { labelFor, measuredWidth, columnWidth, resetWidths };
