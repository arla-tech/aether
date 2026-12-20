import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(webDir, '..');
const appOutDir = path.join(webDir, 'app');
const releasesDir = path.join(webDir, 'releases');

fs.rmSync(appOutDir, { recursive: true, force: true });
fs.mkdirSync(appOutDir, { recursive: true });
fs.mkdirSync(releasesDir, { recursive: true });

console.log('Building standalone web version into web/app/...');
execFileSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vite', 'build', '--base=./', `--outDir=${appOutDir}`],
  { cwd: rootDir, stdio: 'inherit' }
);

const candidateBinaries = [
  path.join(rootDir, 'android', 'release', 'Aether-0.1.000.apk'),
  path.join(rootDir, 'desktop', 'release', 'Aether-0.1.087-Installer.exe'),
  path.join(rootDir, 'desktop', 'release', 'Aether-0.1.087-portable.exe'),
];

for (const file of candidateBinaries) {
  if (fs.existsSync(file)) {
    const dest = path.join(releasesDir, path.basename(file));
    fs.copyFileSync(file, dest);
    console.log(`Copied ${path.basename(file)} -> web/releases/`);
  }
}

console.log('Done. Standalone package is ready inside /web/.');
