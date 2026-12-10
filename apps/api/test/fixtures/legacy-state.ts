/**
 * Synthetic legacy v23 state (doc 10 shapes, shared id sequence). Fictional data only.
 * Mixes records that already carry serials with older ones that predate document serials.
 */
export function legacyState() {
  const at = (d: string) => d + 'T06:30:00.000Z';
  const line = (product: number, quantity: number, rate: number, taxBps: number, extra: Record<string, unknown> = {}) => {
    const base = quantity * rate;
    const tax = Math.floor((base * taxBps + 5000) / 10000);
    return { product, productName: 'Giloy (500 mL)', bottle: 10, bottleName: 'Amber 500 ml', box: null, boxName: undefined, hsn: '21069099', unit: 'Btl',
      quantity, rate, discount: 0, base, tax, taxBps, total: base + tax, description: '', ...extra };
  };
  return {
    sequence: 60, cursor: 3,
    stages: ['New Lead', 'Connected', 'Quotation Sent', 'Order Confirmation'],
    documentCounters: { 'LEAD/26-27': 1, 'EST/26-27': 1 },
    users: [
      { id: 1, name: 'Owner', email: 'Owner@Herbal.example', identity: 'sites:abc', role: 'Admin', active: true, reportFrom: '2026-04-01' },
      { id: 2, name: 'Riya', email: 'riya@herbal.example', role: 'Sales', active: true, reportFrom: '2026-04-01' },
      { id: 3, name: 'Kavita', email: 'kavita@herbal.example', role: 'Accounts', active: true, reportFrom: '2026-04-01' },
      { id: 4, name: 'Old Sales', email: 'old@herbal.example', role: 'Sales', active: false, reportFrom: '2026-04-01' },
    ],
    packaging: [{ id: 10, name: 'Amber 500 ml', kind: 'Bottle' }],
    products: [{ id: 11, name: 'Giloy', status: 'Approved', category: 'Juice', packingSize: 500, bottle: 10, box: null, boxType: 'No box' },
      { id: 12, name: 'Legacy Tulsi Drops', status: 'Approved' }],
    prices: [{ id: 13, product: 11, bottle: 10, box: null, from: 1, floor: 7000, suggested: null }],
    stock: [{ id: 14, name: 'Amber bottles', unit: 'pcs', available: 120000 }],
    customers: [
      { id: 20, serial: 'PR/CUST/26-27/0001', name: 'Verma Ayurveda', phone: '9829000001', email: '', owner: 2, billing: '14 MI Road', gstin: '08abcde1234f1z5',
        contacts: [{ id: 21, name: 'Asha', phone: '9829000011', active: true }, { id: 22, name: 'Old', phone: '9829000012', active: false }], addresses: ['Warehouse 3'], at: at('2026-06-01') },
      { id: 23, name: 'Shree Naturals', phone: '9829000003', email: '', owner: 4, billing: '', gstin: '', contacts: [], addresses: [] }, // no serial, no at
    ],
    leads: [
      { id: 24, serial: 'PR/LEAD/26-27/0001', name: 'Asha', customerName: 'Asha', companyName: 'Verma Ayurveda', phone: '9829000001', email: '', source: 'Manual',
        owner: 2, stage: 'Order Confirmation', activityAt: Date.parse(at('2026-11-20')), created: at('2026-06-01'), customer: 20, converted: true, recalled: false,
        productRequirement: 'Giloy juice' },
      { id: 25, name: 'Rahul', customerName: 'Rahul', companyName: '', phone: '9829000002', email: '', source: 'IndiaMART', externalId: 'im:1', owner: 2,
        stage: 'Connected', activityAt: Date.parse(at('2026-11-25')), created: at('2026-11-01'), followup: '2026-12-01T05:30:00.000Z', recalled: false,
        productRequirement: '', needsProductRequirement: true, enquiry: { QUERY_ID: '1' } },
    ],
    activities: [{ id: 26, lead: 24, user: 2, kind: 'Call', remark: 'Confirmed order', at: at('2026-11-20') }],
    callRequests: [{ id: 27, lead: 25, user: 2, at: at('2026-11-26') }],
    estimates: [
      { id: 30, serial: 'PR/EST/26-27/0001', customer: 20, salesperson: 2, status: 'Final', lines: [line(11, 100, 10000, 1200)], total: 1120000,
        details: { buyerName: 'Verma Ayurveda', placeOfSupply: '08-Rajasthan', terms: '50% advance' }, at: at('2026-11-10') },
      { id: 31, customer: 23, salesperson: null, status: 'Final', lines: [line(11, 10, 9000, 500)], total: 94500, details: {}, at: at('2026-09-05') }, // pre-serial
      { id: 32, customer: 23, status: 'Draft', lines: [line(11, 5, 9000, 0)], total: 45000, details: {}, at: at('2026-09-06') },
    ],
    orders: [
      { id: 33, estimate: 30, customer: 20, salesperson: 2, total: 1120000, status: 'Invoiced', production: 'Complete', design: 'Label Received',
        startApproval: { by: 2, at: at('2026-11-12'), override: null }, holdReason: '', at: at('2026-11-11') }, // confirmed before DSG existed
      { id: 34, estimate: 31, customer: 23, salesperson: null, total: 94500, status: 'Provisional', production: 'Waiting', design: 'Waiting', at: at('2026-09-07') },
    ],
    invoices: [
      { id: 35, order: 33, customer: 20, salesperson: 2, lines: [line(11, 100, 10000, 1200)], total: 1120000,
        details: { buyerName: 'Verma Ayurveda', placeOfSupply: '08-Rajasthan' }, at: at('2026-11-25') },
    ],
    receipts: [
      { id: 36, customer: 20, order: 33, amount: 600000, reference: 'UTR1', mode: 'NEFT', date: '2026-11-11', remark: '', status: 'Verified', by: 2, reviewer: 3, reviewAt: at('2026-11-11'), at: at('2026-11-11') },
      { id: 37, customer: 20, order: null, amount: 100000, reference: 'UTR2', mode: 'UPI', date: '2026-11-26', remark: '', status: 'Reversed', by: 2, reviewer: 3,
        reviewAt: at('2026-11-26'), reversalReason: 'Bounced', at: at('2026-11-26') },
      { id: 38, customer: 20, order: null, amount: 50000, reference: 'UTR3', mode: 'UPI', date: '2026-11-28', remark: 'pending', status: 'Pending', by: 2, at: at('2026-11-28') },
    ],
    allocations: [
      { id: 39, receipt: 36, invoice: null, order: 33, amount: 600000 },
      { id: 40, receipt: 37, invoice: 35, order: 33, amount: 100000 },
      { id: 41, receipt: 37, invoice: 35, order: 33, amount: -100000, reversalOf: 40 },
    ],
    dispatches: [],
    leaves: [{ id: 42, user: 2, start: '2026-12-24', end: '2026-12-24', status: 'Pending', reason: 'Personal', at: at('2026-11-30') }],
    reports: [{ id: 43, user: 2, date: '2026-11-20', summary: 'Calls', pending: '', counts: { 'lead.activity': 1 }, at: at('2026-11-20') }],
    notifications: [{ id: 44, key: 'x', user: 2, text: 'Order confirmed', at: at('2026-11-11') }, { id: 45, key: 'x', user: 2, text: 'dup', at: at('2026-11-11') }],
    audit: [
      { id: 46, actor: 2, event: 'order.confirm', target: 33, at: at('2026-11-11'), detail: '' },
      { id: 47, actor: null, event: 'lead.recall', target: 99, at: at('2026-10-01'), detail: '30 days' },
      { id: 48, actor: 9, event: 'user.toggle', target: 4, at: at('2026-10-02'), detail: 'false' }, // actor deleted upstream
    ],
    sessions: [],
  };
}
