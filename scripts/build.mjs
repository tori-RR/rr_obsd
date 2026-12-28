import { build, stop } from 'esbuild';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
if (pkg.version !== manifest.version) throw new Error('Package and manifest versions differ.');
const out = 'dist/rr_obsd';
const files = [
  'manifest.json', 'versions.json', 'LICENSE', 'README.md', 'CHANGELOG.md',
  'native/watch.ps1', 'native/inventory.ps1', 'docs/INSTALLATION.md', 'docs/USAGE.md', 'docs/VAULT-WATCH.md',
  'docs/DEVELOPMENT.md', 'docs/ARCHITECTURE.md', 'docs/VALIDATION.md', 'docs/LEGACY-PLUGINS.md',
];

// An installable folder can survive multiple builds. Never ship unrelated files.
const expected = new Set([...files, 'main.js', 'styles.css']);
async function checkOutput(prefix = '') {
  for (const entry of await readdir(out + '/' + prefix, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory() && ['native', 'docs'].includes(name)) await checkOutput(name + '/');
    else if (!entry.isFile() || !expected.has(name)) throw new Error('Unexpected build output: ' + name);
  }
}

await mkdir(out, { recursive: true });
await checkOutput();
for (const dir of ['native', 'docs']) await mkdir(out + '/' + dir, { recursive: true });
try {
  await build({
    entryPoints: ['src/main.js'],
    bundle: true,
    external: ['obsidian'],
    platform: 'node',
    format: 'cjs',
    target: 'es2022',
    outfile: out + '/main.js',
    sourcemap: false,
    banner: { js: '/* RR Obsd Toolbox — MIT; source: https://github.com/tori-RR/rr_obsd */' },
    logLevel: 'info'
  });
} finally {
  stop();
}
const styles = await Promise.all(['src/modules/floating-new-note/styles.css', 'src/settings.css']
  .map(file => readFile(file, 'utf8')));
await writeFile(out + '/styles.css', styles.join('\n'));
for (const file of files) await copyFile(file, out + '/' + file);
