// Offline checks of the Design Desk steps after a request is built: the closed 2026 catalogue, quote and order
// states, and the notices people receive. Run: node scripts/dd-flow-test.mjs
import assert from 'node:assert/strict';
import { PRICE_YEARS, SPEC_FIELDS, preflight, quoteState, kfUpdateEmail, deskStepEmail } from '../src/lib/design-desk-core.js';

// ── only the 2027 catalogue is quoted ──
assert.deepEqual(PRICE_YEARS, ['2027']);
assert.deepEqual(SPEC_FIELDS.find((f) => f.key === 'catalogue_year').options, ['2027']);
const spec = { product_line: 'ProLine', catalogue_year: '2027', front_main: 'Matt lacquer', handle: 'Handles', sizing_rule: 'Standard Pronorm sizes only, nearest fit', output_units: 'Metric', appliances: 'Hood, Miele DAR 1255' };
const base = (catalogue_year) => preflight({
  job: { deadline_at: new Date(Date.now() + 10 * 864e5).toISOString() },
  room: { id: 'r', room_type: 'kitchen', package_kind: 'KD', spec: { ...spec, catalogue_year } },
  revision: { kind: 'initial', rev_no: 0, cost_approved_at: new Date().toISOString(), summary: '' },
  items: [], files: [{ room_id: 'r', category: 'dealer_drawing' }], settings: { free_revisions_per_package: 1 }, lastSentSpec: null,
});
assert.equal(base('2027').filter((x) => x.level === 'error').length, 0);
const closed = base('2026').filter((x) => x.level === 'error');
assert.equal(closed.length, 1);
assert.equal(closed[0].code, 'catalogue_year_closed');
assert.match(closed[0].message, /price catalogue year is 2026.*2027 catalogue only/);

// ── quote and order states ──
const day = 864e5; const now = new Date('2026-12-12T20:00:00Z').getTime();
const q = { amount_usd: 41250, freight_usd: 1800, valid_until: '2026-12-31', based_on: [{ room: 'Kitchen', unit: 'Unit 1736', rev: '#11407.04' }, { room: 'Mudroom', unit: '', rev: null }] };
assert.equal(quoteState({ status: 'open' }, null, now).state, 'none');
assert.equal(quoteState({ status: 'quote_requested' }, null, now).state, 'requested');
assert.equal(quoteState({ status: 'quote_locked' }, q, now).state, 'locked');
assert.equal(quoteState({ status: 'quote_locked' }, { ...q, valid_until: null }, now).state, 'locked', 'no end date: the price stands');
assert.equal(quoteState({ status: 'quote_locked' }, { ...q, valid_until: '2026-12-12' }, now).state, 'locked', 'valid through its last day');
assert.equal(quoteState({ status: 'quote_locked' }, { ...q, valid_until: '2026-12-11' }, now).state, 'expired');
assert.equal(quoteState({ status: 'quote_requested' }, { ...q, valid_until: '2026-12-11' }, now).state, 'requested', 'a new quote was asked for after the old one ran out');
assert.equal(quoteState({ status: 'ordered' }, { ...q, valid_until: '2026-12-11' }, now + 30 * day).state, 'ordered', 'an order placed in time stays an order');
assert.equal(quoteState({ status: 'lost' }, q, now).state, 'lost');

// ── what Kitchen Finder did, as the dealer and Pronorm USA read it ──
const job = { id: 'j', name: 'Wheat Ridge' };
const room = { id: 'r', name: 'Kitchen', unit_label: 'Unit 1736', kf_package_no: '11407', spec: { catalogue_year: '2027' } };
const rev = { id: 'v', rev_no: 4, list_total: 40500, list_currency: 'GBP', catalogue_year: 2026, kf_notes: 'Pocket door unit replaced.' };
const items = [
  { seq: 1, elevation: '3', position_no: '7', instruction: 'Make the tall pantry 900 wide', kf_status: 'done', kf_reply: '' },
  { seq: 2, elevation: '', position_no: '', instruction: 'Matt lacquer on the peninsula', kf_status: 'cannot', kf_reply: 'Not offered in this range.' },
  { seq: 3, elevation: '1', position_no: '2', instruction: 'Move the hood', kf_status: 'question', kf_reply: 'Which wall?' },
];
let m = kfUpdateEmail({ kind: 'delivered', job, room, revision: rev, items, previous: { list_total: 34200, list_currency: 'GBP' }, settings: { price_jump_pct: 5 }, link: 'https://pronormusa.com/dealer-portal/desk/?job=j&room=r' });
assert.equal(m.subject, 'Kitchen Finder delivered #11407.04 - Unit 1736 Kitchen, Wheat Ridge');
assert.match(m.text, /Changes: 1 of 3 done, 2 need your attention:/);
assert.match(m.text, /2\. Matt lacquer on the peninsula\n\s+CANNOT: Not offered in this range\./);
assert.match(m.text, /3\. \[Elevation 1 · Pos 2\] Move the hood\n\s+QUESTION: Which wall\?/);
assert.match(m.text, /List total: GBP 40,500 \(Pronorm list price, not the dealer's price\)/);
assert.match(m.text, /Previous revision: GBP 34,200, so \+18\.4%\. CHECK THIS CHANGE/);
assert.match(m.text, /CATALOGUE YEAR: Kitchen Finder priced this from the 2026 catalogue\. The room is set to 2027\./);
assert.match(m.text, /Open the job: https:\/\/pronormusa\.com\/dealer-portal\/desk\/\?job=j&room=r$/);
m = kfUpdateEmail({ kind: 'delivered', job, room, revision: { ...rev, catalogue_year: 2027, list_total: 34900 }, items: [items[0]], previous: { list_total: 34200, list_currency: 'GBP' }, settings: { price_jump_pct: 5 } });
assert.match(m.text, /Changes: 1 of 1 done\./);
assert.match(m.text, /so \+2\.0%\.$/m, 'a small change is stated without the warning');
assert.doesNotMatch(m.text, /CATALOGUE YEAR|CHECK THIS CHANGE/);
m = kfUpdateEmail({ kind: 'delivered', job, room, revision: { ...rev, catalogue_year: 2027, list_currency: 'EUR' }, items: [], previous: { list_total: 34200, list_currency: 'GBP' } });
assert.match(m.text, /currency changed from GBP to EUR: the totals cannot be compared/);
m = kfUpdateEmail({ kind: 'question', job, room, revision: rev, item: items[2], who: 'Design Team' });
assert.equal(m.subject, 'Kitchen Finder has a question - #11407.04 - Unit 1736 Kitchen, Wheat Ridge');
assert.match(m.text, /^Design Team needs an answer before #11407\.04/);
assert.match(m.text, /QUESTION: Which wall\?/);
m = kfUpdateEmail({ kind: 'cannot', job, room, revision: rev, item: items[1] });
assert.match(m.subject, /^Kitchen Finder cannot do a change/);
m = kfUpdateEmail({ kind: 'message', job, room: null, message: 'Files are up.' });
assert.equal(m.subject, 'Message from Kitchen Finder - Wheat Ridge');
// none of these ever carries a dealer price
for (const kind of ['delivered', 'question', 'cannot', 'message']) {
  const t = kfUpdateEmail({ kind, job, room, revision: rev, items, item: items[1], message: 'x' }).text;
  assert.doesNotMatch(t, /\$|41,250|locked/i);
}

// ── steps between the dealer and Pronorm USA ──
const rooms = [{ name: 'Kitchen', unit_label: 'Unit 1736', status: 'approved' }, { name: 'Mudroom', unit_label: '', status: 'delivered' }];
let s = deskStepEmail({ kind: 'quote_requested', job, dealerName: 'Colorado Modern Kitchens', byName: 'Jill', rooms, link: 'L' });
assert.equal(s.to, 'pronorm');
assert.match(s.text, /^Jill \(Colorado Modern Kitchens\) asks for a locked quote on Wheat Ridge\.\nRooms not approved yet: Mudroom\./);
s = deskStepEmail({ kind: 'quote_locked', job, dealerName: 'Colorado Modern Kitchens', quote: q });
assert.equal(s.to, 'dealer');
assert.match(s.text, /locked your price for Wheat Ridge: \$41,250\.00, freight estimate \$1,800\.00\.\nValid until 2026-12-31\.\nBased on Unit 1736 Kitchen #11407\.04\./);
s = deskStepEmail({ kind: 'ordered', job, dealerName: 'Colorado Modern Kitchens', byName: 'Jill', quote: q });
assert.equal(s.to, 'pronorm');
assert.equal(s.subject, 'ORDER - Wheat Ridge - Colorado Modern Kitchens - $41,250.00');
assert.match(s.text, /orders Wheat Ridge at the locked price of \$41,250\.00/);
s = deskStepEmail({ kind: 'lost', job, dealerName: 'Colorado Modern Kitchens' });
assert.match(s.subject, /^Not going ahead/);
console.log('Design Desk flow checks passed.');
