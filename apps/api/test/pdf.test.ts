import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { Db } from '../src/db/client.js';
import { audit } from '../src/db/schema.js';
import { DEFAULT_COMPANY } from '../src/domain/company.js';
import { amount, inWords, renderDocument, taxBreakup, type PdfLine } from '../src/pdf/document.js';
import { exportEstimate } from '../src/domain/exports.js';
import { transact } from '../src/db/client.js';
import { toActor } from '../src/domain/context.js';
import { as, freshDb, makeUser, signIn, T0, testApp } from './helpers.js';

/** Text of an uncompressed pdfkit document: each TJ operator's hex runs, decoded as WinAnsi/latin1. */
function pdfText(pdf: Buffer) {
  const src = pdf.toString('latin1');
  const out: string[] = [];
  for (const m of src.matchAll(/\[([^\]]*)\]\s*TJ/g)) {
    out.push([...m[1]!.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1]!, 'hex').toString('latin1')).join(''));
  }
  return out.join('\n');
}
const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

const line = (i: number, extra: Partial<PdfLine> = {}): PdfLine => ({
  productName: 'Ashwagandha (500 mg, 60 capsules) #' + i, bottleName: '60cc HDPE bottle', boxName: 'Printed mono carton', hsn: '30049011', unit: 'Pcs',
  description: 'Private label, 2-colour print', quantity: 100, rate: 10500, discount: 0, base: 1050000, tax: 126000, taxBps: 1200, total: 1176000, ...extra,
});

describe('PDF helpers', () => {
  it('formats Indian amounts and words', () => {
    expect(amount(112000)).toBe('1,120.00');
    expect(amount(1234567890)).toBe('1,23,45,678.90');
    expect(inWords(112050)).toBe('Rupees One Thousand One Hundred Twenty and Fifty Paise Only');
    expect(inWords(1234567800)).toBe('Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only');
    expect(inWords(0)).toBe('Rupees Zero Only');
  });

  it('splits GST into CGST/SGST within the seller state and IGST otherwise, exactly to the paisa', () => {
    const lines = [{ base: 1001, tax: 121, taxBps: 1200 }, { base: 500, tax: 25, taxBps: 500 }, { base: 1000, tax: 120, taxBps: 1200 }];
    expect(taxBreakup(lines, '08', '08')).toEqual({ intra: true, rows: [
      { rateBps: 500, taxable: 500, cgst: 12, sgst: 13, igst: 0 },
      { rateBps: 1200, taxable: 2001, cgst: 120, sgst: 121, igst: 0 },
    ] });
    expect(taxBreakup(lines, '08', '27').rows.map((r) => r.igst)).toEqual([25, 241]);
    expect(taxBreakup(lines, '08', '').intra).toBe(false);
  });
});

describe('T13: estimate print', () => {
  it('renders buyer, HSN sections and totals across A4 pages without floors or old dues', async () => {
    const lines = Array.from({ length: 30 }, (_, i) => line(i + 1));
    const total = lines.reduce((s, l) => s + l.total, 0);
    const pdf = await renderDocument({
      kind: 'estimate', serial: 'PR/EST/26-27/0007', date: new Date(T0), company: { ...DEFAULT_COMPANY, gstin: '08AAAPR1234A1Z5', bank: 'HDFC Bank · A/c 001 · IFSC HDFC0000001' },
      party: { name: 'Verma Ayurveda', billing: '14 MI Road, Jaipur 302001', shipping: 'Warehouse 3, Sitapura', gstin: '08ABCDE1234F1Z5', placeOfSupply: '08-Rajasthan', contact: '9829000001' },
      posCode: '08', lines, total, terms: '50% advance at the time of booking.',
    }, { compress: false });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(3);
    const text = pdfText(pdf);
    for (const s of ['ESTIMATE', 'Estimate no.: PR/EST/26-27/0007', 'ESTIMATE FOR', 'Verma Ayurveda', '14 MI Road, Jaipur 302001', 'GSTIN: 08ABCDE1234F1Z5',
      'SHIP TO', 'Warehouse 3, Sitapura', 'HSN/SAC', '30049011', 'Ashwagandha (500 mg, 60 capsules) #30', 'GST BREAKUP', 'CGST', 'SGST',
      'Total (INR)', amount(total), 'TERMS AND CONDITIONS', '50% advance at the time of booking.', 'BANK DETAILS', 'Page 3 of', '(continued)']) {
      expect(text).toContain(s);
    }
    expect(text).not.toMatch(/Minimum|Old dues|Balance due/);
  });

  it('invoice prints Bill To, IGST for inter-state supply and the balance due', async () => {
    const pdf = await renderDocument({
      kind: 'invoice', serial: 'INV/26-27/0001', date: new Date(T0), company: DEFAULT_COMPANY,
      party: { name: 'Mumbai Wellness', billing: 'Andheri', shipping: '', gstin: '27ABCDE1234F1Z5', placeOfSupply: '27-Maharashtra', contact: '' },
      posCode: '27', lines: [line(1, { discount: 50000, base: 1000000, tax: 120000, total: 1120000 })], total: 1120000, due: 560000, orderReference: 'PR/ORD/26-27/0002',
    }, { compress: false });
    const text = pdfText(pdf);
    for (const s of ['TAX INVOICE', 'BILL TO', 'IGST', 'Discount: 500.00', 'Order reference: PR/ORD/26-27/0002', 'Received', '5,600.00', 'Balance due', 'Same as billing address']) expect(text).toContain(s);
    expect(text).not.toContain('CGST');
    expect(text).not.toContain('TERMS AND CONDITIONS');
  });
});

describe('T09: exports are Admin-only and audited', () => {
  let db: Db; let close: (() => Promise<void>) | undefined;
  beforeEach(async () => { await close?.(); ({ db, close } = await freshDb()); });
  afterAll(async () => { await close?.(); });

  it('serves PDFs and the workspace JSON to Admin; others are denied', async () => {
    const adminUser = await makeUser(db, 'Admin');
    const salesUser = await makeUser(db, 'Sales');
    const admin = as(db, adminUser), sales = as(db, salesUser);
    const { id: bottle } = await admin.run('packaging.add', { name: 'Bottle', kind: 'Bottle' });
    const { id: product } = await admin.run('product.add', { category: 'Juice', name: 'Giloy', packingSize: '500', bottle, boxType: 'No box' });
    await admin.run('price.set', { product, bottle, from: '1', floor: '0' });
    const { id: customer } = await sales.run('customer.add', { name: 'Verma Ayurveda', phone: '9829000001' });
    const { id: draft } = await sales.run('estimate.save', { customer, lines: [{ product, quantity: '1', rate: '100', tax: '12' }] });
    const { id: final } = await sales.run('estimate.save', { customer, finalize: true, lines: [{ product, quantity: '1', rate: '100', tax: '12' }] });
    const { id: invoice } = await admin.run('invoice.direct', { customer, lines: [{ product, quantity: '2', rate: '100', tax: '5' }] });

    const app = await testApp(db, () => T0);
    const a = await signIn(app, adminUser.email);
    const s = await signIn(app, salesUser.email);
    const post = (client: typeof a, payload: object, headers = client.headers) => app.inject({ method: 'POST', url: '/api/export', headers, payload });

    expect((await post(s, { estimate: final })).statusCode).toBe(403);
    expect((await post(s, {})).statusCode).toBe(403);
    expect((await post(a, { estimate: final }, { ...a.headers, 'x-csrf-token': 'nope' })).statusCode).toBe(403);
    const unsigned = await app.inject({ method: 'POST', url: '/api/export', headers: { origin: a.headers.origin }, payload: {} });
    expect(unsigned.statusCode).toBe(401);
    const d = await post(a, { estimate: draft });
    expect([d.statusCode, d.json().error]).toEqual([422, 'Finalize the estimate first']);

    const est = await post(a, { estimate: final });
    expect(est.statusCode).toBe(200);
    expect(est.headers['content-type']).toBe('application/pdf');
    expect(est.headers['content-disposition']).toBe('attachment; filename="estimate-PR-EST-26-27-0002.pdf"');
    expect(est.headers['cache-control']).toBe('no-store');
    expect(est.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const inv = await post(a, { invoice });
    expect(inv.headers['content-disposition']).toBe('attachment; filename="invoice-INV-26-27-0001.pdf"');
    const ws = await post(a, {});
    expect(ws.headers['content-disposition']).toBe('attachment; filename="crm-workspace.json"');
    expect(ws.json()).toMatchObject({ me: { role: 'Admin' }, invoices: [expect.objectContaining({ id: invoice })] });
    const events = (await db.select().from(audit).orderBy(audit.id)).map((r) => r.event).filter((e) => e.startsWith('export.'));
    expect(events).toEqual(['export.quotation', 'export.invoice', 'export.workspace']);
    await app.close();

    // Company profile flows into the document.
    await admin.run('company.save', { name: 'P R Herbal Pvt Ltd', gstin: '08AAAPR1234A1Z5', address: 'Sitapura, Jaipur', bank: 'HDFC 001' });
    await expect(admin.run('company.save', { name: 'X', gstin: 'bad' })).rejects.toThrow('Enter a valid GSTIN');
    await expect(sales.run('company.save', { name: 'X', stateCode: '08' })).rejects.toThrow('Access denied');
    const file = await transact(db, (tx) => exportEstimate(tx, toActor(adminUser), final, T0, false));
    const text = pdfText(file.body as Buffer);
    expect(text).toContain('P R Herbal Pvt Ltd');
    expect(text).toContain('GSTIN: 08AAAPR1234A1Z5');
    expect((await admin.view()).company).toMatchObject({ name: 'P R Herbal Pvt Ltd', stateCode: '08' });
    expect((await sales.view()).company).toBeUndefined();
  });
});
