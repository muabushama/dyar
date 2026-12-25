import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import arabicReshaper from 'arabic-reshaper';
import bidiJs from 'bidi-js';
import type { Bidi } from 'bidi-js';

const bidiFactory = (typeof bidiJs === 'function' ? bidiJs : (bidiJs as { default: () => Bidi }).default) as () => Bidi;

async function loadPdfKit(): Promise<typeof import('pdfkit')> {
  const cwd = process.cwd();
  const nested = `${cwd}/server/node_modules/pdfkit/js/pdfkit.node.mjs`;
  const root = `${cwd}/node_modules/pdfkit/js/pdfkit.node.mjs`;
  const file = existsSync(nested) ? nested : root;
  const mod = (await import(/* webpackIgnore: true */ pathToFileURL(file).href)) as { default: typeof import('pdfkit') };
  return mod.default;
}
import type { AuthUser } from '../auth/types.js';
import { quotesFinancialFlags } from '../auth/quotes-access.js';
import { forbidden } from '../errors.js';
import { moneyFromInput, moneyMul } from '../money.js';
import { getQuotation } from './quotes.js';

function resolveFontFile(name: string): string {
  const relatives = [`server/assets/fonts/${name}`, `assets/fonts/${name}`];
  return relatives.find((file) => existsSync(file)) || relatives[0];
}
const FONT_REG = resolveFontFile('NotoNaskhArabic-Regular.ttf');
const FONT_BOLD = resolveFontFile('NotoNaskhArabic-Bold.ttf');
const FONT_DIR = 'server/assets/fonts';

const bidi = bidiFactory();

export function shapeArabic(text: string): string {
  const raw = String(text ?? '');
  const reshaper = arabicReshaper as { convertArabic?: (s: string) => string };
  const reshaped = reshaper.convertArabic ? reshaper.convertArabic(raw) : raw;
  const levels = bidi.getEmbeddingLevels(reshaped, 'rtl');
  return bidi.getReorderedString(reshaped, levels);
}

function companyField(envName: string): string {
  return (process.env[envName] || '').trim();
}

export async function renderQuotationPdf(id: string, user: AuthUser): Promise<{ buffer: Buffer; filename: string }> {
  const flags = quotesFinancialFlags(user);
  if (!flags.selling) throw forbidden('Forbidden');
  const quote = (await getQuotation(id, user)) as Record<string, unknown> & { lines?: Array<Record<string, string>> };
  const legalAr = companyField('DYAR_COMPANY_LEGAL_NAME_AR');
  const legalEn = companyField('DYAR_COMPANY_LEGAL_NAME_EN');
  const taxId = companyField('DYAR_COMPANY_TAX_ID');
  const address = companyField('DYAR_COMPANY_ADDRESS');

  const PDFDocument = await loadPdfKit();
  const doc = new PDFDocument({ size: 'A4', margin: 48, lang: 'ar', tagged: true });
  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c as Buffer));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  let bodyFont = 'Helvetica';
  let headingFont = 'Helvetica-Bold';
  try {
    if (existsSync(FONT_REG) && existsSync(FONT_BOLD)) {
      doc.registerFont('Naskh', FONT_REG);
      doc.registerFont('NaskhBold', FONT_BOLD);
      doc.font('Naskh');
      bodyFont = 'Naskh';
      headingFont = 'NaskhBold';
    } else {
      doc.font('Helvetica');
    }
  } catch {
    bodyFont = 'Helvetica';
    headingFont = 'Helvetica-Bold';
    doc.font('Helvetica');
  }

  const pageWidth = doc.page.width - 96;
  const rtlText = (text: string, x: number, y: number, options: { width?: number; align?: 'right' | 'left' | 'center'; font?: string; size?: number } = {}) => {
    const requested = options.font || bodyFont;
    const mapped = requested === 'NaskhBold' ? headingFont : requested === 'Naskh' ? bodyFont : requested;
    try {
      doc.font(mapped);
    } catch {
      doc.font(bodyFont);
    }
    if (options.size) doc.fontSize(options.size);
    const payload = mapped.startsWith('Naskh') ? shapeArabic(text) : text;
    try {
      doc.text(payload, x, y, { width: options.width ?? pageWidth, align: options.align || 'right', features: mapped.startsWith('Naskh') ? ['rtla'] : undefined });
    } catch {
      doc.text(payload, x, y, { width: options.width ?? pageWidth, align: options.align || 'right' });
    }
  };

  rtlText(legalAr || legalEn || 'DYAR', 48, 48, { font: 'NaskhBold', size: 16, align: 'right' });
  if (legalEn) doc.fontSize(10).text(legalEn, 48, 70, { align: 'left', width: pageWidth });
  if (address) rtlText(address, 48, 86, { size: 9 });
  if (taxId) doc.fontSize(9).text(`Tax ID: ${taxId}`, 48, 102, { align: 'left' });

  rtlText('عرض سعر', 48, 128, { font: 'NaskhBold', size: 18 });
  doc.fontSize(11).text(String(quote.quote_code || ''), 48, 150, { align: 'left' });
  rtlText(`العميل: ${quote.customer_name || ''}`, 48, 170, { size: 11 });
  rtlText(`المشروع: ${quote.project_code || ''}`, 48, 188, { size: 11 });
  if (quote.valid_until) doc.fontSize(10).text(`Valid until ${quote.valid_until}`, 48, 206, { align: 'left' });

  const headers = ['الإجمالي', 'سعر الوحدة', 'الكمية', 'البند', 'م'];
  let y = 240;
  const drawHeader = () => {
    doc.save();
    doc.rect(48, y, pageWidth, 22).fill('#C8102E');
    doc.fillColor('#FFFFFF').fontSize(9);
    const cols = [90, 90, 70, pageWidth - 290, 40];
    let x = 48;
    headers.forEach((h, i) => {
      rtlText(h, x, y + 6, { width: cols[i] - 4, size: 9, font: 'NaskhBold' });
      x += cols[i];
    });
    doc.restore();
    doc.fillColor('#000000');
    y += 22;
  };
  drawHeader();

  const lines = (quote.lines || []) as Array<{ description: string; quantity: string; unit_price: string; line_sell?: string; material_cost?: string }>;
  let i = 1;
  for (const line of lines) {
    let lineTotal = String(line.line_sell || '');
    try {
      lineTotal = moneyMul(moneyFromInput(line.quantity || '0'), moneyFromInput(line.unit_price || '0'));
    } catch {
      lineTotal = String(line.unit_price || '');
    }
    const description = String(line.description || '');
    const descHeight = Math.max(20, Math.ceil(description.length / 42) * 12);
    if (y + descHeight > doc.page.height - 80) {
      doc.addPage();
      y = 48;
      drawHeader();
    }
    const cols = [90, 90, 70, pageWidth - 290, 40];
    const values = [lineTotal, String(line.unit_price || ''), String(line.quantity || ''), description, String(i)];
    let x = 48;
    values.forEach((v, idx) => {
      rtlText(v, x, y + 4, { width: cols[idx] - 4, size: 8, align: idx === 3 ? 'right' : 'center' });
      x += cols[idx];
    });
    y += descHeight;
    i += 1;
  }

  y += 16;
  if (flags.selling && quote.selling_total) {
    rtlText(`الإجمالي: ${quote.selling_total} ج.م`, 48, y, { font: 'NaskhBold', size: 12 });
  }
  y += 28;
  if (quote.scope_text) rtlText(`النطاق: ${quote.scope_text}`, 48, y, { size: 10 });
  y += 36;
  if (quote.exclusions_text) rtlText(`الاستثناءات: ${quote.exclusions_text}`, 48, y, { size: 10 });
  y += 36;
  if (quote.terms_text) rtlText(`الشروط: ${quote.terms_text}`, 48, y, { size: 10 });

  doc.end();
  const buffer = await done;
  return { buffer, filename: `${quote.quote_code || 'quotation'}.pdf` };
}

export async function writePdfFixture(buffer: Buffer, name: string): Promise<string> {
  const dir = existsSync('server/tmp') || existsSync('server/src') ? 'server/tmp' : 'tmp';
  await mkdir(dir, { recursive: true });
  const file = `${dir}/${name}`;
  await writeFile(file, buffer);
  return file;
}

export { FONT_REG, FONT_BOLD, FONT_DIR, shapeArabic as shape };
void createWriteStream;
void readFile;
