import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import arabicReshaper from 'arabic-reshaper';
import type { AuthUser } from '../auth/types.js';
import { quotesFinancialFlags } from '../auth/quotes-access.js';
import { query } from '../db.js';
import { forbidden } from '../errors.js';
import { moneyAdd, moneyFromInput, moneyMul } from '../money.js';
import { getQuotation } from './quotes.js';

const ARABIC_RE = /[\u0600-\u06FF]/;
const PRIMARY = '#C8102E';
const TEXT = '#182230';
const MUTED = '#667085';
const BORDER = '#E4E7EC';
const SUBTLE = '#F9FAFB';
const SUCCESS = '#067647';

async function loadPdfKit(): Promise<typeof import('pdfkit')> {
  const cwd = process.cwd();
  const nested = `${cwd}/server/node_modules/pdfkit/js/pdfkit.node.mjs`;
  const root = `${cwd}/node_modules/pdfkit/js/pdfkit.node.mjs`;
  const file = existsSync(nested) ? nested : root;
  if (!existsSync(file)) throw new Error(`pdfkit module missing at ${file}`);
  const mod = (await import(/* webpackIgnore: true */ pathToFileURL(file).href)) as { default: typeof import('pdfkit') };
  return mod.default;
}

function resolveFontFile(name: string): string {
  const cwd = process.cwd();
  const candidates = [
    `${cwd}/server/assets/fonts/${name}`,
    `${cwd}/assets/fonts/${name}`,
    `server/assets/fonts/${name}`,
    `assets/fonts/${name}`,
  ];
  const found = candidates.find((file) => existsSync(file));
  if (!found) {
    throw new Error(`Arabic font missing: ${name}. Noto Naskh Arabic is required.`);
  }
  return found;
}

const FONT_REG = resolveFontFile('NotoNaskhArabic-Regular.ttf');
const FONT_BOLD = resolveFontFile('NotoNaskhArabic-Bold.ttf');
const FONT_DIR = 'server/assets/fonts';

export function shapeArabic(text: string): string {
  const raw = String(text ?? '');
  if (!raw) return '';
  if (!ARABIC_RE.test(raw)) return raw;
  const reshaper = arabicReshaper as { convertArabic?: (s: string) => string };
  return reshaper.convertArabic ? reshaper.convertArabic(raw) : raw;
}

function companyField(envName: string): string {
  return (process.env[envName] || '').trim();
}

function formatEgp(value: unknown): string {
  try {
    const money = moneyFromInput(String(value ?? '0'));
    const sign = money.startsWith('-') ? '-' : '';
    const [whole, frac = ''] = money.replace(/^-/, '').split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${sign}${grouped}.${(frac + '00').slice(0, 2)}`;
  } catch {
    return String(value ?? '');
  }
}

function formatQty(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '—';
  return text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

function formatDate(value: unknown): string {
  const raw = String(value ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
  const [y, m, d] = raw.split('-');
  return `${d}/${m}/${y}`;
}

type PdfDoc = InstanceType<typeof import('pdfkit')>;

function registerArabicFonts(doc: PdfDoc): void {
  if (!existsSync(FONT_REG) || !existsSync(FONT_BOLD)) {
    throw new Error('Arabic fonts are required and must not fall back to Helvetica.');
  }
  doc.registerFont('Naskh', FONT_REG);
  doc.registerFont('NaskhBold', FONT_BOLD);
  doc.font('Naskh');
}

function drawHouseMark(doc: PdfDoc, x: number, y: number, size: number): void {
  doc.save();
  doc.rect(x, y, size, size).fill(PRIMARY);
  const s = size;
  doc
    .moveTo(x + s * 0.18, y + s * 0.55)
    .lineTo(x + s * 0.5, y + s * 0.18)
    .lineTo(x + s * 0.82, y + s * 0.55)
    .lineTo(x + s * 0.82, y + s * 0.82)
    .lineTo(x + s * 0.58, y + s * 0.82)
    .lineTo(x + s * 0.58, y + s * 0.58)
    .lineTo(x + s * 0.42, y + s * 0.58)
    .lineTo(x + s * 0.42, y + s * 0.82)
    .lineTo(x + s * 0.18, y + s * 0.82)
    .closePath()
    .fill('#FFFFFF');
  doc.restore();
}

function wrapLogical(doc: PdfDoc, logical: string, width: number, font: string, size: number): string[] {
  doc.font(font).fontSize(size);
  const maxChars = Math.max(18, Math.floor(width / 7));
  const words = String(logical || '').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const trial = current ? `${current} ${word}` : word;
    if (trial.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = trial;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

export async function renderQuotationPdf(id: string, user: AuthUser): Promise<{ buffer: Buffer; filename: string }> {
  const flags = quotesFinancialFlags(user);
  if (!flags.selling) throw forbidden('Forbidden');
  const quote = (await getQuotation(id, user)) as Record<string, unknown> & {
    lines?: Array<Record<string, unknown>>;
  };
  if (quote.material_cost != null || quote.estimated_profit != null) {
    throw forbidden('Forbidden');
  }

  const stages = await query<{ name: string; amount: string | null; percent: string | null }>(
    `select s.name, s.amount::text, s.percent::text
       from public.contract_payment_stages s
       join public.contracts c on c.id = s.contract_id
      where c.accepted_quote_id::text = $1
      order by s.sequence_no`,
    [String(quote.id)]
  ).catch(() => ({ rows: [] as Array<{ name: string; amount: string | null; percent: string | null }> }));

  const legalAr = companyField('DYAR_COMPANY_LEGAL_NAME_AR') || 'شركة ديار للتشطيبات والمقاولات المتكاملة';
  const legalEn = companyField('DYAR_COMPANY_LEGAL_NAME_EN') || 'DYAR';
  const taxId = companyField('DYAR_COMPANY_TAX_ID');
  const address = companyField('DYAR_COMPANY_ADDRESS');

  const PDFDocument = await loadPdfKit();
  const doc = new PDFDocument({ size: 'A4', margin: 42 });
  registerArabicFonts(doc);
  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c as Buffer));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageLeft = 42;
  const pageRight = doc.page.width - 42;
  const contentWidth = pageRight - pageLeft;
  const pageBottom = () => doc.page.height - 52;

  const fillRtl = (
    logical: string,
    x: number,
    y: number,
    opts: { width: number; font?: 'Naskh' | 'NaskhBold'; size?: number; color?: string; align?: 'right' | 'left' | 'center' }
  ) => {
    const font = opts.font || 'Naskh';
    const size = opts.size || 10;
    const savedY = doc.y;
    const savedX = doc.x;
    doc.font(font).fontSize(size).fillColor(opts.color || TEXT);
    const align = opts.align || 'right';
    const payload = ARABIC_RE.test(logical) ? shapeArabic(logical) : logical;
    doc.text(payload, x, y, { width: opts.width, align, lineBreak: false });
    doc.x = savedX;
    doc.y = savedY;
  };

  const ltr = (value: string, x: number, y: number, opts: { width: number; font?: 'Naskh' | 'NaskhBold'; size?: number; color?: string; align?: 'left' | 'center' | 'right' }) => {
    const savedY = doc.y;
    const savedX = doc.x;
    doc.font(opts.font || 'Naskh').fontSize(opts.size || 9).fillColor(opts.color || TEXT);
    doc.text(value, x, y, { width: opts.width, align: opts.align || 'left', lineBreak: false });
    doc.x = savedX;
    doc.y = savedY;
  };

  const quoteCode = String(quote.quote_code || 'quotation');
  const revision = String(quote.revision_no || '1').padStart(2, '0');
  const issued = formatDate(quote.updated_at || quote.created_at) || formatDate(new Date().toISOString());

  const cols = [
    { key: 'seq', w: 28 },
    { key: 'desc', w: contentWidth - 88 - 78 - 54 - 42 - 28 },
    { key: 'uom', w: 42 },
    { key: 'qty', w: 54 },
    { key: 'unit', w: 78 },
    { key: 'total', w: 88 },
  ];

  const colBox = (index: number) => {
    let right = pageRight;
    for (let i = 0; i < index; i += 1) right -= cols[i].w;
    return { x: right - cols[index].w, w: cols[index].w };
  };

  const drawLetterhead = (y: number, compact: boolean) => {
    drawHouseMark(doc, pageRight - 36, y, compact ? 28 : 36);
    fillRtl(legalAr, pageLeft, y + 2, { width: contentWidth - 48, font: 'NaskhBold', size: compact ? 11 : 13 });
    if (!compact && legalEn) ltr(legalEn, pageLeft, y + 20, { width: 220, size: 8, color: MUTED });
    if (address) fillRtl(address, pageLeft, y + (compact ? 18 : 34), { width: contentWidth - 220, size: 8, color: MUTED });
    if (taxId) ltr(taxId, pageLeft, y + (compact ? 18 : 34), { width: 160, size: 8, color: MUTED });
    doc.save();
    doc.moveTo(pageLeft, y + (compact ? 36 : 54)).lineTo(pageRight, y + (compact ? 36 : 54)).lineWidth(2).stroke(PRIMARY);
    doc.restore();
    return y + (compact ? 44 : 62);
  };

  const drawDocTitle = (y: number) => {
    fillRtl('عرض سعر فني ومالي', pageLeft, y, { width: contentWidth, font: 'NaskhBold', size: 14, color: PRIMARY });
    ltr(`${quoteCode} (V${revision})`, pageLeft, y + 18, { width: contentWidth, size: 10 });
    fillRtl('التاريخ', pageLeft + 90, y + 34, { width: contentWidth - 90, size: 9, color: MUTED });
    if (issued) ltr(issued, pageLeft, y + 34, { width: 80, size: 9, color: MUTED });
    return y + 52;
  };

  const drawMeta = (y: number) => {
    doc.save();
    doc.roundedRect(pageLeft, y, contentWidth, 72, 4).fillAndStroke(SUBTLE, BORDER);
    doc.restore();
    const half = contentWidth / 2 - 12;
    const rightX = pageLeft + half + 20;
    fillRtl('بيانات العميل', rightX, y + 8, { width: half, size: 8, color: MUTED });
    fillRtl(String(quote.customer_name || '—'), rightX, y + 22, { width: half, font: 'NaskhBold', size: 11 });
    fillRtl('المشروع', rightX, y + 40, { width: half, size: 8, color: MUTED });
    ltr(String(quote.project_code || '—'), rightX, y + 54, { width: half, size: 8, color: MUTED });
    const unit = String(quote.unit_name || '').trim();
    fillRtl('بيانات الوحدة والنطاق', pageLeft + 12, y + 8, { width: half, size: 8, color: MUTED });
    fillRtl(unit || String(quote.project_name || '—'), pageLeft + 12, y + 22, { width: half, font: 'NaskhBold', size: 11 });
    fillRtl('المقايسة', pageLeft + 12, y + 40, { width: half, size: 8, color: MUTED });
    ltr(`${quote.boq_code || '—'}  v${quote.pricing_version_no || '—'}`, pageLeft + 12, y + 54, { width: half, size: 8, color: MUTED });
    return y + 84;
  };

  const drawTableHeader = (y: number) => {
    doc.save();
    doc.rect(pageLeft, y, contentWidth, 22).fill(PRIMARY);
    doc.restore();
    const labels = ['م', 'البند / التخصص', 'الوحدة', 'الكمية', 'سعر الوحدة', 'الإجمالي'];
    labels.forEach((label, i) => {
      const box = colBox(i);
      fillRtl(label, box.x + 3, y + 6, { width: box.w - 6, font: 'NaskhBold', size: 8, color: '#FFFFFF', align: i === 0 ? 'center' : 'right' });
    });
    return y + 22;
  };

  let y = 42;
  y = drawLetterhead(y, false);
  y = drawDocTitle(y);
  y = drawMeta(y);
  fillRtl('ملخص بنود الأعمال المشمولة', pageLeft, y, { width: contentWidth, font: 'NaskhBold', size: 11 });
  y += 18;
  y = drawTableHeader(y);

  const lines = (quote.lines || []) as Array<Record<string, unknown>>;
  let seq = 1;
  const ensureSpace = (need: number, forTable: boolean) => {
    if (y + need <= pageBottom()) return;
    doc.addPage();
    y = 42;
    y = drawLetterhead(y, true);
    if (forTable) y = drawTableHeader(y);
  };

  for (const line of lines) {
    const description = String(line.description || '—');
    const uom = String(line.uom || '—');
    const qty = formatQty(line.quantity);
    const unitPrice = formatEgp(line.unit_price);
    let lineTotal = String(line.line_sell || '');
    try {
      lineTotal = moneyMul(moneyFromInput(String(line.quantity || '0')), moneyFromInput(String(line.unit_price || '0')));
    } catch {
      lineTotal = String(line.unit_price || '0');
    }
    const descBox = colBox(1);
    const descLines = wrapLogical(doc, description, descBox.w - 8, 'Naskh', 8).slice(0, 4);
    const rowH = Math.max(22, descLines.length * 13 + 8);
    ensureSpace(rowH, true);
    if (seq % 2 === 0) {
      doc.save();
      doc.rect(pageLeft, y, contentWidth, rowH).fill(SUBTLE);
      doc.restore();
    }
    doc.save();
    doc.rect(pageLeft, y, contentWidth, rowH).stroke(BORDER);
    doc.restore();
    ltr(String(seq), colBox(0).x, y + 5, { width: colBox(0).w, size: 8, align: 'center' });
    doc.save();
    doc.rect(descBox.x, y, descBox.w, rowH).clip();
    descLines.forEach((part, idx) => {
      fillRtl(part, descBox.x + 4, y + 5 + idx * 13, { width: descBox.w - 8, size: 8 });
    });
    doc.restore();
    fillRtl(uom, colBox(2).x + 2, y + 5, { width: colBox(2).w - 4, size: 8, align: 'center' });
    ltr(qty, colBox(3).x + 2, y + 5, { width: colBox(3).w - 4, size: 8, align: 'center' });
    ltr(unitPrice, colBox(4).x + 4, y + 5, { width: colBox(4).w - 8, size: 8, align: 'left' });
    ltr(formatEgp(lineTotal), colBox(5).x + 4, y + 5, { width: colBox(5).w - 8, size: 8, align: 'left' });
    y += rowH;
    seq += 1;
  }

  const selling = moneyFromInput(String(quote.selling_total || '0'));
  const discount = moneyFromInput(String(quote.discount_total || '0'));
  const tax = moneyFromInput(String(quote.tax_total || '0'));
  const gross = moneyAdd(selling, discount);
  const payable = moneyAdd(selling, tax);

  const summaryRows: Array<{ label: string; value: string; strong?: boolean; color?: string }> = [
    { label: 'إجمالي البنود', value: formatEgp(gross) },
    { label: 'الخصم التجاري الممنوح', value: `- ${formatEgp(discount)}`, color: SUCCESS },
    { label: 'الضريبة', value: formatEgp(tax) },
    { label: 'إجمالي قيمة العرض المعتمدة', value: formatEgp(payable), strong: true },
  ];
  ensureSpace(summaryRows.length * 22 + 12, false);
  for (const row of summaryRows) {
    doc.save();
    doc.rect(pageLeft, y, contentWidth, 22).fill(row.strong ? SUBTLE : '#FFFFFF').stroke(BORDER);
    doc.restore();
    ltr(row.value, pageLeft + 10, y + 6, {
      width: 120,
      font: row.strong ? 'NaskhBold' : 'Naskh',
      size: row.strong ? 11 : 9,
      color: row.strong ? PRIMARY : row.color || TEXT,
      align: 'left',
    });
    fillRtl(row.label, pageLeft + 140, y + 6, {
      width: contentWidth - 150,
      font: row.strong ? 'NaskhBold' : 'Naskh',
      size: row.strong ? 11 : 9,
      color: row.strong ? TEXT : MUTED,
    });
    y += 22;
  }

  y += 16;
  ensureSpace(90, false);
  const colW = (contentWidth - 16) / 2;
  const payX = pageLeft + colW + 16;
  fillRtl('جدول الدفعات', payX, y, { width: colW, font: 'NaskhBold', size: 11 });
  fillRtl('الشروط والاستثناءات', pageLeft, y, { width: colW, font: 'NaskhBold', size: 11 });
  y += 18;
  const payRows =
    stages.rows.length > 0
      ? stages.rows.map((stage) => ({
          name: `• ${stage.name}`,
          amount: [stage.percent ? `${formatQty(stage.percent)}%` : '', stage.amount ? formatEgp(stage.amount) : ''].filter(Boolean).join('  '),
        }))
      : String(quote.terms_text || '')
          .split(/\n+/)
          .filter(Boolean)
          .map((line) => ({ name: `• ${line}`, amount: '' }));
  if (!payRows.length) payRows.push({ name: '• يُحدد جدول الدفعات عند التعاقد.', amount: '' });
  const termsBits = [
    quote.valid_until ? `يسري هذا العرض حتى ${formatDate(quote.valid_until)}.` : '',
    String(quote.scope_text || '').trim(),
    String(quote.exclusions_text || '').trim(),
    stages.rows.length ? String(quote.terms_text || '').trim() : '',
  ].filter(Boolean);
  const termsLines = wrapLogical(doc, termsBits.join(' ') || '—', colW, 'Naskh', 8);
  const payHeight = Math.max(payRows.length * 16, termsLines.length * 12);
  ensureSpace(payHeight + 8, false);
  payRows.forEach((row, idx) => {
    fillRtl(row.name, payX + 72, y + idx * 16, { width: colW - 72, size: 8, color: MUTED });
    if (row.amount) ltr(row.amount, payX, y + idx * 16, { width: 70, size: 8, color: TEXT });
  });
  termsLines.forEach((line, idx) => {
    fillRtl(line, pageLeft, y + idx * 12, { width: colW, size: 8, color: MUTED });
  });
  y += payHeight + 24;

  ensureSpace(70, false);
  doc.save();
  doc.moveTo(pageLeft, y).lineTo(pageRight, y).stroke(BORDER);
  doc.restore();
  y += 14;
  fillRtl('اعتماد شركة ديار', payX, y, { width: colW, font: 'NaskhBold', size: 10 });
  fillRtl('موافقة وتوقيع العميل', pageLeft, y, { width: colW, font: 'NaskhBold', size: 10 });
  y += 16;
  ltr(legalEn, payX, y, { width: colW, size: 8, color: MUTED });
  fillRtl(String(quote.customer_name || ''), pageLeft, y, { width: colW, size: 8, color: MUTED });
  y += 28;
  doc.save();
  doc.moveTo(pageLeft, y).lineTo(pageLeft + 140, y).stroke(BORDER);
  doc.moveTo(payX, y).lineTo(payX + 140, y).stroke(BORDER);
  doc.restore();

  doc.end();
  const buffer = await done;
  if (buffer.includes(Buffer.from('material_cost')) || buffer.includes(Buffer.from('estimated_profit'))) {
    throw forbidden('Forbidden');
  }
  return { buffer, filename: `${quoteCode}.pdf` };
}

export async function writePdfFixture(buffer: Buffer, name: string): Promise<string> {
  const dir = existsSync('server/tmp') || existsSync('server/src') ? 'server/tmp' : 'tmp';
  await mkdir(dir, { recursive: true });
  const file = `${dir}/${name}`;
  await writeFile(file, buffer);
  return file;
}

export { FONT_REG, FONT_BOLD, FONT_DIR, shapeArabic as shape };
