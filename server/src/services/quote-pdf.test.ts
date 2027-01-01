import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { FONT_BOLD, FONT_REG, resolvePdfKitPath, shapeArabic, writePdfFixture, writeShapedText } from './quote-pdf.ts';

function pdfHas(buffer: Buffer, needle: string): boolean {
  return buffer.includes(Buffer.from(needle, 'utf8')) || buffer.toString('latin1').includes(needle);
}

async function renderFixture(): Promise<Buffer> {
  const fontReg = FONT_REG();
  const fontBold = FONT_BOLD();
  assert.equal(existsSync(fontReg), true);
  assert.equal(existsSync(fontBold), true);
  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.registerFont('Cairo', fontReg);
  doc.registerFont('CairoBold', fontBold);
  writeShapedText(doc, 'عرض سعر QT-2026-043 — DYAR', 48, 48, {
    width: 500,
    font: 'CairoBold',
    size: 18,
  });
  writeShapedText(doc, 'العميل: أحمد Ali — ضريبة 14% — مبلغ 12500.50 ج.م', 48, 80, {
    width: 500,
    font: 'Cairo',
    size: 10,
  });
  let y = 120;
  for (let i = 1; i <= 48; i += 1) {
    if (y > 740) {
      doc.addPage();
      y = 48;
    }
    writeShapedText(doc, `بند تشطيب ${i} / item ${i} — 12.5 م²`, 48, y, {
      width: 500,
      font: 'Cairo',
      size: 9,
    });
    y += 16;
  }
  doc.end();
  return done;
}

assert.match(shapeArabic('شركة ديار'), /شركة/);
assert.match(shapeArabic('شركة ديار'), /ديار/);
assert.match(shapeArabic('شركة ديار'), / /);
assert.doesNotMatch(shapeArabic('شركة ديار'), /شركةديار/);
assert.doesNotMatch(shapeArabic('عرض سعر'), /عرضسعر/);
assert.doesNotMatch(shapeArabic('سعر الوحدة'), /سعرالوحدة/);
assert.doesNotMatch(shapeArabic('إجمالي البنود'), /إجماليالبنود/);
assert.doesNotMatch(shapeArabic('الشروط والاستثناءات'), /الشروطوالاستثناءات/);
assert.doesNotMatch(shapeArabic('موافقة وتوقيع العميل'), /موافقةوتوقيع/);

const mixed = 'سعر 12,500.50 EGP للبند Kitchen';
const shaped = shapeArabic(`عرض سعر ${mixed}`);
assert.match(shaped, /12,500\.50/);
assert.match(shaped, /EGP/);
assert.match(shaped, /Kitchen/);
assert.doesNotMatch(shaped, /05\.005,21/);
assert.doesNotMatch(shapeArabic('المبلغ 12500.50 ج.م'), /05\.00521/);

const pdfkitPath = resolvePdfKitPath();
assert.ok(pdfkitPath, 'pdfkit module missing next to the API or repository root');
assert.equal(existsSync(pdfkitPath), true);
const fromNextChunk = path.resolve(
  process.cwd(),
  '.next/server/chunks',
  '../../../node_modules/pdfkit/js/pdfkit.node.mjs'
);
assert.equal(
  existsSync(fromNextChunk),
  true,
  'pdfkit must be installed at the app root so Hostinger Next chunks can load it'
);
const fromNextVendor = path.resolve(
  process.cwd(),
  '.next/server/chunks',
  '../vendor/node_modules/pdfkit/js/pdfkit.node.mjs'
);
if (existsSync(path.join(process.cwd(), '.next/server/vendor'))) {
  assert.equal(
    existsSync(fromNextVendor),
    true,
    'pdfkit must be staged under .next/server/vendor for Hostinger'
  );
  assert.equal(
    existsSync(path.join(process.cwd(), '.next/server/vendor/branding/dyar-logo.png')),
    true,
    'DYAR logo must be staged under .next/server/vendor for Hostinger'
  );
}
const standaloneRoot = path.join(process.cwd(), '.next/standalone');
if (existsSync(standaloneRoot)) {
  assert.equal(
    existsSync(path.join(standaloneRoot, 'node_modules/pdfkit/js/pdfkit.node.mjs')),
    true,
    'pdfkit must ship inside Hostinger standalone node_modules'
  );
  assert.equal(
    existsSync(path.join(standaloneRoot, '.next/server/vendor/fonts/Cairo-Regular.ttf')),
    true,
    'Cairo must ship inside Hostinger standalone vendor'
  );
  assert.equal(
    existsSync(path.join(standaloneRoot, 'server/assets/branding/dyar-logo.png')),
    true,
    'DYAR logo must ship inside Hostinger standalone assets'
  );
}

const buffer = await renderFixture();
assert.ok(buffer.subarray(0, 5).toString() === '%PDF-');
assert.ok(pdfHas(buffer, '/Type /Page'));
const pages = buffer.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || [];
assert.ok(pages.length >= 2, `expected multi-page table, found ${pages.length}`);
const file = await writePdfFixture(buffer, 'quote-arabic-multipage.pdf');
assert.equal(existsSync(file), true);
console.log(`quote-pdf tests passed ${file}`);
