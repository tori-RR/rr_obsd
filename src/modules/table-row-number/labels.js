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

function columnWidth(table, settings, rows) {
  const cell = table.tBodies[0]?.rows[0]?.cells[0];
  const doc = table.ownerDocument;
  if (!cell || !doc?.defaultView) return null;
  const style = doc.defaultView.getComputedStyle(cell, '::before');
  const font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');
  const padding = parseFloat(style.paddingRight) || 0;
  const key = JSON.stringify([font, padding, rows, settings.startFrom, settings.format, settings.separator]);
  let state = cache.get(doc);
  if (!state) {
    const context = doc.createElement('canvas').getContext('2d');
    if (!context) return null;
    state = { context, widths: new Map() };
    cache.set(doc, state);
  }
  if (state.widths.has(key)) return state.widths.get(key);
  state.context.font = font;
  const width = measuredWidth(settings, rows, text => state.context.measureText(text).width);
  const result = Math.ceil(width + padding + (parseFloat(style.fontSize) || 16) * 0.6) + 'px';
  if (state.widths.size >= 256) state.widths.clear();
  state.widths.set(key, result);
  return result;
}

module.exports = { labelFor, measuredWidth, columnWidth };
