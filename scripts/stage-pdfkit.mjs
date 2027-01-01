import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendorRoot = path.join(root, '.next', 'server', 'vendor');
const searchRoots = [root, path.join(root, 'server')];
const fontSrc = path.join(root, 'server', 'assets', 'fonts');
const logoSrc = path.join(root, 'server', 'assets', 'branding', 'dyar-logo.png');

function findPkg(name, fromDirs) {
  for (const fromDir of fromDirs) {
    let dir = fromDir;
    while (true) {
      const candidate = path.join(dir, 'node_modules', ...name.split('/'));
      if (existsSync(path.join(candidate, 'package.json'))) return candidate;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return undefined;
}

function collect(name, fromDirs, seen) {
  if (seen.has(name)) return;
  const src = findPkg(name, fromDirs);
  if (!src) {
    throw new Error(`stage-pdfkit: missing ${name}`);
  }
  seen.set(name, src);
  const pkg = JSON.parse(readFileSync(path.join(src, 'package.json'), 'utf8'));
  const nextFrom = [src, ...fromDirs];
  for (const dep of Object.keys(pkg.dependencies || {})) {
    collect(dep, nextFrom, seen);
  }
}

function copyPkgTree(destModules, seen) {
  mkdirSync(destModules, { recursive: true });
  for (const [name, src] of seen) {
    const dest = path.join(destModules, ...name.split('/'));
    mkdirSync(path.dirname(dest), { recursive: true });
    cpSync(src, dest, { recursive: true, dereference: true });
  }
}

function copyVendorAssets(destRoot) {
  const destFonts = path.join(destRoot, 'fonts');
  const destBranding = path.join(destRoot, 'branding');
  mkdirSync(destFonts, { recursive: true });
  cpSync(fontSrc, destFonts, { recursive: true, dereference: true });
  mkdirSync(destBranding, { recursive: true });
  cpSync(logoSrc, path.join(destBranding, 'dyar-logo.png'));
}

function stageVendor(destRoot, seen) {
  rmSync(destRoot, { recursive: true, force: true });
  copyPkgTree(path.join(destRoot, 'node_modules'), seen);
  copyVendorAssets(destRoot);
}

function assertStaged(file, label) {
  if (!existsSync(file)) {
    throw new Error(`stage-pdfkit: missing ${label}: ${path.relative(root, file)}`);
  }
}

if (!existsSync(path.join(root, '.next', 'server'))) {
  throw new Error('stage-pdfkit: run next build first');
}
if (!existsSync(fontSrc)) {
  throw new Error('stage-pdfkit: Arabic fonts missing under server/assets/fonts');
}
if (!existsSync(logoSrc)) {
  throw new Error('stage-pdfkit: DYAR logo missing under server/assets/branding');
}

const seen = new Map();
collect('pdfkit', searchRoots, seen);

stageVendor(vendorRoot, seen);

// Hostinger Framework=Next.js injects output:'standalone' and starts
// `.next/standalone/server.js`. App-root node_modules and `.next/server/vendor`
// are not part of that runtime unless copied here after next build.
const standalone = path.join(root, '.next', 'standalone');
if (existsSync(standalone)) {
  stageVendor(path.join(standalone, '.next', 'server', 'vendor'), seen);
  copyPkgTree(path.join(standalone, 'node_modules'), seen);
  const assetFonts = path.join(standalone, 'server', 'assets', 'fonts');
  const assetBrand = path.join(standalone, 'server', 'assets', 'branding');
  mkdirSync(assetFonts, { recursive: true });
  cpSync(fontSrc, assetFonts, { recursive: true, dereference: true });
  mkdirSync(assetBrand, { recursive: true });
  cpSync(logoSrc, path.join(assetBrand, 'dyar-logo.png'));
}

assertStaged(path.join(vendorRoot, 'node_modules', 'pdfkit', 'js', 'pdfkit.node.mjs'), 'pdfkit');
assertStaged(path.join(vendorRoot, 'fonts', 'Cairo-Regular.ttf'), 'Cairo');
assertStaged(path.join(vendorRoot, 'branding', 'dyar-logo.png'), 'logo');

if (existsSync(standalone)) {
  assertStaged(
    path.join(standalone, 'node_modules', 'pdfkit', 'js', 'pdfkit.node.mjs'),
    'standalone pdfkit'
  );
  assertStaged(
    path.join(standalone, '.next', 'server', 'vendor', 'fonts', 'Cairo-Regular.ttf'),
    'standalone Cairo'
  );
  assertStaged(
    path.join(standalone, 'server', 'assets', 'branding', 'dyar-logo.png'),
    'standalone logo'
  );
}

const target = existsSync(standalone)
  ? `${path.relative(root, vendorRoot)} and ${path.relative(root, standalone)}`
  : path.relative(root, vendorRoot);
console.log(`stage-pdfkit: copied ${seen.size} packages to ${target}`);
