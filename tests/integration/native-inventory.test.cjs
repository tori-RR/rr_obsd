'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { readInventory } = require('../../src/modules/vault-watch/inventory');
const { normalizeRelativePath } = require('../../src/modules/vault-watch/reconciler');

test('real Windows directory reader spans pages and excludes dot paths and Junctions', {
  skip: process.platform !== 'win32', timeout: 90000
}, async t => {
  const base = await fs.realpath(os.tmpdir());
  const folder = await fs.mkdtemp(path.join(base, 'rr-inventory-'));
  const root = path.join(folder, 'vault'), sibling = path.join(folder, 'outside');
  const junction = path.join(root, 'link');
  t.after(async () => {
    const resolved = await fs.realpath(folder);
    assert.equal(path.dirname(resolved), base);
    assert.match(path.basename(resolved), /^rr-inventory-/);
    if ((await fs.lstat(junction).catch(() => null))?.isSymbolicLink()) await fs.unlink(junction);
    await fs.rm(resolved, { recursive: true });
  });
  await fs.mkdir(root);
  await fs.mkdir(sibling);
  await fs.writeFile(path.join(sibling, 'unrelated.md'), 'skip');
  await fs.symlink(sibling, junction, 'junction');
  await fs.mkdir(path.join(root, '.hidden'));
  await fs.mkdir(path.join(root, '空 目录'));
  for (let i = 0; i < 700; i += 20) {
    await Promise.all(Array.from({ length: 20 }, (_, j) =>
      fs.writeFile(path.join(root, 'unicode 笔记 ' + (i + j) + '.md'), 'test', { flag: 'wx' })));
  }
  const script = path.resolve(__dirname, '../../native/inventory.ps1');
  const rows = await readInventory(root, script, new AbortController().signal, normalizeRelativePath);
  assert.equal(rows.size, 701);
  assert.equal(rows.get('空 目录').kind, 'directory');
  for (let i = 0; i < 700; i++) assert.equal(rows.get('unicode 笔记 ' + i + '.md').size, 4);
  await assert.rejects(readInventory(junction, script, new AbortController().signal, normalizeRelativePath));
});
