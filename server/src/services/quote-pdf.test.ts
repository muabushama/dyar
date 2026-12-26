import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import { FONT_BOLD, FONT_REG, shapeArabic, writePdfFixture } from './quote-pdf.ts';

function pdfHas(buffer: Buffer, needle: string): boolean {
  return buffer.includes(Buffer.from(needle, 'utf8')) || buffer.toString('latin1').includes(needle);
}

async function renderFixture(): Promise<Buffer> {
  assert.equal(existsSync(FONT_REG), true);
  assert.equal(existsSync(FONT_BOLD), true);
  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.registerFont('Naskh', FONT_REG);
  doc.registerFont('NaskhBold', FONT_BOLD);
  doc.font('NaskhBold').fontSize(16);
  const title = shapeArabic('عرض سعر QT-2026-043 — DYAR');
  doc.text(title, { align: 'right' });
  doc.font('Naskh').fontSize(10);
  doc.text(shapeArabic('العميل: أحمد Ali — ضريبة 14% — مبلغ 12500.50 ج.م'), { align: 'right' });
  let y = 120;
  for (let i = 1; i <= 48; i += 1) {
    if (y > 740) {
      doc.addPage();
      y = 48;
    }
    doc.font('Naskh').fontSize(8).text(shapeArabic(`بند تشطيب ${i} / item ${i} — 12.5 م²`), 48, y, {
      width: 500,
      align: 'right',
    });
    y += 16;
  }
  doc.end();
  return done;
}

const mixed = 'سعر 12,500.50 EGP للبند Kitchen';
const shaped = shapeArabic(`عرض سعر ${mixed}`);
assert.notEqual(shaped, `عرض سعر ${mixed}`);
assert.match(shaped, /12,500\.50/);
assert.match(shaped, /EGP/);
assert.match(shaped, /Kitchen/);
assert.doesNotMatch(shaped, /05\.005,21/);
assert.doesNotMatch(shapeArabic('المبلغ 12500.50 ج.م'), /05\.00521/);

const buffer = await renderFixture();
assert.ok(buffer.subarray(0, 5).toString() === '%PDF-');
assert.ok(pdfHas(buffer, '/Type /Page'));
const pages = buffer.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || [];
assert.ok(pages.length >= 2, `expected multi-page table, found ${pages.length}`);
const file = await writePdfFixture(buffer, 'quote-arabic-multipage.pdf');
assert.equal(existsSync(file), true);
console.log(`quote-pdf tests passed ${file}`);
