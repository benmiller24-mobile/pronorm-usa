// The Design Desk pre-flight check takes standard tall widths from the Pronorm spec book.
//   node scripts/dd-width-test.mjs
import assert from 'node:assert/strict';
import { preflight, bookTallWidths } from '../src/lib/design-desk-core.js';
import { standardSizes } from '../netlify/lib/kx-engine.mjs';

const check = (line, instruction, handle = 'Handles', catalogue_year = '') => preflight({
  job: {}, room: { id: 'r', room_type: 'kitchen', spec: { product_line: line, handle, catalogue_year } },
  revision: { kind: 'revision', summary: '' }, items: [{ instruction, elevation: '1', position_no: '5' }], files: [], settings: { tall_widths_mm: [300, 450, 600] },
}).filter((f) => f.code === 'tall_width');

// the generated list matches the book data the Expert uses
for (const [name, key] of [['Y-Line', 'y-line'], ['X-Line', 'x-line']]) {
  // (the pre-flight check ignores tall-category items narrower than 250 mm: those are fillers and pull-outs, not cabinets)
  assert.deepEqual(bookTallWidths(name).widths, standardSizes({ line: key, category: 'Tall units' })[0].widths_cm.map((w) => Math.round(w * 10)).filter((w) => w >= 250));
}
assert.deepEqual(bookTallWidths('Y-Line').widths, [300, 450, 550, 600, 750, 900, 1200]);
assert.ok(bookTallWidths('ProLine').widths.includes(800) && !bookTallWidths('Y-Line').widths.includes(800));

// 36 in is flagged, with the book's nearest sizes; the old hand-typed setting no longer decides anything
let f = check('Y-Line', 'Make the tall pantry left of the wine fridge 36" wide', 'Handleless channel');
assert.equal(f.length, 1);
assert.match(f[0].message, /36 in wide \(914 mm\) is not a standard Y-Line tall width in the Pronorm spec book/);
assert.match(f[0].message, /Nearest standard: 900 mm \(35\.43 in\) and 1200 mm \(47\.24 in\)/);
assert.match(f[0].message, /Y-line & X-line spec book 2027/); // no year on the room: the newest book decides
assert.match(f[0].message, /vertical channel/);
// widths the book lists pass, even though Kitchen Finder's email said only 300, 450 and 600
assert.equal(check('Y-Line', 'Tall unit 900 mm wide for the ovens').length, 0);
assert.equal(check('Y-Line', 'Tall larder 750 mm').length, 0);
assert.equal(check('ProLine', 'Tall unit 800 mm wide').length, 0);
// and the same width is flagged in a line whose book does not list it
assert.equal(check('Y-Line', 'Tall unit 800 mm wide').length, 1);
assert.equal(check('X-Line', 'Pantry 1000 mm wide').length, 1);
assert.match(check('X-Line', 'Pantry 1000 mm wide')[0].message, /Nearest standard: 900 mm \(35\.43 in\) and 1200 mm/);
// X-line does have 750 and 1200 mm tall units (HX 75-..., HX 120-...): the first price list had filed them under Y-line
assert.equal(check('X-Line', 'Pantry 1200 mm wide').length, 0);
// two lines in one room: either line's widths are accepted; no line set: any line's widths are accepted
assert.equal(check('ProLine + Y-Line', 'Tall unit 800 mm wide').length, 0);
assert.equal(check('', 'Tall unit 800 mm wide').length, 0);
assert.match(check('Other (see notes)', 'Tall pantry 36 in wide')[0].message, /standard Pronorm tall width/);
// heights and non-tall units are left alone
assert.equal(check('Y-Line', 'Tall unit 2208 mm high').length, 0);
assert.equal(check('Y-Line', 'Base unit 914 mm wide').length, 0);
console.log('Design Desk width checks passed.');

// ── two sales years are loaded: the room's price catalogue year picks the book ──
assert.equal(bookTallWidths('ProLine').year, 2027);
assert.equal(bookTallWidths('ProLine', '2026').year, 2026);
assert.equal(bookTallWidths('ProLine', 'nonsense').year, 2027);
// the 2027 book adds a 1000 mm ProLine tall unit (multifunctional tall unit HMR 100); the 2026 book has none
assert.ok(bookTallWidths('ProLine', '2027').widths.includes(1000) && !bookTallWidths('ProLine', '2026').widths.includes(1000));
assert.equal(check('ProLine', 'Tall unit 1000 mm wide', 'Handles', '2027').length, 0);
// a room still set to the closed 2026 catalogue is checked against the 2026 book (1000 mm is not in it) ...
f = check('ProLine', 'Tall unit 1000 mm wide', 'Handles', '2026');
assert.equal(f.length, 1);
assert.match(f[0].message, /Proline & Classicline spec book 2026/);
// ... and is told the width is standard in the 2027 book, the one year still quoted
assert.match(f[0].message, /It is a standard width in the 2027 spec book, and this room is set to price catalogue year 2026/);
// both years agree for Y-Line tall widths
assert.deepEqual(bookTallWidths('Y-Line', '2026').widths, bookTallWidths('Y-Line', '2027').widths);
console.log('Two-year width checks passed.');
