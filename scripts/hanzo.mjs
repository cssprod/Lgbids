// Builds the native Hanzo.app static bundle (`dist/hanzo/`) backed by
// Hanzo IAM (OIDC PKCE) and Hanzo Base (`lgbids_*` collections), with instant
// localStorage preview mode when signed out.
//
// Emits:
//   - dist/hanzo/index.html
//   - dist/hanzo/auth/callback/index.html (copy of index.html for OAuth redirects)
//   - dist/hanzo/404.html (copy of index.html for SPA deep routes)
import { copyFileSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

process.env.VITE_HANZO = '1';
delete process.env.VITE_MOCK;
delete process.env.VITE_PROTOTYPE;

const outDir = fileURLToPath(new URL('../dist/hanzo', import.meta.url));
await build({
  configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
  build: { outDir, emptyOutDir: true, sourcemap: false },
});

const indexHtml = join(outDir, 'index.html');
const callbackDir = join(outDir, 'auth', 'callback');
mkdirSync(callbackDir, { recursive: true });
copyFileSync(indexHtml, join(callbackDir, 'index.html'));
copyFileSync(indexHtml, join(outDir, '404.html'));
writeFileSync(join(outDir, 'robots.txt'), 'User-agent: *\nAllow: /\n');

function totalBytes(dir) {
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    bytes += entry.isDirectory() ? totalBytes(p) : statSync(p).size;
  }
  return bytes;
}

const bytes = totalBytes(outDir);
const maxBytes = 16 * 1024 * 1024;
if (bytes > maxBytes) {
  console.error(`Hanzo static bundle too large: ${(bytes / 1024 / 1024).toFixed(2)} MiB (limit 16 MiB).`);
  process.exit(1);
}
console.log(`Hanzo static app built in ${outDir} (${(bytes / 1024).toFixed(1)} KiB total).`);
