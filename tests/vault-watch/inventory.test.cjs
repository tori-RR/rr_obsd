'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { parseInventory } = require('../../src/modules/vault-watch/inventory');
const { Reconciler, normalizeRelativePath } = require('../../src/modules/vault-watch/reconciler');
const { indexedEntryMatches } = require('../../src/modules/vault-watch/obsidian-adapter');

const dir = 'D\t116444736000010000\t116444736000020000\t0\t目录';
const file = 'F\t116444736000012345\t116444736000020000\t8\t目录/a b.md';
const parse = s => parseInventory(s, normalizeRelativePath);

test('inventory decodes FILETIME and keeps case, Unicode and change time', () => {
  const rows = parse([dir, file, 'END\t2', ''].join('\r\n'));
  const info = rows.get('目录/a b.md');
  assert.equal(info.mtimeMs, 1.2345);
  assert.equal(info.signature, 'file:1.2345:2:8');
  const item = { path: '目录/a b.md', stat: { mtime: 1, size: 8 } };
  assert(indexedEntryMatches(item, item.path, info));
  assert(!indexedEntryMatches(item, item.path.toUpperCase(), info));
  assert(!indexedEntryMatches(item, item.path, rows.get('目录')));
  assert(!indexedEntryMatches({ ...item, children: [] }, item.path, info));
  assert(!indexedEntryMatches({ ...item, stat: null }, item.path, info));
});

test('inventory rejects partial, ambiguous or escaped rows before any diff', () => {
  for (const rows of [[dir], [dir, 'END\t2'], [file, 'END\t1'], [dir, dir, 'END\t2'],
    [dir, file.replace('a b', '..//x'), 'END\t2'], [dir, file.replace('F', 'Z'), 'END\t2'],
    [dir, file.replace('\t8\t', '\tNaN\t'), 'END\t2'], ['END\t0', dir, 'END\t2']]) {
    assert.throws(() => parse(rows.join('\n') + '\n'));
  }
  assert.equal(parse('END\t0\n').size, 0);
});

function fixture(t, options = {}) {
  const applied = [];
  const entry = { name: 'a.md', isSymbolicLink: () => false, isDirectory: () => false, isFile: () => true };
  const info = { kind: 'file', mtimeMs: 1, size: 8, signature: 'file:1:2:8' };
  const engine = new Reconciler({
    root: path.resolve('virtual'), debounceMs: 0,
    fs: { readdir: async () => [entry], lstat: async () => ({ ...entry, ...info, ctimeMs: 2 }) },
    inventory: async () => new Map([[entry.name, info]]),
    matchesLoaded: () => true, getLoadedPaths: () => [entry.name],
    applyPath: async name => { applied.push(name); }, ...options
  });
  t.after(() => engine.stop());
  return { engine, applied, info };
}

test('only matching startup entries skip, subsequent change time mismatch gets rechecked', async t => {
  const { engine, applied, info } = fixture(t);
  await engine.start();
  await engine.rescan('safety');
  assert.deepEqual(applied, []);
  info.signature = 'file:1:3:8';
  await engine.rescan('safety');
  assert.deepEqual(applied, ['a.md']);
  engine.matchesLoaded = () => false;
  await engine.rescan('safety');
  assert.equal(applied.length, 2);
});

test('startup cannot skip missing host signals or unknown timestamps', async t => {
  for (const [matchesLoaded, unknown] of [[null], [() => false], [() => { throw new Error('unsupported'); }], [() => true, true]]) {
    const { engine, applied, info } = fixture(t, { matchesLoaded });
    if (unknown) info.signature = null;
    await engine.start();
    assert.deepEqual(applied, ['a.md']);
  }
});

test('manual queued with startup, reconnect and overflow stay exhaustive', async t => {
  const { engine, applied } = fixture(t);
  const first = engine.start();
  assert.equal(engine.rescan('manual'), first);
  await first;
  await engine.setOnline(false);
  await engine.setOnline(true);
  await engine.rescan('overflow');
  assert.equal(engine.lastScan.inventory, 'standard');
  await engine.rescan('safety');
  assert.deepEqual(applied, ['a.md', 'a.md', 'a.md']);
});

test('reader error retries with complete standard walk and retains failed updates', async t => {
  const { engine, applied } = fixture(t, { inventory: async () => parse(dir + '\n') });
  await engine.start();
  assert.equal(engine.lastScan.inventory, 'fallback');
  assert.deepEqual(applied, ['a.md']);
  engine.fs.readdir = async () => { throw Object.assign(Error('offline'), { code: 'EIO' }); };
  await assert.rejects(engine.rescan('safety'), { code: 'EIO' });
  assert.equal(applied.length, 1);
});

test('due events run while reading, stop cancels the reader and prevents stale work', async t => {
  const entered = Promise.withResolvers(), applied = Promise.withResolvers();
  const { engine } = fixture(t, {
    inventory: signal => { entered.resolve(signal); return new Promise(() => {}); },
    applyPath: async name => { applied.resolve(name); }
  });
  const pending = engine.start();
  const signal = await entered.promise;
  engine.handleEvent({ type: 'update', path: 'a.md' });
  const timeout = setTimeout(() => applied.reject(Error('event starved')), 3000);
  t.after(() => clearTimeout(timeout));
  assert.equal(await applied.promise, 'a.md');
  engine.stop();
  assert.equal(await pending, false);
  assert(signal.aborted);
  assert.equal(engine.lastScan, null);
});
