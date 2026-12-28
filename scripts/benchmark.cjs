'use strict';
const path = require('node:path');
const { Reconciler } = require('../src/modules/vault-watch/reconciler');

async function benchmark() {
  // In-memory only. Timings do not model SMB latency or host rendering.
  const root = path.resolve('virtual');
  const tree = new Map([['', []]]);
  const loaded = [];
  function add(parent, name, directory) {
    const key = parent ? parent + '/' + name : name;
    if (directory) tree.set(key, []);
    tree.get(parent).push({ name, isDirectory: () => directory, isSymbolicLink: () => false, isFile: () => !directory });
    loaded.push(key);
    return key;
  }
  const targets = [];
  for (let i = 0; i < 100; i++) {
    const folder = add(add('', 'root' + i, true), 'notes', true);
    for (let j = 0; j < (i < 33 ? 24 : 23); j++) targets.push(add(folder, j + '.md', false));
  }
  let lists = 0, stats = 0, reads = 0;
  const relative = target => path.relative(root, target).split(path.sep).join('/');
  const fs = {
    async readdir(target) { reads++; return tree.get(relative(target)); },
    async lstat(target) {
      stats++;
      const directory = tree.has(relative(target));
      return { mtimeMs: 1, ctimeMs: 1, size: 1, isSymbolicLink: () => false,
        isDirectory: () => directory, isFile: () => !directory };
    },
  };
  const engine = new Reconciler({ root, fs, getLoadedPaths: () => { lists++; return loaded; }, applyPath: async () => {} });
  await engine.start();
  for (const count of [0, 500]) {
    const timings = [];
    for (let round = 0; round < 6; round++) {
      lists = stats = reads = 0;
      const start = performance.now();
      if (!count) await engine.rescan('safety');
      else {
        for (const name of targets.slice(0, count)) engine.handleEvent({ type: 'update', path: name });
        await engine.flush();
      }
      if (round) timings.push(performance.now() - start);
    }
    console.log({ entries: loaded.length, count, lists, stats, reads, medianMs: timings.sort((a, b) => a - b)[2].toFixed(2) });
  }
  engine.stop();
}
benchmark();
