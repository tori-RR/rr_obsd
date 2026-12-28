'use strict';

const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');

// Share the host stubs and fake timers across files of one feature, never across tests.
function loadModule(name, stubs, globals = {}) {
  const cache = new Map();
  function load(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const local = createRequire(filename);
    const module = { exports: {} };
    cache.set(filename, module);
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
      module, console, setTimeout, clearTimeout, ...globals,
      require(id) {
        if (Object.hasOwn(stubs, id)) return stubs[id];
        if (id.startsWith('.')) return load(local.resolve(id));
        throw new Error('Unexpected dependency: ' + id);
      },
    }, { filename });
    return module.exports;
  }
  return load(require.resolve('../../src/modules/' + name));
}

module.exports = { loadModule };
