'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeWidth } = require('../../src/modules/table-row-number/auto-size');
const { loadModule } = require('../helpers/load-module.cjs');
const { columnWidth, measuredWidth, resetWidths } = require('../../src/modules/table-row-number/labels');

function measurementFixture() {
  const style = { fontStyle: 'normal', fontWeight: '600', fontSize: '10px', fontFamily: 'serif', paddingRight: '4px' };
  const measured = [];
  const width = text => Array.from(text, c => c === 'I' ? 2 : c === 'W' ? 14 : 6).reduce((a, b) => a + b, 0);
  const ctx = { measureText(text) { measured.push(text); return { width: width(text) }; } };
  const doc = { defaultView: { getComputedStyle: () => style }, createElement: () => ({ getContext: () => ctx }) };
  const table = { ownerDocument: doc, tBodies: [{ rows: [{ cells: [{}] }] }] };
  return { doc, table, measured, style, width };
}

test('growing and shrinking tables reuse exact maxima, including Roman fallback and alphabetic wrap', () => {
  for (const [format, startFrom] of [['upper-roman', 3780], ['lower-alpha', 1], ['upper-alpha', 26]]) {
    const { table, measured, width } = measurementFixture();
    const settings = { format, startFrom, separator: ') ' };
    for (const n of [1, 25, 1000, 1001, 108, 2, 999, 1002]) {
      const expected = measuredWidth(settings, n, width) + 10 + 'px';
      assert.equal(columnWidth(table, settings, n), expected);
    }
    assert.equal(measured.length, 1002);
  }
});

test('font, suffix, offset and document changes isolate measurements and limit retained styles', () => {
  const a = measurementFixture(), b = measurementFixture();
  const s = { format: 'upper-alpha', startFrom: 1, separator: '.' };
  const width = columnWidth(a.table, s, 3);
  columnWidth(b.table, s, 3);
  assert.equal(b.measured.length, 3);
  a.style.paddingRight = '8px';
  assert.equal(parseInt(columnWidth(a.table, s, 3)), parseInt(width) + 4);
  assert.equal(a.measured.length, 3);
  a.style.fontWeight = '700';
  columnWidth(a.table, s, 3);
  columnWidth(a.table, { ...s, separator: '!' }, 3);
  columnWidth(a.table, { ...s, startFrom: 2 }, 3);
  assert.equal(a.measured.length, 12);
  resetWidths(a.doc);
  columnWidth(a.table, s, 3);
  columnWidth(b.table, s, 3);
  assert.equal(a.measured.length, 15);
  assert.equal(b.measured.length, 3);
  for (let i = 0; i < 16; i++) columnWidth(a.table, { ...s, separator: String(i) }, 1);
  columnWidth(a.table, s, 3);
  assert.equal(a.measured.length, 34);
});

test('decimal measurements are reused across interleaved tables with different lengths', () => {
  const { table, measured } = measurementFixture();
  for (const rows of [2, 3000, 2, 3000]) columnWidth(table, { startFrom: 1, format: 'decimal' }, rows);
  assert.deepEqual(measured, ['1', '2', '1', '3000']);
});

test('disable restores earlier inline widths without touching later third-party changes', async () => {
  const tables = ['', '7em', '4px'].map(initial => {
    let width = initial;
    return { tBodies: [{ rows: { length: 2 } }], style: {
      getPropertyValue: () => width, setProperty(k, value) { width = value; }, removeProperty() { width = ''; },
    } };
  });
  const document = { querySelectorAll: () => tables, createElement: () => ({ remove() {} }), head: { appendChild() {} } };
  const { TableRowNumberModule } = loadModule('table-row-number', { obsidian: {} }, {
    document, MutationObserver: class { observe() {} disconnect() {} },
  });
  const host = { app: { workspace: { on() {} } }, addCommand() {}, addRibbonIcon() {} };
  const feature = new TableRowNumberModule(host, { enabled: true, startFrom: 1, format: 'decimal' });
  await feature.onload();
  feature.settings.fontSize = '2em';
  feature.reapply();
  tables[2].style.setProperty('--rr-trn-width', '17px');
  feature.settings.enabled = false;
  feature.reapply();
  assert.deepEqual(tables.map(table => table.style.getPropertyValue('--rr-trn-width')), ['', '7em', '17px']);
});

test('pop-outs own their observers, font invalidation, frame cancellation and styles', async () => {
  function makeWindow() {
    const row = measurementFixture(), doc = row.doc;
    const listeners = new Map(), frames = new Map(), styles = new Set();
    let next = 0, observing = 0;
    row.table.style = { getPropertyValue() {}, setProperty() {} };
    doc.querySelectorAll = () => [row.table];
    doc.body = { appendChild: style => styles.add(style) };
    const canvas = doc.createElement;
    doc.createElement = tag => tag === 'style' ? { remove() { styles.delete(this); } } : canvas();
    doc.fonts = { addEventListener: (k, cb) => listeners.set(k, cb), removeEventListener: k => listeners.delete(k) };
    Object.assign(doc.defaultView, {
      MutationObserver: class { observe() { observing++; } disconnect() { observing--; } },
      requestAnimationFrame(cb) { frames.set(++next, cb); return next; },
      cancelAnimationFrame(id) { frames.delete(id); },
    });
    return { ...row, frames, styles, listeners, observing: () => observing,
      run() { for (const cb of frames.values()) cb(); frames.clear(); } };
  }
  const main = makeWindow(), popup = makeWindow(), events = new Map();
  const leaf = { containerEl: { ownerDocument: popup.doc } };
  const workspace = { getLeavesOfType: () => [leaf],
    on(name, cb) { events.set(name, cb); return name; }, offref(name) { events.delete(name); } };
  const { TableRowNumberModule } = loadModule('table-row-number', { obsidian: {} }, { document: main.doc });
  const feature = new TableRowNumberModule({ app: { workspace }, addCommand() {}, addRibbonIcon() {} },
    { enabled: true, startFrom: 1, format: 'upper-alpha' });
  await feature.onload();
  events.get('layout-change')();
  events.get('window-open')();
  assert.equal(popup.observing(), 1);
  assert.equal(popup.styles.size, 1);
  popup.listeners.get('loadingdone')();
  popup.run();
  main.run();
  assert.equal(popup.measured.length, 2);
  assert.equal(main.measured.length, 1);
  events.get('css-change')();
  const late = [...popup.frames.values()][0];
  popup.doc.defaultView.closed = true;
  events.get('window-close')();
  late();
  main.run();
  assert.equal(main.measured.length, 2);
  assert.equal(popup.measured.length, 2);
  assert.equal(popup.styles.size + popup.frames.size + popup.listeners.size + popup.observing(), 0);
  const stale = events.get('layout-change');
  feature.onunload();
  stale();
  assert.equal(main.styles.size + main.frames.size + main.listeners.size + main.observing() + events.size, 0);
});

test('fallback widths include the longest decimal, alphabetic and Roman label', () => {
  const base = { separator: '. ', startFrom: 1, fontSize: '1em' };
  assert.equal(computeWidth({ ...base, format: 'decimal', startFrom: 99 }, 2), '3.56em');
  assert.equal(computeWidth({ ...base, format: 'lower-alpha' }, 27), '2.80em');
  assert.equal(computeWidth({ ...base, format: 'upper-roman' }, 9), '4.58em');
});

test('the table module applies the configured counter and removes its stylesheet on unload', async () => {
  let style;
  const document = {
    createElement: () => ({ remove() { style = null; } }),
    head: { appendChild(el) { style = el; } },
    getElementById: id => style?.id === id ? style : null,
    querySelectorAll: () => [],
  };
  const { TableRowNumberModule } = loadModule('table-row-number', { obsidian: {} }, {
    document, MutationObserver: class { observe() {} disconnect() {} },
  });
  const host = { app: { workspace: { on() {} } }, registerEvent() {}, addRibbonIcon() {}, addCommand() {} };
  const feature = new TableRowNumberModule(host, { enabled: true, startFrom: 5, format: 'decimal', separator: '. ' });
  await feature.onload();
  assert.ok(style.textContent.includes('counter-reset: rr-row-num 4;'));
  assert.ok(style.textContent.includes('content: counter(rr-row-num, decimal) ".";'));
  feature.onunload();
  assert.equal(style, null);
});

test('disabled tables do no work and unload cancels queued frames and saves', async () => {
  let scans = 0, frames = 0, released = 0, styles = 0, finish;
  const document = {
    createElement: () => ({ remove() {} }), head: { appendChild() { styles++; } },
    getElementById: () => null, querySelectorAll() { scans++; return []; },
  };
  const { TableRowNumberModule } = loadModule('table-row-number', { obsidian: { Notice: class {} } }, {
    document, MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame() { return ++frames; }, cancelAnimationFrame() { frames--; },
  });
  const events = new Map();
  const host = { app: { workspace: { on(k, cb) { events.set(k, cb); return k; }, offref(k) { released++; events.delete(k); } } },
    registerEvent() {}, addRibbonIcon() {}, addCommand() {} };
  const feature = new TableRowNumberModule(host, { enabled: false }, () => new Promise(r => { finish = r; }));
  await feature.onload();
  assert.equal(scans, 0);
  feature.settings.enabled = true;
  feature.reapply();
  events.get('resize')();
  assert.equal(frames, 1);
  feature.settings.enabled = false;
  feature.reapply();
  assert.equal(frames, 0);
  assert.ok(released > 0);
  const before = styles;
  const pending = feature.toggleEnabled();
  feature.onunload();
  finish();
  await pending;
  assert.equal(styles, before);
  assert.equal(events.size, 0);
});

test('unrelated mutations do not rescan tables and repeated row edits avoid style writes', async () => {
  let observe, next, scans = 0, writes = 0, width = '';
  const table = { isConnected: true, matches: () => true, tBodies: [{ rows: { length: 4 } }],
    querySelectorAll: () => ({ length: 4 }), style: {
      getPropertyValue: () => width, setProperty(k, v) { writes++; width = v; },
    } };
  const document = { querySelectorAll() { scans++; return [table]; }, createElement: () => ({ remove() {} }), head: { appendChild() {} } };
  const { TableRowNumberModule } = loadModule('table-row-number', { obsidian: {} }, {
    document, MutationObserver: class { constructor(cb) { observe = cb; } observe() {} disconnect() {} },
    requestAnimationFrame(cb) { next = cb; return 1; }, cancelAnimationFrame() {},
  });
  const host = { app: { workspace: { on() {} } }, addRibbonIcon() {}, addCommand() {} };
  const feature = new TableRowNumberModule(host, { enabled: true, startFrom: 1, format: 'decimal' });
  await feature.onload();
  observe([{ target: {}, addedNodes: [] }]);
  assert.equal(next, undefined);
  observe([{ target: { closest: () => table }, addedNodes: [] }]);
  next();
  assert.equal(scans, 1);
  assert.equal(writes, 1);
  feature.onunload();
});

test('column width includes the widest actual label, custom offset and suffix', () => {
  const { labelFor, measuredWidth } = require('../../src/modules/table-row-number/labels');
  assert.equal(labelFor(703, 'lower-alpha'), 'aaa');
  assert.equal(labelFor(3888, 'upper-roman'), 'MMMDCCCLXXXVIII');
  assert.equal(labelFor(4000, 'upper-roman'), '4000');
  assert.equal(labelFor(-5, 'lower-alpha'), '-5');
  const settings = { startFrom: 26, format: 'upper-alpha', separator: ') ' };
  const labels = [];
  const measure = s => { labels.push(s); return s.length * 10; };
  assert.equal(measuredWidth(settings, 2, measure), 30);
  assert.deepEqual(labels, ['Z)', 'AA)']);
});

test('hidden vaults size added tables without waiting for a suspended animation frame', async () => {
  let next, observe, width;
  const document = { hidden: true, querySelectorAll: () => [], createElement: () => ({ remove() {} }), head: { appendChild() {} } };
  const { TableRowNumberModule } = loadModule('table-row-number', { obsidian: {} }, {
    document, MutationObserver: class { constructor(cb) { observe = cb; } observe() {} disconnect() {} },
    setTimeout(cb) { next = cb; return 1; },
  });
  const host = { app: { workspace: { on() {} } }, addRibbonIcon() {}, addCommand() {} };
  const feature = new TableRowNumberModule(host, { enabled: true, startFrom: 1, format: 'decimal' });
  await feature.onload();
  const table = { isConnected: true, nodeType: 1, matches: () => true, tBodies: [{ rows: { length: 8 } }],
    style: { getPropertyValue: () => width, setProperty(k, v) { width = v; } } };
  observe([{ target: {}, addedNodes: [table] }]);
  next();
  assert.ok(width);
  feature.onunload();
});
