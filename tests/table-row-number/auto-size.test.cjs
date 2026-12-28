'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeWidth } = require('../../src/modules/table-row-number/auto-size');
const { loadModule } = require('../helpers/load-module.cjs');

test('row widths preserve the existing decimal, alphabetic and Roman calculations', () => {
  const base = { separator: '. ', startFrom: 1, fontSize: '1em' };
  assert.equal(computeWidth({ ...base, format: 'decimal', startFrom: 99 }, 2), '3.56em');
  assert.equal(computeWidth({ ...base, format: 'lower-alpha' }, 27), '2.80em');
  assert.equal(computeWidth({ ...base, format: 'upper-roman' }, 9), '5.30em');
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
  assert.ok(style.textContent.includes('counter-reset: row-num 4;'));
  assert.ok(style.textContent.includes('content: counter(row-num, decimal) ".";'));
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
