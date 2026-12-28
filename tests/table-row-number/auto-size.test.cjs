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
