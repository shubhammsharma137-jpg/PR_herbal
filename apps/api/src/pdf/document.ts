/**
 * A4 estimate / tax invoice renderer (doc 14). Portrait A4, seller block, "Estimate For" or
 * "Bill To" party block with shipping, reference/date, item grid (#, item, HSN/SAC, qty, unit,
 * unit price, GST, amount) repeated across pages, GST breakup, totals, amount in words, terms
 * (estimates) and balance due (invoices). Old dues and price floors are never printed.
 */
import PDFDocument from 'pdfkit';
import type { Company } from '../domain/company.js';
import { GST_STATES } from '../domain/gst.js';

export interface PdfLine {
  productName: string; bottleName: string | null; boxName: string | null; hsn: string; unit: string; description: string;
  quantity: number; rate: number; discount: number; base: number; tax: number; taxBps: number; total: number;
}
export interface PdfParty { name: string; billing: string; shipping: string; gstin: string; placeOfSupply: string; contact: string }
export interface PdfInput {
  kind: 'estimate' | 'invoice'; serial: string; date: Date; company: Company; party: PdfParty; posCode: string;
  lines: PdfLine[]; total: number; terms?: string; due?: number; orderReference?: string | null;
}

// ------------------------------------------------------------------ pure helpers (tested)

/** Indian grouping with 2 decimals, e.g. 112000 paise → "1,120.00". */
export const amount = (paise: number) =>
  (paise < 0 ? '-' : '') + (Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function upTo999(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r]! : TENS[Math.floor(r / 10)]! + (r % 10 ? ' ' + ONES[r % 10] : '');
  return [h ? ONES[h] + ' Hundred' : '', rest].filter(Boolean).join(' ');
}
/** Indian numbering words: crore, lakh, thousand. 112050 paise → "Rupees One Thousand One Hundred Twenty and Fifty Paise Only". */
export function inWords(paise: number) {
  const rupees = Math.floor(Math.abs(paise) / 100), p = Math.abs(paise) % 100;
  const parts: string[] = [];
  let n = rupees;
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push((crore > 999 ? inWords(crore * 100).replace(/^Rupees | Only$/g, '') : upTo999(crore)) + ' Crore');
  if (lakh) parts.push(upTo999(lakh) + ' Lakh');
  if (thousand) parts.push(upTo999(thousand) + ' Thousand');
  if (n) parts.push(upTo999(n));
  const words = parts.join(' ') || 'Zero';
  return 'Rupees ' + words + (p ? ' and ' + (p < 20 ? ONES[p] : TENS[Math.floor(p / 10)] + (p % 10 ? ' ' + ONES[p % 10] : '')) + ' Paise' : '') + ' Only';
}

export interface TaxRow { rateBps: number; taxable: number; cgst: number; sgst: number; igst: number }
/**
 * GST breakup by rate. Intra-state (seller state = place of supply) splits each line's tax
 * into CGST (floor half) + SGST (remainder) so the parts add up to the line tax exactly;
 * inter-state or unknown place of supply prints IGST.
 */
export function taxBreakup(lines: Pick<PdfLine, 'base' | 'tax' | 'taxBps'>[], sellerState: string, posCode: string) {
  const intra = Boolean(posCode) && posCode === sellerState;
  const rows = new Map<number, TaxRow>();
  for (const l of lines) {
    const row = rows.get(l.taxBps) ?? { rateBps: l.taxBps, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    row.taxable += l.base;
    if (intra) { const c = Math.floor(l.tax / 2); row.cgst += c; row.sgst += l.tax - c; } else row.igst += l.tax;
    rows.set(l.taxBps, row);
  }
  return { intra, rows: [...rows.values()].sort((a, b) => a.rateBps - b.rateBps) };
}

const pct = (bps: number) => (bps / 100).toFixed(2).replace(/\.?0+$/, '') + '%';

// ------------------------------------------------------------------ renderer

const A4 = { width: 595.28, height: 841.89 };
const M = 36;
const INK = '#17211b', MUTED = '#55635a', RULE = '#c9d3cc', BAND = '#e6efe8';
/** Column layout: x offsets and widths across the 523pt content width. */
const COLS = [
  { key: '#', w: 22, align: 'left' as const }, { key: 'Item', w: 185, align: 'left' as const }, { key: 'HSN/SAC', w: 52, align: 'left' as const },
  { key: 'Qty', w: 38, align: 'right' as const }, { key: 'Unit', w: 34, align: 'left' as const }, { key: 'Unit price', w: 62, align: 'right' as const },
  { key: 'GST', w: 60, align: 'right' as const }, { key: 'Amount', w: 70, align: 'right' as const },
];

export function renderDocument(input: PdfInput, opts: { compress?: boolean } = {}): Promise<Buffer> {
  const estimate = input.kind === 'estimate';
  const title = estimate ? 'Estimate' : 'Tax Invoice';
  const doc = new PDFDocument({ size: 'A4', margin: M, bufferPages: true, compress: opts.compress ?? true,
    info: { Title: title + ' ' + input.serial, Author: input.company.name, Creator: 'P R Herbal CRM' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });

  const width = A4.width - 2 * M;
  const bottom = A4.height - M - 28; // leave room for the page footer
  const c = input.company;
  const dateText = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(input.date);

  // ---- seller and title
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(16).text(c.name, M, M, { width: width * 0.6 });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
  const sellerLines = [c.address, c.gstin && 'GSTIN: ' + c.gstin, 'State: ' + c.stateCode + '-' + (GST_STATES[c.stateCode] ?? ''),
    [c.phone, c.email].filter(Boolean).join(' · ')].filter(Boolean) as string[];
  for (const line of sellerLines) doc.text(line, { width: width * 0.6 });
  const headBottom = doc.y;
  doc.font('Helvetica-Bold').fontSize(18).fillColor(INK).text(title.toUpperCase(), M + width * 0.55, M, { width: width * 0.45, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor(INK);
  const meta: [string, string][] = [[estimate ? 'Estimate no.' : 'Invoice no.', input.serial], ['Date', dateText]];
  if (input.orderReference) meta.push(['Order reference', input.orderReference]);
  if (input.party.placeOfSupply) meta.push(['Place of supply', input.party.placeOfSupply]);
  for (const [k, v] of meta) doc.text(k + ': ' + v, M + width * 0.45, doc.y + 1, { width: width * 0.55, align: 'right' });
  let y = Math.max(headBottom, doc.y) + 10;
  doc.moveTo(M, y).lineTo(M + width, y).strokeColor(RULE).lineWidth(1).stroke();
  y += 8;

  // ---- party blocks
  const half = (width - 12) / 2;
  const block = (x: number, heading: string, lines: string[]) => {
    doc.font('Helvetica-Bold').fontSize(8).fillColor(MUTED).text(heading.toUpperCase(), x, y, { width: half });
    doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text(lines[0] ?? '', x, doc.y + 2, { width: half });
    doc.font('Helvetica').fontSize(8.5);
    for (const l of lines.slice(1)) if (l) doc.text(l, x, doc.y + 1, { width: half });
    return doc.y;
  };
  const p = input.party;
  const left = block(M, estimate ? 'Estimate For' : 'Bill To', [p.name, p.billing, p.gstin && 'GSTIN: ' + p.gstin,
    p.placeOfSupply && 'State: ' + p.placeOfSupply, p.contact && 'Contact: ' + p.contact]);
  const right = block(M + half + 12, 'Ship To', [p.shipping ? p.name : 'Same as billing address', p.shipping]);
  y = Math.max(left, right) + 12;

  // ---- item grid
  const header = () => {
    doc.rect(M, y, width, 18).fill(BAND);
    doc.font('Helvetica-Bold').fontSize(8).fillColor(INK);
    let x = M;
    for (const col of COLS) { doc.text(col.key, x + 3, y + 5, { width: col.w - 6, align: col.align }); x += col.w; }
    y += 20;
  };
  const newPage = (withHeader = true) => {
    doc.addPage(); y = M;
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(title + ' ' + input.serial + ' (continued)', M, y);
    y = doc.y + 6;
    if (withHeader) header();
  };
  header();
  input.lines.forEach((l, i) => {
    const item = [l.productName, [l.bottleName, l.boxName].filter(Boolean).join(' · '), l.description,
      l.discount ? 'Discount: ' + amount(l.discount) : ''].filter(Boolean).join('\n');
    const cells = [String(i + 1), item, l.hsn || '—', String(l.quantity), l.unit || '—', amount(l.rate), pct(l.taxBps) + '\n' + amount(l.tax), amount(l.total)];
    doc.font('Helvetica').fontSize(8.5);
    const h = Math.max(...cells.map((t, k) => doc.heightOfString(t, { width: COLS[k]!.w - 6 }))) + 8;
    if (y + h > bottom) newPage();
    let x = M;
    doc.fillColor(INK);
    cells.forEach((t, k) => {
      doc.text(t, x + 3, y + 4, { width: COLS[k]!.w - 6, align: COLS[k]!.align });
      x += COLS[k]!.w;
    });
    y += h;
    doc.moveTo(M, y).lineTo(M + width, y).strokeColor(RULE).lineWidth(0.5).stroke();
  });

  // ---- GST breakup and totals
  const { intra, rows } = taxBreakup(input.lines, c.stateCode, input.posCode);
  const gross = input.lines.reduce((s, l) => s + l.rate * l.quantity, 0);
  const discount = input.lines.reduce((s, l) => s + l.discount, 0);
  const taxable = input.lines.reduce((s, l) => s + l.base, 0);
  const tax = input.lines.reduce((s, l) => s + l.tax, 0);
  const totals: [string, string, boolean?][] = [['Subtotal', amount(gross)], ...(discount ? [['Discount', '-' + amount(discount)] as [string, string]] : []),
    ['Taxable value', amount(taxable)], ...(intra ? [['CGST', amount(rows.reduce((s, r) => s + r.cgst, 0))], ['SGST', amount(rows.reduce((s, r) => s + r.sgst, 0))]] as [string, string][]
      : [['IGST', amount(tax)]] as [string, string][]), ['Total (INR)', amount(input.total), true]];
  if (!estimate && input.due !== undefined) { totals.push(['Received', amount(input.total - input.due)]); totals.push(['Balance due', amount(input.due), true]); }
  const breakupHeight = 22 + rows.length * 13;
  const summaryHeight = Math.max(breakupHeight, totals.length * 14) + 40;
  if (y + 12 + summaryHeight > bottom) newPage(false);
  y += 12;
  const top = y;
  // breakup (left)
  doc.font('Helvetica-Bold').fontSize(8).fillColor(MUTED).text('GST BREAKUP', M, y);
  y = doc.y + 3;
  const bCols = intra ? ['Rate', 'Taxable', 'CGST', 'SGST'] : ['Rate', 'Taxable', 'IGST'];
  const bw = 62;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(INK);
  bCols.forEach((h, k) => doc.text(h, M + k * bw, y, { width: bw - 4, align: k ? 'right' : 'left' }));
  y += 12;
  doc.font('Helvetica').fontSize(8);
  for (const r of rows) {
    const vals = intra ? [pct(r.rateBps), amount(r.taxable), amount(r.cgst), amount(r.sgst)] : [pct(r.rateBps), amount(r.taxable), amount(r.igst)];
    vals.forEach((v, k) => doc.text(v, M + k * bw, y, { width: bw - 4, align: k ? 'right' : 'left' }));
    y += 13;
  }
  const leftEnd = y;
  // totals (right)
  y = top;
  const tx = M + width - 200;
  for (const [k, v, strong] of totals) {
    doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 10 : 9).fillColor(INK);
    doc.text(k, tx, y, { width: 100 });
    doc.text(v, tx + 100, y, { width: 100, align: 'right' });
    y += 14;
  }
  y = Math.max(leftEnd, y) + 6;
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor(INK).text('Amount in words: ', M, y, { continued: true }).font('Helvetica').text(inWords(input.total), { width });
  y = doc.y + 10;

  // ---- terms, bank, signature
  const tail: [string, string][] = [];
  if (estimate && input.terms) tail.push(['Terms and conditions', input.terms]);
  if (c.bank) tail.push(['Bank details', c.bank]);
  for (const [heading, text] of tail) {
    doc.font('Helvetica').fontSize(8.5);
    const h = doc.heightOfString(text, { width }) + 16;
    if (y + h > bottom) { doc.addPage(); y = M; }
    doc.font('Helvetica-Bold').fontSize(8).fillColor(MUTED).text(heading.toUpperCase(), M, y);
    doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(text, M, doc.y + 2, { width });
    y = doc.y + 10;
  }
  if (y + 50 > bottom) { doc.addPage(); y = M; }
  doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text('For ' + c.name, M + width - 200, y + 4, { width: 200, align: 'right' });
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('Authorised signatory', M + width - 200, y + 36, { width: 200, align: 'right' });

  // ---- footers
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const footer = [c.footer, (estimate ? 'This is a quotation, not a tax invoice.' : 'This is a computer-generated invoice.'), 'Page ' + (i + 1) + ' of ' + range.count].filter(Boolean).join('  ·  ');
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(footer, M, A4.height - M - 10, { width, align: 'center', lineBreak: false });
  }
  doc.end();
  return done;
}
