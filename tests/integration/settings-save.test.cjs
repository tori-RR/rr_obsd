'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSettingsWriter } = require('../../src/settings-writer');

test('bursts coalesce, writes stay serialized and teardown flushes the final change', async () => {
  const writes = [];
  let finish;
  const writer = createSettingsWriter(async () => {
    writes.push('save');
    if (writes.length === 1) await new Promise(r => { finish = r; });
  }, assert.fail, 1000);
  for (let i = 0; i < 50; i++) writer.schedule();
  assert.equal(writes.length, 0);
  writer.flush();
  await Promise.resolve();
  assert.equal(writes.length, 1);
  writer.schedule();
  const done = writer.close();
  writer.schedule();
  assert.equal(writes.length, 1);
  finish();
  await done;
  assert.equal(writes.length, 2);
});

test('a failed save is reported and does not poison the next write', async () => {
  let calls = 0, errors = 0;
  const writer = createSettingsWriter(async () => { if (!calls++) throw Error('offline'); }, () => errors++);
  writer.schedule();
  await writer.flush();
  writer.schedule();
  await writer.close();
  assert.equal(errors, 1);
  assert.equal(calls, 2);
});

test('a transient settings failure recovers without another edit', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const writer = createSettingsWriter(async () => { if (!calls++) throw Error(); }, () => {});
  writer.schedule();
  await writer.flush();
  t.mock.timers.tick(1000);
  await writer.flush();
  assert.equal(calls, 2);
  await writer.close();
});

test('settings retries stop after three attempts and close flushes a pending retry once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const notices = [];
  let calls = 0;
  const writer = createSettingsWriter(async () => { calls++; throw Error(); }, (_, retry) => notices.push(!!retry));
  writer.schedule();
  await writer.flush();
  for (const ms of [1000, 3000, 10000, 60000]) {
    t.mock.timers.tick(ms);
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(calls, 4);
  assert.deepEqual(notices, [true, false]);
  writer.schedule();
  await writer.flush();
  await writer.close();
  t.mock.timers.tick(60000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 6);
});
