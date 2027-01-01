import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destRoot = path.join(root, '.next', 'server', 'vendor');
const destModules = path.join(destRoot, 'node_modules');
const destFonts = path.join(destRoot, 'fonts');
const searchRoots = [root, path.join(root, 'server')];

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

if (!existsSync(path.join(root, '.next', 'server'))) {
  throw new Error('stage-pdfkit: run next build first');
}

const seen = new Map();
collect('pdfkit', searchRoots, seen);

rmSync(destRoot, { recursive: true, force: true });
mkdirSync(destModules, { recursive: true });

for (const [name, src] of seen) {
  const dest = path.join(destModules, ...name.split('/'));
  mkdirSync(path.dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true, dereference: true });
}

const fontSrc = path.join(root, 'server', 'assets', 'fonts');
if (!existsSync(fontSrc)) {
  throw new Error('stage-pdfkit: Arabic fonts missing under server/assets/fonts');
}
mkdirSync(destFonts, { recursive: true });
cpSync(fontSrc, destFonts, { recursive: true, dereference: true });

const stagedPdf = path.join(destModules, 'pdfkit', 'js', 'pdfkit.node.mjs');
const stagedFont = path.join(destFonts, 'Cairo-Regular.ttf');
if (!existsSync(stagedPdf) || !existsSync(stagedFont)) {
  throw new Error('stage-pdfkit: failed to copy pdfkit or Cairo');
}

console.log(`stage-pdfkit: copied ${seen.size} packages to ${path.relative(root, destRoot)}`);
