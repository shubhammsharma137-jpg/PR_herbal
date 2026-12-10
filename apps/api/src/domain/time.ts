/** Asia/Kolkata business calendar helpers (IST = UTC+05:30, no DST). */
export const DAY_MS = 86_400_000;
export const IST_OFFSET_MS = 19_800_000;

/** YYYY-MM-DD in IST for an epoch-ms instant. */
export const istDate = (time: number) => new Date(time + IST_OFFSET_MS).toISOString().slice(0, 10);
/** HH:MM in IST. */
export const istTime = (time: number) => new Date(time + IST_OFFSET_MS).toISOString().slice(11, 16);
export const iso = (time: number) => new Date(time).toISOString();
export const dateAgo = (date: string, days: number) => new Date(Date.parse(date) - days * DAY_MS).toISOString().slice(0, 10);
/** Mon–Sat are workdays (doc 20 known variance). */
export const isWorkday = (date: string) => new Date(date).getUTCDay() !== 0;

/** Indian financial year label, April–March, e.g. "26-27". */
export function financialYear(time: number): string {
  const [year, month] = istDate(time).split('-').map(Number) as [number, number];
  const start = month >= 4 ? year : year - 1;
  return String(start).slice(-2) + '-' + String(start + 1).slice(-2);
}
