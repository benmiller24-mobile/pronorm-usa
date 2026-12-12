// Pronorm price lists for the portal's own tools (Design Engine, price lookup).
//
// The lists hold Pronorm's list prices, so they are not part of the website: they sit in private storage
// (bucket "pricebook", one folder per Pronorm sales year) and are readable by portal administrators only.
// Nothing here is fetched before sign-in, and a dealer account cannot read them.
import { supabase } from './supabase';

const BUCKET = 'pricebook';

// The first sales year the portal prices with. Pronorm USA quotes from the 2027 list only: the 2026 list is no
// longer used, although its files may still be in the store.
export const FIRST_PRICE_YEAR = 2027;

export type PriceFile =
  | 'pricing-catalog.json'
  | 'pricing-search.json'
  | 'special-constructions.json'
  | 'proline-catalog-summary.json';

const cache = new Map<string, Promise<unknown>>();
let yearsJob: Promise<number[]> | null = null;

/**
 * The sales year whose price list applies on a date. Pronorm's list for a year applies to orders entered from
 * 1 January to 31 December of that year. Before the first list: the first. After the last: the last.
 */
export function salesYearFor(years: number[], date: Date = new Date()): number | null {
  const sorted = [...years].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const y = date.getFullYear();
  if (sorted.includes(y)) return y;
  const earlier = sorted.filter((v) => v < y);
  return earlier.length ? earlier[earlier.length - 1] : sorted[0];
}

/** Sales years that have a price list in the store. */
export function priceListYears(): Promise<number[]> {
  if (!yearsJob) {
    yearsJob = (async () => {
      const { data, error } = await supabase.storage.from(BUCKET).list('', { limit: 100 });
      if (error) throw new Error(`The price lists could not be read: ${error.message}`);
      const years = (data || []).map((f) => Number(f.name)).filter((n) => Number.isInteger(n) && n >= FIRST_PRICE_YEAR);
      if (!years.length) throw new Error('No price list is available to this account.');
      return years.sort((a, b) => a - b);
    })();
    yearsJob.catch(() => { yearsJob = null; }); // a failed read may be tried again
  }
  return yearsJob;
}

/**
 * One file of a year's price list, parsed. Without a year: the list that applies today.
 * Throws with a plain message when the account may not read it or it is missing.
 */
export async function loadPriceFile<T = any>(name: PriceFile, year?: number): Promise<T> {
  const y = year ?? salesYearFor(await priceListYears());
  if (!y) throw new Error('No price list is available.');
  const path = `${y}/${name}`;
  let job = cache.get(path);
  if (!job) {
    job = (async () => {
      const { data, error } = await supabase.storage.from(BUCKET).download(path);
      if (error || !data) throw new Error(`The ${y} price list could not be loaded (${name}).`);
      return JSON.parse(await data.text());
    })();
    cache.set(path, job);
    job.catch(() => cache.delete(path));
  }
  return job as Promise<T>;
}
