import { describe, expect, it } from 'vitest';
import { csvRows, mapLeadCsv } from './csv';

describe('CSV import', () => {
  it('handles quotes, escaped quotes, CRLF and BOM', () => {
    expect(csvRows('﻿a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
  });
  it('rejects unclosed quotes', () => {
    expect(() => csvRows('a,"b')).toThrow('unclosed quotation');
  });
  it('maps flexible headers and requires phone, a name and product requirement', () => {
    expect(mapLeadCsv('Customer Name,Mobile,Product,Enquiry ID\nAsha,9829012345,Giloy,77')).toEqual([
      { customerName: 'Asha', companyName: '', phone: '9829012345', productRequirement: 'Giloy', email: '', externalId: '77' }]);
    expect(() => mapLeadCsv('Name,Phone\nA,1')).toThrow('Product requirement');
    expect(() => mapLeadCsv('Name,Product\nA,B')).toThrow('Include Phone');
  });
});
