import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webSrcDir = path.join(__dirname, 'web-src');
const appBundleDir = path.join(__dirname, 'app');
const distSrc = path.join(webSrcDir, 'dist');
const distDest = path.join(appBundleDir, 'dist');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

if (!fs.existsSync(path.join(webSrcDir, 'node_modules'))) {
  execFileSync(npmCmd, ['--prefix', webSrcDir, 'install', '--no-audit', '--no-fund'], { stdio: 'inherit' });
}

execFileSync(npmCmd, ['--prefix', webSrcDir, 'run', 'build'], { stdio: 'inherit' });

const requireFromWebSrc = createRequire(path.join(webSrcDir, 'package.json'));
const { build } = requireFromWebSrc('esbuild');

fs.rmSync(appBundleDir, { recursive: true, force: true });
fs.mkdirSync(appBundleDir, { recursive: true });
fs.cpSync(distSrc, distDest, { recursive: true, force: true });

const icoSrc = path.join(__dirname, 'build', 'icon.ico');
const pngSrc = path.join(__dirname, 'build', 'icon.png');
const traySrc = path.join(__dirname, 'tray-icon.png');
if (fs.existsSync(icoSrc)) fs.copyFileSync(icoSrc, path.join(appBundleDir, 'icon.ico'));
if (fs.existsSync(pngSrc)) fs.copyFileSync(pngSrc, path.join(appBundleDir, 'icon.png'));
if (fs.existsSync(traySrc)) fs.copyFileSync(traySrc, path.join(appBundleDir, 'tray-icon.png'));

await build({
  entryPoints: [path.join(webSrcDir, 'server.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['vite'],
  outfile: path.join(appBundleDir, 'server.cjs'),
  logLevel: 'info',
});

console.log('Prepared app/server.cjs, assets, and app/dist/');
