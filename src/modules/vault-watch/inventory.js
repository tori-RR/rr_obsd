'use strict';

const { execFile } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const run = promisify(execFile);
const invalid = () => new Error('Incomplete Windows inventory');

// Use the same seconds + fractional milliseconds as Node's lstat on Windows,
// so manual and event confirmations can seed the next batch check.
function milliseconds(ticks) {
  const delta = BigInt(ticks) - 116444736000000000n;
  return Number(delta / 10000000n) * 1000 + Number(delta % 10000000n) / 10000;
}

function parseInventory(output, normalize) {
  const rows = output.split(/\r?\n/);
  if (rows.pop() !== '') throw invalid();
  const end = rows.pop();
  if (end !== 'END\t' + rows.length) throw invalid();
  const entries = new Map();
  for (const row of rows) {
    const fields = row.split('\t');
    const [type, write, change, bytes, name] = fields;
    if (fields.length !== 5 || (type !== 'D' && type !== 'F') ||
        !/^\d{1,19}$/.test(write) || !/^\d{1,19}$/.test(change) || !/^\d+$/.test(bytes) ||
        !Number.isSafeInteger(Number(bytes)) || normalize(name) !== name || entries.has(name)) throw invalid();
    const parent = name.lastIndexOf('/');
    if (parent >= 0 && entries.get(name.slice(0, parent))?.kind !== 'directory') throw invalid();
    const kind = type === 'D' ? 'directory' : 'file';
    const mtimeMs = milliseconds(write);
    const signature = write === '0' || change === '0' ? null :
      [kind, mtimeMs, milliseconds(change), Number(bytes)].join(':');
    entries.set(name, { kind, mtimeMs, size: Number(bytes), signature });
  }
  return entries;
}

async function readInventory(root, helperPath, signal, normalize) {
  const script = await readFile(helperPath, { encoding: 'utf8', signal });
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  if (!encoded.length || encoded.length > 30000) throw invalid();
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32',
    'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await run(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    windowsHide: true, signal, timeout: 60000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, OVW_ROOT: root }
  });
  return parseInventory(stdout, normalize);
}

module.exports = { readInventory, parseInventory };
