// Checks on the yearly price lists built by scripts/build-pricebook.py (data/pricebook/<year>/).
//   node scripts/pricebook-test.mjs
// The exact prices asserted here were read off the rendered book pages by eye, so they also pin the
// rule that a price belongs to the column it is printed under.
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The yearly lists hold list prices and are not committed (the repository is public): build them first.
const PRICE_YEARS = [2026, 2027];
const file = (year, name) => new URL(`../data/pricebook/${year}/${name}`, import.meta.url);
if (!PRICE_YEARS.every((y) => fs.existsSync(file(y, 'pricing-catalog.json')))) {
  console.log('Price lists not built here (data/pricebook/ is not committed). Run scripts/build-pricebook.py for 2026 and 2027, then this test.');
  process.exit(0);
}
const load = (year, name) => JSON.parse(fs.readFileSync(file(year, name), 'utf8'));
const rowsOf = (catalog) => Object.entries(catalog).flatMap(([line, cats]) => Object.entries(cats).flatMap(([cat, groups]) =>
  Object.entries(groups).flatMap(([h, rows]) => rows.map((r) => ({ ...r, line, cat, h })))));
const PG = new Set(['N', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);

const lists = {};
for (const year of PRICE_YEARS) {
  const catalog = load(year, 'pricing-catalog.json');
  const search = load(year, 'pricing-search.json');
  const rows = rowsOf(catalog);
  lists[year] = { catalog, search, rows, by: new Map(rows.map((r) => [`${r.line}|${r.s}`, r])) };
  assert.deepEqual(Object.keys(catalog), ['proline', 'x-line', 'y-line', 'living'], `${year}: the four product lines`);
  assert.ok(rows.length > 14000, `${year}: ${rows.length} items`);
  assert.equal(search.length, rows.length, `${year}: the search list and the browse list hold the same items`);
  assert.equal(new Set(rows.map((r) => `${r.line}|${r.s}`)).size, rows.length, `${year}: one row per line and order number`);
  for (const r of rows) {
    assert.ok(r.s && /^[A-Z]/.test(r.s), `${year}: order number starts with a letter (${r.s})`);
    assert.ok(Object.keys(r.p).length > 0, `${year}: ${r.s} has a price`);
    for (const [k, v] of Object.entries(r.p)) assert.ok(Number.isFinite(v) && v >= 0, `${year}: ${r.s} ${k} is a price`);
    if (r.pt === 'price_group') assert.ok(Object.keys(r.p).every((k) => PG.has(k)), `${year}: ${r.s} price groups are named as in the book`);
    assert.ok(Number.isInteger(r.pg) && r.pg > 0, `${year}: ${r.s} has its book page`);
  }
  // the door column is never read as part of an order number ("R HG 60-196-02" was 3,957 rows of the first list)
  assert.equal(rows.filter((r) => /^R [A-Z]/.test(r.s)).length, 0, `${year}: no door letter in an order number`);
  // Y-line has no price group 5: its unit rows carry groups 0-4, 6, 7, 8 and 10
  const yUnits = rows.filter((r) => r.line === 'y-line' && ['Base units', 'Wall units', 'Tall units'].includes(r.cat) && r.pt === 'price_group' && /^[A-Z]*Y\b/.test(r.s) && Object.keys(r.p).length >= 6);
  assert.ok(yUnits.length > 1500 && yUnits.every((r) => !('5' in r.p)), `${year}: Y-line units have no group 5`);
  assert.ok(yUnits.filter((r) => '10' in r.p).length > 1500, `${year}: Y-line units have a group 10`);
  // a line's unit pages hold that line's order numbers
  assert.ok(rows.filter((r) => r.line === 'y-line' && r.cat === 'Tall units' && /^[A-Z]+X /.test(r.s)).length === 0, `${year}: no X-line tall unit under Y-line`);
  assert.ok(rows.filter((r) => r.line === 'x-line' && r.cat === 'Tall units' && /^[A-Z]+Y /.test(r.s)).length === 0, `${year}: no Y-line tall unit under X-line`);
}
const item = (year, line, sku) => lists[year].by.get(`${line}|${sku}`);

// ── rows checked by eye against the rendered pages ──
assert.deepEqual(item(2026, 'proline', 'U 30-38-30').p, { 0: 366, 1: 384, 2: 390, 3: 407, 4: 415, 5: 421, 6: 432, 7: 480, 8: 602, 10: 753 });
// (2027 prices are not written into this file: the repository is public and that list is not in force yet.
// The 2027 rows are pinned by their columns and by the announced increase over the 2026 row.)
const near = (a, b) => Object.keys(a).join() === Object.keys(b).join() && Object.keys(a).every((k) => a[k] / b[k] > 1.03 && a[k] / b[k] < 1.05);
assert.ok(near(item(2027, 'proline', 'U 30-38-30').p, item(2026, 'proline', 'U 30-38-30').p));
assert.deepEqual(item(2026, 'proline', 'UR 45-76-601').p, { 0: 688, 1: 726, 2: 740, 3: 794, 4: 884, 5: 918, 6: 1002, 7: 1068, 8: 1152, 10: 1360 });
assert.deepEqual(item(2026, 'y-line', 'HY 45-220-10').p, { 0: 955, 1: 1037, 2: 1089, 3: 1224, 4: 1321, 6: 1558, 7: 1856, 8: 2320, 10: 2905 });
assert.deepEqual(Object.keys(item(2027, 'y-line', 'HY 45-220-10').p), ['0', '1', '2', '3', '4', '6', '7', '8', '10']);
assert.ok(near(item(2027, 'y-line', 'HY 45-220-10').p, item(2026, 'y-line', 'HY 45-220-10').p));
// a row printed with "-" under the groups it is not offered in keeps only the groups it has
assert.deepEqual(item(2026, 'proline', 'UR 45-76-604').p, { 5: 1256, 6: 1331 });
// prices by material keep the book's material codes
const glass = item(2026, 'proline', 'UR 45-76-501');
assert.equal(glass.pt, 'material');
assert.deepEqual(glass.p, { K: 833, KS: 971, LU: 1070, F: 1827, FE: 2015 });
// item fields
const hy = item(2027, 'y-line', 'HY 45-220-10');
assert.deepEqual([hy.w, hy.dr, hy.cat, hy.h], [45, 'L/R', 'Tall units', '2208']);
assert.match(hy.d, /Crockery unit, 2 doors pinned, 6 adjustable shelves, 1 fixed shelf/);
assert.match(item(2027, 'proline', 'HR 15-220').d, /^Tall shelf unit, 6 fixed shelves, Carcase depth 373 mm/);
// what the 2027 book adds and drops
assert.ok(item(2027, 'proline', 'HMR 100-195-01') && !item(2026, 'proline', 'HMR 100-195-01'), 'multifunctional tall unit is new in 2027');
assert.deepEqual([item(2027, 'proline', 'HMR 100-195-01').w, item(2027, 'proline', 'HMR 100-195-01').cat], [100, 'Tall units']);
assert.ok(item(2026, 'proline', 'GH 30-220-10') && !item(2027, 'proline', 'GH 30-220-10'), 'the old wardrobe numbers are gone in 2027');
assert.ok(item(2026, 'x-line', 'HX 120-144-07-H') && item(2027, 'x-line', 'HX 120-144-07-H') && !item(2027, 'y-line', 'HX 120-144-07-H'));
// classicline pages are left out (the portal sells ProLine, Y-Line, X-Line and Living)
assert.equal(item(2026, 'proline', 'UE 125-70-01'), undefined);

// ── 2027 against 2026: Pronorm announced +3.9% across the board ──
const ratios = [];
for (const [key, now] of lists[2027].by) {
  const old = lists[2026].by.get(key);
  if (!old || Object.keys(old.p).join() !== Object.keys(now.p).join()) continue;
  for (const k of Object.keys(now.p)) if (old.p[k] > 0) ratios.push(now.p[k] / old.p[k]);
}
ratios.sort((a, b) => a - b);
const median = ratios[Math.floor(ratios.length / 2)];
assert.ok(ratios.length > 90000, `prices compared: ${ratios.length}`);
assert.ok(median > 1.037 && median < 1.041, `median change ${((median - 1) * 100).toFixed(2)}%`);
assert.ok(ratios.filter((q) => q >= 1.03 && q <= 1.048).length / ratios.length > 0.96, 'almost every price moved by about 3.9%');

// rows where the 2027 book's column heading contradicts the 2026 book are marked, and only in 2027
const marked = lists[2027].rows.filter((r) => r.chk);
assert.equal(marked.length, 35);
assert.ok(marked.every((r) => /Confirm with Pronorm before quoting/.test(r.chk)));
assert.equal(lists[2026].rows.filter((r) => r.chk).length, 0);
assert.equal(lists[2027].search.filter((e) => e.chk).length, 35, 'the search list carries the same marks');

// ── special constructions are repriced from the book ──
const sc = (year) => load(year, 'special-constructions.json');
const x01 = (year) => sc(year).proline['Base units'].find((e) => e.sku === 'X-01-U');
assert.equal(x01(2026).price, 104);
assert.ok(x01(2027).price / x01(2026).price > 1.03 && x01(2027).price / x01(2026).price < 1.06);
assert.ok(x01(2027).description && x01(2027).input, 'the description and the input prompt are carried over');
for (const year of PRICE_YEARS) for (const line of ['proline', 'y-line', 'x-line']) for (const cat of ['Base units', 'Wall units', 'Tall units']) assert.ok(sc(year)[line][cat].length > 20, `${year} ${line} ${cat} special constructions`);

console.log(`Price list checks passed. 2026: ${lists[2026].rows.length} items, 2027: ${lists[2027].rows.length} items, median price change +${((median - 1) * 100).toFixed(2)}% over ${ratios.length} prices.`);
