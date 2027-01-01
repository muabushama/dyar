import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import bidiFactory from 'bidi-js';
import type PDFDocument from 'pdfkit';
import type { AuthUser } from '../auth/types.js';
import { quotesFinancialFlags } from '../auth/quotes-access.js';
import { query } from '../db.js';
import { forbidden } from '../errors.js';
import { moneyAdd, moneyFromInput, moneyMul, moneySub } from '../money.js';
import { getQuotation } from './quotes.js';

const ARABIC_RE = /[\u0600-\u06FF]/;
const bidi = (
  bidiFactory as unknown as () => { getEmbeddingLevels: (text: string, dir?: string) => { levels: number[] } }
)();
const ARABIC_OT = ['rlig', 'liga', 'calt', 'ccmp'] as PDFKit.Mixins.OpenTypeFeatures[];
const TOKEN_RE = /\s+|[0-9A-Za-z][0-9A-Za-z.,+\-/%:_]*|[^\s0-9A-Za-z]+/g;
const PRIMARY = '#C8102E';
const TEXT = '#182230';
const MUTED = '#667085';
const BORDER = '#E4E7EC';
const SUBTLE = '#F9FAFB';
const SUCCESS = '#067647';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PDFKIT_ENTRIES = ['pdfkit/js/pdfkit.node.mjs', 'pdfkit/js/pdfkit.js'] as const;

function walkParents(start: string, depth = 8): string[] {
  const dirs: string[] = [];
  let dir = path.resolve(start);
  for (let i = 0; i < depth; i += 1) {
    dirs.push(dir);
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return dirs;
}

function appRoots(): string[] {
  const cwd = process.cwd();
  return [
    ...walkParents(HERE),
    ...walkParents(cwd),
    path.join(cwd, 'server'),
    path.join(cwd, '.next', 'server'),
    path.join(cwd, '.next', 'server', 'vendor'),
    path.resolve(HERE, '..'),
    path.resolve(HERE, '../vendor'),
  ];
}

function firstExisting(candidates: string[]): string | undefined {
  const seen = new Set<string>();
  for (const file of candidates) {
    const resolved = path.resolve(file);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    if (existsSync(resolved)) return resolved;
  }
  return undefined;
}

function resolveInNodeModules(rel: string): string | undefined {
  return firstExisting(
    appRoots().flatMap((root) => [
      path.join(root, 'vendor', 'node_modules', rel),
      path.join(root, 'node_modules', rel),
      path.join(root, 'server', 'node_modules', rel),
    ])
  );
}

export function resolvePdfKitPath(): string | undefined {
  for (const rel of PDFKIT_ENTRIES) {
    const file = resolveInNodeModules(rel);
    if (file) return file;
  }
  return undefined;
}

type PdfKitCtor = typeof PDFDocument;

async function importPdfKit(specifier: string): Promise<PdfKitCtor> {
  const mod = (await import(/* webpackIgnore: true */ specifier)) as {
    default?: PdfKitCtor;
  } & Partial<PdfKitCtor>;
  const loaded = (mod.default ?? mod) as PdfKitCtor;
  if (typeof loaded !== 'function') {
    throw new Error('pdfkit module missing next to the API or repository root');
  }
  return loaded;
}

async function loadPdfKit(): Promise<PdfKitCtor> {
  const file = resolvePdfKitPath();
  if (file) return importPdfKit(pathToFileURL(file).href);
  try {
    const mod = (await import(/* webpackIgnore: true */ 'pdfkit')) as {
      default?: PdfKitCtor;
    } & Partial<PdfKitCtor>;
    const loaded = (mod.default ?? mod) as PdfKitCtor;
    if (typeof loaded === 'function') return loaded;
  } catch {
    /* Hostinger ships .next without the app-root node_modules copy of pdfkit. */
  }
  throw new Error('pdfkit module missing next to the API or repository root');
}

function resolveFontFile(name: string): string {
  const found = firstExisting(
    appRoots().flatMap((root) => [
      path.join(root, 'vendor', 'fonts', name),
      path.join(root, 'server', 'assets', 'fonts', name),
      path.join(root, 'assets', 'fonts', name),
    ])
  );
  if (!found) {
    throw new Error(`Arabic font missing: ${name}. Cairo (or Tajawal) is required.`);
  }
  return found;
}

function pickFonts(): { regular: string; bold: string } {
  const cairo = ['Cairo-Regular.ttf', 'Cairo-Bold.ttf'] as const;
  const tajawal = ['Tajawal-Regular.ttf', 'Tajawal-Bold.ttf'] as const;
  try {
    return { regular: resolveFontFile(cairo[0]), bold: resolveFontFile(cairo[1]) };
  } catch {
    return { regular: resolveFontFile(tajawal[0]), bold: resolveFontFile(tajawal[1]) };
  }
}

let cachedFonts: { regular: string; bold: string } | null = null;
export function quotePdfFonts(): { regular: string; bold: string } {
  if (!cachedFonts) cachedFonts = pickFonts();
  return cachedFonts;
}

const FONT_DIR = 'server/assets/fonts';
const BODY = 'Cairo';
const HEADING = 'CairoBold';

type PdfDoc = InstanceType<PdfKitCtor>;

type TextRun = { text: string; rtl: boolean };

function layoutRuns(logical: string): TextRun[] {
  const raw = String(logical ?? '');
  if (!raw) return [];
  if (!ARABIC_RE.test(raw)) return [{ text: raw, rtl: false }];
  const tokens = raw.match(TOKEN_RE) || [raw];
  const { levels } = bidi.getEmbeddingLevels(raw, 'rtl');
  let offset = 0;
  const runs = tokens.map((text) => {
    const level = levels[offset] ?? 1;
    offset += text.length;
    return { text, level };
  });
  const maxLevel = runs.reduce((max, run) => Math.max(max, run.level), 0);
  for (let level = maxLevel; level >= 1; level -= 1) {
    let index = 0;
    while (index < runs.length) {
      if (runs[index].level < level) {
        index += 1;
        continue;
      }
      let end = index;
      while (end + 1 < runs.length && runs[end + 1].level >= level) end += 1;
      const flipped = runs.slice(index, end + 1).reverse();
      runs.splice(index, end - index + 1, ...flipped);
      index = end + 1;
    }
  }
  return runs.map((run) => ({ text: run.text, rtl: run.level % 2 === 1 }));
}

export function shapeArabic(text: string): string {
  return layoutRuns(text).map((run) => run.text).join('');
}

function runFeatures(run: TextRun): typeof ARABIC_OT | undefined {
  return run.rtl ? ARABIC_OT : undefined;
}

function measureRun(doc: PdfDoc, run: TextRun): number {
  return doc.widthOfString(run.text, run.rtl ? { features: ARABIC_OT } : undefined);
}

export function measureShapedText(doc: PdfDoc, logical: string): number {
  return layoutRuns(logical).reduce((sum, run) => sum + measureRun(doc, run), 0);
}

export function writeShapedText(
  doc: PdfDoc,
  logical: string,
  x: number,
  y: number,
  opts: {
    width: number;
    font?: string;
    size?: number;
    color?: string;
    align?: 'right' | 'left' | 'center';
  }
): void {
  const savedY = doc.y;
  const savedX = doc.x;
  const font = opts.font || BODY;
  const size = opts.size || 10;
  const align = opts.align || 'right';
  doc.font(font).fontSize(size).fillColor(opts.color || TEXT);
  const runs = layoutRuns(logical);
  const widths = runs.map((run) => measureRun(doc, run));
  const total = widths.reduce((sum, width) => sum + width, 0);
  let cursor = x;
  if (align === 'right') cursor = x + opts.width - total;
  else if (align === 'center') cursor = x + (opts.width - total) / 2;
  doc.save();
  doc.rect(x, y - 2, opts.width, size + 10).clip();
  runs.forEach((run, index) => {
    doc.font(font).fontSize(size).fillColor(opts.color || TEXT);
    doc.text(run.text, cursor, y, {
      lineBreak: false,
      features: runFeatures(run),
    });
    cursor += widths[index];
  });
  doc.restore();
  doc.x = savedX;
  doc.y = savedY;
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
    return `${sign}${grouped}.${(frac + '00').slice(0, 2)} EGP`;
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

function registerArabicFonts(doc: PdfDoc): void {
  const { regular, bold } = quotePdfFonts();
  if (!existsSync(regular) || !existsSync(bold)) {
    throw new Error('Arabic fonts are required and must not fall back to Helvetica.');
  }
  doc.registerFont(BODY, regular);
  doc.registerFont(HEADING, bold);
  doc.font(BODY);
}

function resolveLogoFile(): string {
  const found = firstExisting(
    appRoots().flatMap((root) => [
      path.join(root, 'vendor', 'branding', 'dyar-logo.png'),
      path.join(root, 'server', 'assets', 'branding', 'dyar-logo.png'),
      path.join(root, 'assets', 'branding', 'dyar-logo.png'),
      path.join(root, 'public', 'dyar-logo.png'),
    ]).concat([
      path.resolve(HERE, '../../assets/branding/dyar-logo.png'),
      path.resolve(HERE, '../../../server/assets/branding/dyar-logo.png'),
    ])
  );
  if (!found) {
    throw new Error('Official DYAR logo is required: server/assets/branding/dyar-logo.png');
  }
  return found;
}

function drawBrandLogo(doc: PdfDoc, x: number, y: number, width: number, height: number): void {
  doc.image(resolveLogoFile(), x, y, { fit: [width, height], align: 'center', valign: 'center' });
}

function wrapLogical(doc: PdfDoc, logical: string, width: number, font: string, size: number): string[] {
  doc.font(font).fontSize(size);
  const words = String(logical || '').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const trial = current ? `${current} ${word}` : word;
    if (current && measureShapedText(doc, trial) > width) {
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
  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  registerArabicFonts(doc);
  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c as Buffer));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageLeft = 48;
  const pageRight = doc.page.width - 48;
  const contentWidth = pageRight - pageLeft;
  const pageBottom = () => doc.page.height - 56;

  const fillRtl = (
    logical: string,
    x: number,
    y: number,
    opts: { width: number; font?: typeof BODY | typeof HEADING; size?: number; color?: string; align?: 'right' | 'left' | 'center' }
  ) => {
    writeShapedText(doc, logical, x, y, opts);
  };

  const ltr = (value: string, x: number, y: number, opts: { width: number; font?: typeof BODY | typeof HEADING; size?: number; color?: string; align?: 'left' | 'center' | 'right' }) => {
    const savedY = doc.y;
    const savedX = doc.x;
    doc.font(opts.font || BODY).fontSize(opts.size || 10).fillColor(opts.color || TEXT);
    doc.text(value, x, y, { width: opts.width, align: opts.align || 'left', lineBreak: false });
    doc.x = savedX;
    doc.y = savedY;
  };

  const quoteCode = String(quote.quote_code || 'quotation');
  const revision = String(quote.revision_no || '1').padStart(2, '0');
  const issued = formatDate(quote.updated_at || quote.created_at) || formatDate(new Date().toISOString());

  const pad = 6;
  const cols = [
    { key: 'seq', w: 32, align: 'center' as const },
    { key: 'desc', w: contentWidth - 32 - 52 - 52 - 88 - 96, align: 'right' as const },
    { key: 'uom', w: 52, align: 'center' as const },
    { key: 'qty', w: 52, align: 'center' as const },
    { key: 'unit', w: 88, align: 'right' as const },
    { key: 'total', w: 96, align: 'right' as const },
  ];

  const colBox = (index: number) => {
    let right = pageRight;
    for (let i = 0; i < index; i += 1) right -= cols[i].w;
    return { x: right - cols[index].w, w: cols[index].w };
  };

  const drawLetterhead = (y: number, compact: boolean) => {
    const logoW = compact ? 118 : 148;
    const logoH = compact ? 66 : 84;
    drawBrandLogo(doc, pageRight - logoW, y, logoW, logoH);
    fillRtl(legalAr, pageLeft, y + 8, { width: contentWidth - logoW - 12, font: HEADING, size: compact ? 12 : 14 });
    if (!compact) ltr(legalEn, pageLeft, y + 28, { width: 200, size: 10, color: MUTED });
    if (address) fillRtl(address, pageLeft, y + (compact ? 26 : 44), { width: contentWidth - logoW - 12, size: 10, color: MUTED });
    const ruleY = y + logoH + 8;
    doc.save();
    doc.moveTo(pageLeft, ruleY).lineTo(pageRight, ruleY).lineWidth(2).stroke(PRIMARY);
    doc.restore();
    return ruleY + 10;
  };

  const status = String(quote.status || '');
  const isDraft = status === 'draft' || status === 'pending_approval';

  const drawDocTitle = (y: number) => {
    fillRtl('عرض سعر فني ومالي', pageLeft, y, { width: contentWidth, font: HEADING, size: 18, color: PRIMARY });
    const stamp = isDraft ? 'مسودة' : 'معتمد';
    fillRtl(stamp, pageLeft, y + 4, { width: 72, font: HEADING, size: 10, color: isDraft ? MUTED : SUCCESS, align: 'left' });
    ltr(`${quoteCode}  V${revision}`, pageLeft, y + 28, { width: contentWidth, size: 11 });
    const dateLabelW = 52;
    const dateValW = 80;
    fillRtl('التاريخ', pageRight - dateLabelW, y + 46, { width: dateLabelW, size: 10, color: MUTED });
    if (issued) {
      ltr(issued, pageRight - dateLabelW - dateValW - 6, y + 46, {
        width: dateValW,
        size: 10,
        color: TEXT,
        align: 'right',
      });
    }
    if (taxId) ltr(taxId, pageLeft, y + 46, { width: 160, size: 10, color: MUTED });
    return y + 66;
  };

  const metaRow = (x: number, y: number, w: number, label: string, value: string, valueLtr: boolean) => {
    const labelW = 78;
    fillRtl(label, x + w - labelW, y, { width: labelW, size: 10, color: MUTED });
    if (valueLtr) ltr(value, x, y, { width: w - labelW - 8, size: 10, align: 'right' });
    else fillRtl(value, x, y, { width: w - labelW - 8, font: HEADING, size: 11 });
  };

  const drawMeta = (y: number) => {
    const boxH = 64;
    doc.save();
    doc.roundedRect(pageLeft, y, contentWidth, boxH, 4).fillAndStroke(SUBTLE, BORDER);
    doc.restore();
    const gap = 16;
    const half = (contentWidth - gap) / 2;
    const rightX = pageLeft + half + gap;
    const unit = String(quote.unit_name || '').trim() || String(quote.project_name || '—');
    metaRow(rightX, y + 12, half - 12, 'العميل', String(quote.customer_name || '—'), false);
    metaRow(rightX, y + 36, half - 12, 'المشروع', String(quote.project_code || '—'), true);
    metaRow(pageLeft + 12, y + 12, half - 12, 'الوحدة', unit, false);
    metaRow(pageLeft + 12, y + 36, half - 12, 'المقايسة', `${quote.boq_code || '—'}  v${quote.pricing_version_no || '—'}`, true);
    return y + boxH + 14;
  };

  const drawTableHeader = (y: number) => {
    const h = 24;
    doc.save();
    doc.rect(pageLeft, y, contentWidth, h).fill(PRIMARY);
    doc.restore();
    const labels = ['م', 'البند / التخصص', 'الوحدة', 'الكمية', 'سعر الوحدة', 'الإجمالي'];
    labels.forEach((label, i) => {
      const box = colBox(i);
      const centered = cols[i].align === 'center';
      fillRtl(label, box.x + pad, y + 6, {
        width: box.w - pad * 2,
        font: HEADING,
        size: 9,
        color: '#FFFFFF',
        align: centered ? 'center' : 'right',
      });
    });
    return y + h;
  };

  let y = 48;
  y = drawLetterhead(y, false);
  y = drawDocTitle(y);
  y = drawMeta(y);
  fillRtl('ملخص بنود الأعمال المشمولة', pageLeft, y, { width: contentWidth, font: HEADING, size: 13 });
  y += 18;
  y = drawTableHeader(y);

  const lines = (quote.lines || []) as Array<Record<string, unknown>>;
  let seq = 1;
  const ensureSpace = (need: number, forTable: boolean) => {
    if (y + need <= pageBottom()) return;
    doc.addPage();
    y = 48;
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
      const stored = moneyFromInput(String(line.line_sell || ''));
      lineTotal = stored;
    } catch {
      try {
        const gross = moneyMul(moneyFromInput(String(line.quantity || '0')), moneyFromInput(String(line.unit_price || '0')));
        const discount = moneyFromInput(String(line.discount_amount || '0'));
        lineTotal = moneySub(gross, discount);
      } catch {
        lineTotal = String(line.unit_price || '0');
      }
    }
    const descBox = colBox(1);
    const descLines = wrapLogical(doc, description, descBox.w - pad * 2, BODY, 9).slice(0, 4);
    const rowH = Math.max(26, descLines.length * 14 + 10);
    ensureSpace(rowH, true);
    if (seq % 2 === 0) {
      doc.save();
      doc.rect(pageLeft, y, contentWidth, rowH).fill(SUBTLE);
      doc.restore();
    }
    doc.save();
    doc.rect(pageLeft, y, contentWidth, rowH).stroke(BORDER);
    let gx = pageRight;
    cols.forEach((col) => {
      gx -= col.w;
      doc.moveTo(gx, y).lineTo(gx, y + rowH).stroke(BORDER);
    });
    doc.restore();
    const textY = y + 8;
    ltr(String(seq), colBox(0).x + pad, textY, { width: colBox(0).w - pad * 2, size: 9, align: 'center' });
    doc.save();
    doc.rect(descBox.x, y, descBox.w, rowH).clip();
    descLines.forEach((part, idx) => {
      fillRtl(part, descBox.x + pad, textY + idx * 14, { width: descBox.w - pad * 2, size: 9, align: 'right' });
    });
    doc.restore();
    fillRtl(uom, colBox(2).x + pad, textY, { width: colBox(2).w - pad * 2, size: 9, align: 'center' });
    ltr(qty, colBox(3).x + pad, textY, { width: colBox(3).w - pad * 2, size: 9, align: 'center' });
    ltr(unitPrice, colBox(4).x + pad, textY, { width: colBox(4).w - pad * 2, size: 9, align: 'right' });
    ltr(formatEgp(lineTotal), colBox(5).x + pad, textY, { width: colBox(5).w - pad * 2, size: 9, align: 'right' });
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
    { label: isDraft ? 'إجمالي قيمة العرض (مسودة)' : 'إجمالي قيمة العرض المعتمدة', value: formatEgp(payable), strong: true },
  ];
  const moneyBox = colBox(5);
  ensureSpace(summaryRows.length * 24 + 12, false);
  for (const row of summaryRows) {
    doc.save();
    doc.rect(pageLeft, y, contentWidth, 24).fill(row.strong ? SUBTLE : '#FFFFFF').stroke(BORDER);
    doc.restore();
    const sumFont = row.strong ? HEADING : BODY;
    const sumSize = row.strong ? 12 : 10;
    ltr(row.value, moneyBox.x + pad, y + 6, {
      width: moneyBox.w - pad * 2,
      font: row.strong ? HEADING : BODY,
      size: row.strong ? 11 : 10,
      color: row.strong ? PRIMARY : row.color || TEXT,
      align: 'right',
    });
    doc.font(sumFont).fontSize(sumSize);
    const labelW = Math.min(240, Math.max(96, measureShapedText(doc, row.label) + 8));
    fillRtl(row.label, moneyBox.x + moneyBox.w + 10, y + 6, {
      width: labelW,
      font: sumFont,
      size: sumSize,
      color: row.strong ? TEXT : MUTED,
      align: 'right',
    });
    y += 24;
  }

  y += 16;
  ensureSpace(90, false);
  const colW = (contentWidth - 16) / 2;
  const payX = pageLeft + colW + 16;
  fillRtl('جدول الدفعات', payX, y, { width: colW, font: HEADING, size: 13 });
  fillRtl('الشروط والاستثناءات', pageLeft, y, { width: colW, font: HEADING, size: 13 });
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
  const termsLines = wrapLogical(doc, termsBits.join(' ') || '—', colW, BODY, 10);
  const payHeight = Math.max(payRows.length * 18, termsLines.length * 14);
  ensureSpace(payHeight + 8, false);
  payRows.forEach((row, idx) => {
    const rowY = y + idx * 18;
    doc.font(BODY).fontSize(10);
    const nameW = Math.min(colW - 128, Math.max(72, measureShapedText(doc, row.name) + 8));
    fillRtl(row.name, pageRight - nameW, rowY, { width: nameW, size: 10, color: MUTED, align: 'right' });
    if (row.amount) {
      ltr(row.amount, pageRight - nameW - 126, rowY, { width: 118, size: 10, color: TEXT, align: 'right' });
    }
  });
  termsLines.forEach((line, idx) => {
    fillRtl(line, pageLeft, y + idx * 14, { width: colW, size: 10, color: MUTED, align: 'right' });
  });
  y += payHeight + 24;

  ensureSpace(70, false);
  doc.save();
  doc.moveTo(pageLeft, y).lineTo(pageRight, y).stroke(BORDER);
  doc.restore();
  y += 14;
  fillRtl('اعتماد شركة ديار', payX, y, { width: colW, font: HEADING, size: 11 });
  fillRtl('موافقة وتوقيع العميل', pageLeft, y, { width: colW, font: HEADING, size: 11 });
  y += 16;
  ltr(legalEn, payX, y, { width: colW, size: 10, color: MUTED, align: 'right' });
  fillRtl(String(quote.customer_name || ''), pageLeft, y, { width: colW, size: 10, color: MUTED });
  y += 36;
  doc.save();
  doc.moveTo(pageLeft + 16, y).lineTo(pageLeft + colW - 16, y).stroke(BORDER);
  doc.moveTo(payX + 16, y).lineTo(payX + colW - 16, y).stroke(BORDER);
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

export const FONT_REG = () => quotePdfFonts().regular;
export const FONT_BOLD = () => quotePdfFonts().bold;
export { FONT_DIR, shapeArabic as shape };
