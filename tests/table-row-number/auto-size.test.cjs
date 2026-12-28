'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeWidth } = require('../../src/modules/table-row-number/auto-size');
const { loadModule } = require('../helpers/load-module.cjs');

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
