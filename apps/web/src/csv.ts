/** RFC-4180-style CSV parser ported from doc 03 `csvRows` (quotes, escaped quotes, CRLF). */
export function csvRows(value: string): string[][] {
  const parsed: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const text = value.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && c === ',') { row.push(cell.trim()); cell = ''; }
    else if (!quoted && c === '\n') { row.push(cell.trim()); if (row.some(Boolean)) parsed.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (quoted) throw new Error('CSV contains an unclosed quotation mark');
  row.push(cell.trim()); if (row.some(Boolean)) parsed.push(row);
  return parsed;
}

export interface LeadCandidate { customerName?: string; companyName?: string; phone?: string; productRequirement?: string; email?: string; externalId?: string }

/** Header mapping rules from doc 03 `importLeads`. */
export function mapLeadCsv(text: string): LeadCandidate[] {
  const rows = csvRows(text);
  if (rows.length < 2) throw new Error('A header and at least one lead are required');
  const [header, ...values] = rows as [string[], ...string[][]];
  const col = (re: RegExp) => header.findIndex((h) => re.test(h));
  const n = col(/^(name|customer[ _-]?name)$/i), company = col(/^company([ _-]?name)?$/i), p = col(/^(phone|mobile)$/i);
  if ((n < 0 && company < 0) || p < 0) throw new Error('Include Phone and either Customer name or Company name');
  const req = col(/^(product|product[ _-]?requirement)$/i);
  if (req < 0) throw new Error('Include a Product requirement column in the CSV');
  const email = col(/^email$/i), ext = col(/^(external[ _-]?id|enquiry[ _-]?id)$/i);
  const at = (r: string[], i: number) => (i >= 0 ? r[i] ?? '' : '');
  return values.map((r) => ({ customerName: at(r, n), companyName: at(r, company), phone: at(r, p), productRequirement: at(r, req), email: at(r, email), externalId: at(r, ext) }));
}
