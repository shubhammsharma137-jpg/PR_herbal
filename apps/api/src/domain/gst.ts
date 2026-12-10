/** GST state/UT codes (CBIC). Used for party place-of-supply labels and later for intra/inter-state tax split. */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana',
  '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland',
  '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
};

export const validGstin = (value: string | null | undefined) => {
  const g = (value ?? '').trim().toUpperCase();
  return /^\d{2}[A-Z0-9]{13}$/.test(g) ? g : '';
};

/** Place-of-supply code: explicit "08-Rajasthan"/"08"/"Rajasthan", else the GSTIN's state prefix. */
export function gstLocation(placeOfSupply: string | undefined, gstin: string) {
  const text = (placeOfSupply ?? '').trim();
  const digits = text.match(/^(\d{2})/)?.[1];
  let code = digits && GST_STATES[digits] ? digits : undefined;
  if (!code && text) code = Object.entries(GST_STATES).find(([, n]) => n.toLowerCase() === text.toLowerCase())?.[0];
  if (!code && gstin && GST_STATES[gstin.slice(0, 2)]) code = gstin.slice(0, 2);
  return { code: code ?? '', label: code ? code + '-' + GST_STATES[code] : '' };
}
