// Offline checks for the Kitchen Expert: retrieval, citation validation and the answer loop
// (with a scripted stand-in for the model; no API key and no network needed).
//   node scripts/kx-test.mjs            asserts only
//   node scripts/kx-test.mjs --show     also prints what each sample question retrieves
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  loadKnowledge, knowledgeSummary, tokenize, searchBook, findCatalogItems, standardSizes, searchSpecial,
  describeRef, runExpert, finalize, anthropicCaller, TOOLS, SYSTEM_PROMPT, contextBlock, setClock,
} from '../netlify/lib/kx-engine.mjs';

const show = process.argv.includes('--show');
// A fixed date inside the changeover: the 2026 books are still in force, the 2027 books are loaded.
setClock(() => new Date('2026-12-12T12:00:00Z'));
const t0 = Date.now();
const k = loadKnowledge();
const loadMs = Date.now() - t0;
const sum = knowledgeSummary();
assert.ok(sum.counts.passages > 2500, 'book passages loaded');
assert.ok(sum.counts.catalog_items > 15000, 'catalogue items loaded');
assert.ok(loadMs < 8000, `knowledge loads fast enough (${loadMs} ms)`);

// tokenizer folds line names and trade phrases
assert.deepEqual(tokenize('Y-line tall units, push-to-open'), ['yline', 'tall', 'unit', 'pushtoopen']);
assert.deepEqual(tokenize('Is it possible with Pronorm?'), []);

// no list prices in the knowledge: the ten price-group columns must be gone from order lines
const priceRows = k.chunks.filter((c) => /U 30-38-30\s+\d{3}\s+\d{3}\s+\d{3}/.test(c[2])).length;
assert.equal(priceRows, 0, 'price columns stripped from order lines');
assert.ok(!JSON.stringify(k.special).includes('"price"'), 'special constructions carry no price');
// no order line keeps price columns behind its order number, in any layout of any edition
const priceTail = /[A-Z]{1,8} ?\d{1,4}(?:-\d{1,4}){1,4}\*?[ ]{2,}\d{3,5}[ ]+\d{3,5}[ ]+\d{3,5}(?:[ ]+\d{3,5})*[ ]*$/m;
assert.equal(k.chunks.filter((c) => priceTail.test(c[2])).length, 0, 'no order line ends in a run of prices');
// and real list prices from the price data are not in the book text: sample rows, look for their first three prices together
// (the price lists are not in the repository; where they have not been built this check is skipped and says so)
const priceLists = [2026, 2027].map((y) => new URL(`../data/pricebook/${y}/pricing-search.json`, import.meta.url)).filter((u) => fs.existsSync(u));
if (!priceLists.length) console.log('  (yearly price lists not present: the check that no list price is in the knowledge was skipped)');
{
  const text = ' ' + k.chunks.map((c) => c[2]).join('\n').replace(/\s+/g, ' ') + ' ';
  for (const listUrl of priceLists) {
    // every priced row of the list: its first prices, as the book prints them side by side, must not be in the text
    let tested = 0;
    const found = [];
    for (const r of JSON.parse(fs.readFileSync(listUrl, 'utf8'))) {
      const vals = Object.values(r.p || {}).filter((v) => typeof v === 'number');
      if (vals.length < 3) continue;
      tested += 1;
      if (text.includes(' ' + vals.slice(0, 4).join(' ') + ' ')) found.push(r.s);
    }
    assert.ok(tested > 10000, `price rows checked (${tested})`);
    assert.equal(found.length, 0, `list prices are not in the knowledge (found for ${found.slice(0, 5).join(', ')})`);
  }
}

// retrieval: each sample question should surface a passage containing the expected words
const samples = [
  ['150 cm wide base unit carcase supplied', 'y-line', /carcase 90 cm wide and a carcase 60 cm wide/i],
  ['carcase heights plinth height table of dimensions', 'proline', /plinth/i],
  ['increased depth carcase side', 'proline', /depth/i],
  ['tall unit for an appliance niche height', 'proline', /niche height/i],
  ['cleaning lacquer fronts care', '', /clean/i],
];
for (const [q, line, expect] of samples) {
  const hits = searchBook(q, { line });
  assert.ok(hits.length > 0, `book search returns passages for "${q}"`);
  assert.ok(hits.some((h) => expect.test(h.text)), `"${q}" finds the expected passage`);
  if (show) console.log(`\n"${q}" [${line || 'any'}]\n` + hits.slice(0, 3).map((h) => `  ${h.ref}  ${h.text.split('\n').slice(0, 2).join(' / ').slice(0, 110)}`).join('\n'));
}
assert.deepEqual(searchBook(''), []);
assert.deepEqual(searchBook('zzzqqq xxyyzz'), []);

// the 36 inch tall question: 36 in = 91.4 cm is not a standard tall width; 90 cm is, in y-line
const tallY = standardSizes({ line: 'y-line', category: 'Tall units' });
assert.equal(tallY.length, 1);
assert.ok(tallY[0].widths_cm.includes(90) && !tallY[0].widths_cm.includes(91.4));
const tall90 = findCatalogItems({ line: 'y-line', category: 'Tall units', width_cm: 90 });
assert.ok(tall90.total > 0 && tall90.items.every((i) => i.width_cm === 90 && i.line === 'y-line'));
assert.equal(findCatalogItems({ line: 'y-line', category: 'Tall units', width_cm: 91 }).total, 0);
const bySku = findCatalogItems({ sku: 'U 30-38-30' });
const u30 = bySku.items.find((i) => i.order_no === 'U 30-38-30');
assert.deepEqual(u30.listed_in, [2026, 2027]);
assert.match(u30.book, /Proline & Classicline spec book 2027/); assert.ok(Number.isInteger(u30.book_page) && u30.book_page > 0);
assert.match(describeRef(u30.ref).label, /Order no\. U 30-38-30, Proline & Classicline spec book 2027, page \d+ \(2026 book: page 153\)/);
assert.ok(findCatalogItems({ sku: 'hsp 60-214', line: 'proline' }).total > 3, 'prefix search, any case');
assert.ok(searchSpecial({ query: 'increased depth carcase side', line: 'proline' }).length > 0);
if (show) console.log('\ny-line tall widths (cm):', tallY[0].widths_cm, '\n90 cm y-line talls:', tall90.total, tall90.items.slice(0, 4).map((i) => i.order_no));

// citations: real refs resolve to a label and a deep link; made-up refs do not
const book = describeRef('B:pc25:153');
assert.match(book.label, /Proline & Classicline spec book 2026, page 153/);
assert.equal(book.url, 'storage://library-private/spec-books/Proline-Classic-Spec-Book-2026.pdf#page=153');
assert.match(describeRef('C:proline:U 30-38-30').label, /Order no\. U 30-38-30/);
assert.equal(describeRef('B:nope:1'), null);
// 2027-season documents are loaded; they have no public link, so the citation is a label with a page
const fresh = describeRef('B:new27:3');
assert.match(fresh.label, /New products 2027 .*page 3/); assert.equal(fresh.url, null); assert.equal(fresh.year, 2027);
assert.ok(sum.sources.some((x) => x.key === 'fo27' && x.year === 2027) && !sum.sources.some((x) => ['fo25', 'ld25', 'hc26'].includes(x.key)), 'one edition per document');
assert.ok(searchBook('multifunction tall unit 155 hinges', { limit: 12 }).some((h) => h.ref.startsWith('B:new27:')), 'the new-products presentation is findable');

// ── two sales years are loaded ──────────────────────────────────────────────
const key = (h) => h.ref.split(':')[1];
// the 2027 spec books are loaded and rank first; the 2026 books are still used, at most two passages per search
assert.ok(['pc27', 'yx27', 'lv27', 'pc25', 'yx25', 'lv25'].every((x) => sum.sources.some((q) => q.key === x)));
assert.equal(sum.sources.find((q) => q.key === 'pc27').applies_to, 'orders entered from 1 Jan 2027');
assert.equal(sum.sources.find((q) => q.key === 'pc25').applies_to, 'orders entered up to 31 Dec 2026');
assert.deepEqual([sum.item_list.base_year, sum.item_list.checked_against], [2026, 2027]);
for (const [q, line] of [['tall unit for an appliance niche height', 'proline'], ['carcase heights plinth height table of dimensions', 'y-line'], ['handleless channel profile', 'x-line']]) {
  const hits = searchBook(q, { line, limit: 8 });
  const books = hits.filter((h) => ['pc27', 'yx27', 'lv27', 'pc25', 'yx25', 'lv25'].includes(key(h)));
  assert.ok(books.length > 0 && key(books[0]).endsWith('27'), `"${q}": of the spec books, the 2027 edition ranks first (${books[0] && books[0].ref})`);
  assert.ok(hits.filter((h) => ['pc25', 'yx25', 'lv25'].includes(key(h))).length <= 2, 'at most two passages from the older book');
  assert.ok(hits.filter((h) => key(h).endsWith('27')).every((h) => !h.applies_to || h.applies_to === 'orders entered from 1 Jan 2027'));
}
// an item the 2027 book adds (multifunctional tall unit, 100 cm wide) and one it drops (the old wardrobe units)
const hmr = findCatalogItems({ sku: 'HMR 100-195' });
assert.ok(hmr.total > 0 && hmr.items.every((i) => String(i.listed_in) === '2027' && /New in the 2027 spec book: orderable for orders entered from 1 Jan 2027/.test(i.note)));
assert.ok(hmr.items.some((i) => i.width_cm === 100 && i.category === 'Tall units' && i.carcase_height_mm === 1952));
assert.match(describeRef(hmr.items[0].ref).label, /Order no\. HMR 100-195-\d+, Proline & Classicline spec book 2027, page \d+$/);
const gh = findCatalogItems({ sku: 'GH 30-220' });
assert.ok(gh.total > 0 && gh.items.every((i) => String(i.listed_in) === '2026' && /Not listed in the 2027 spec book: orderable only for orders entered up to 31 Dec 2026/.test(i.note)));
assert.deepEqual(gh.widths_cm_found, []); assert.deepEqual(gh.widths_cm_only_in_2026_book, [30]);
assert.match(describeRef(gh.items[0].ref).label, /spec book 2026, page \d+; not in the 2027 book$/);
// size tables come from the 2027 book and show where 2026 differs
const tallP = standardSizes({ line: 'proline', category: 'Tall units' })[0];
assert.match(tallP.book, /spec book 2027/); assert.ok(tallP.widths_cm.includes(100));
assert.ok(!tallP.in_2026_book.widths_cm.includes(100)); assert.equal(tallP.in_2026_book.applies_to, 'orders entered up to 31 Dec 2026');
assert.equal(standardSizes({ line: 'y-line', category: 'Tall units' })[0].in_2026_book, undefined, 'no 2026 row when the two years agree');
assert.match(describeRef('Z:proline:Tall units').label, /Standard widths, proline tall units \(Proline & Classicline spec book 2027\)/);
assert.match(SYSTEM_PROMPT, /the books switch on 1 January/); assert.match(SYSTEM_PROMPT, /never offer an item for an order year whose book does not list it/);
assert.match(contextBlock({}), /Today's date: 2026-12-12/);
// from 1 January the 2026 books are retired on their own: no passages, no 2026 rows, dropped items read as discontinued
setClock(() => new Date('2027-01-01T00:00:01Z'));
assert.ok(knowledgeSummary().sources.filter((q) => q.retired).map((q) => q.key).sort().join() === 'lv25,pc25,yx25');
for (const q of ['tall unit for an appliance niche height', 'wardrobe unit', 'carcase heights plinth height']) {
  assert.ok(searchBook(q, { limit: 12 }).every((h) => !['pc25', 'yx25', 'lv25'].includes(key(h))), `"${q}": no passage from a retired book`);
}
assert.match(findCatalogItems({ sku: 'GH 30-220' }).items[0].note, /Not listed in the 2027 spec book: discontinued\. Do not offer it\./);
assert.match(findCatalogItems({ sku: 'HMR 100-195' }).items[0].note, /^Added in the 2027 spec book/);
assert.equal(standardSizes({ line: 'proline', category: 'Tall units' })[0].in_2026_book, undefined);
assert.doesNotMatch(describeRef(u30.ref).label, /2026 book/);
setClock(() => new Date('2026-12-12T12:00:00Z'));
assert.equal(describeRef('C:proline:FAKE 99-99'), null);
assert.equal(describeRef('A:123'), null, 'a confirmed-answer ref needs the row it came from');
assert.equal(describeRef('garbage'), null);

// the spec book is the primary source: searched first, listed first, and it wins a conflict
assert.match(SYSTEM_PROMPT, /spec book is the primary source: search it first/);
assert.match(SYSTEM_PROMPT, /If a confirmed answer contradicts the spec book, give the book's answer/);
const mixed = new Map([['A:1', { ref: 'A:1', kind: 'confirmed', label: 'Pronorm export team' }], ['B:pc25:153', book], ['Z:y-line:Tall units', describeRef('Z:y-line:Tall units')]]);
assert.deepEqual(finalize({ answer: 'Yes.', refs: ['A:1', 'Z:y-line:Tall units', 'B:pc25:153'], grounded: true, needs_expert: false }, mixed).citations.map((c) => c.kind), ['book', 'sizes', 'confirmed']);

// finalize: sources the model names but no tool returned are dropped; a "fact" with no source is not confirmed
const seen = new Map([['B:pc25:153', book]]);
let f = finalize({ answer: 'Yes.', refs: ['B:pc25:153', 'B:pc25:999999', 'C:proline:INVENTED'], grounded: true, needs_expert: false }, seen);
assert.equal(f.citations.length, 1);
assert.equal(f.grounded, true);
f = finalize({ answer: 'Yes, definitely.', refs: ['B:made:up'], grounded: true, needs_expert: false }, seen);
assert.deepEqual([f.grounded, f.needs_expert, f.citations.length], [false, true, 0]);
f = finalize({ answer: '', refs: [], grounded: true, needs_expert: false }, seen);
assert.equal(f.needs_expert, true);

// the loop, with a scripted model: search -> size table -> final answer
const answersDb = [{ id: 'aaaaaaaa-0000-0000-0000-000000000001', question: 'Can a 30 in pantry be single door in Y-line?', answer: '75 cm from the dressing program, push-to-open or handle only.', product_lines: ['y-line'], source_label: 'Pronorm export team', confirmed_on: '2026-11-20', status: 'approved' }];
const script = [
  (m) => ({ content: [{ type: 'tool_use', id: 't1', name: 'search_confirmed_answers', input: { query: 'tall unit 36 inch y-line' } },
                      { type: 'tool_use', id: 't2', name: 'standard_sizes', input: { line: 'y-line', category: 'Tall units' } }], usage: { input_tokens: 900, output_tokens: 60 } }),
  (m) => {
    const results = m.messages[m.messages.length - 1].content;
    assert.equal(results.length, 2);
    assert.ok(results.every((r) => r.type === 'tool_result'));
    assert.match(results[1].content, /"widths_cm":\[30,45,55,60,75,90,120\]/);
    return { content: [{ type: 'tool_use', id: 't3', name: 'final_answer', input: {
      answer: 'No. 36 in is 914 mm, and the nearest standard Y-line tall widths are 900 mm (35.43 in) and 1200 mm.\n- Use a 900 mm tall.',
      refs: ['Z:y-line:Tall units', 'A:aaaaaaaa-0000-0000-0000-000000000001', 'B:fake:1'], grounded: true, needs_expert: false } }], usage: { input_tokens: 1500, output_tokens: 120 } };
  },
];
let step = 0;
const calls = [];
const result = await runExpert({
  question: 'Can I get a 36 inch tall in Y-line?', context: { line: 'y-line', role: 'dealer' },
  history: [{ question: 'What lines are handleless?', answer: 'Y-line and X-line.' }],
  callModel: async (body) => { calls.push(structuredClone(body)); return script[step++](body); },
  searchAnswers: async () => answersDb,
});
assert.equal(calls.length, 2);
assert.equal(calls[0].messages.length, 3, 'history is sent as earlier turns');
assert.match(calls[0].messages[2].content, /<context>\nToday's date: 2026-12-12\nProduct line the dealer selected: y-line/);
assert.equal(calls[0].tool_choice.type, 'auto');
assert.equal(result.grounded, true);
assert.deepEqual(result.citations.map((c) => c.kind), ['sizes', 'confirmed']);
assert.equal(result.citations[1].answer_id, answersDb[0].id);
assert.deepEqual(result.usage, { input_tokens: 2400, output_tokens: 180, model_calls: 2, tool_calls: 2 });

// a model that never finishes is cut off, forced to finish on the last allowed call, and never loops forever
let n = 0;
const stubborn = await runExpert({
  question: 'Loop?', callModel: async (body) => {
    n += 1;
    if (body.tool_choice.type === 'tool') return { content: [{ type: 'tool_use', id: `f${n}`, name: 'final_answer', input: { answer: 'I could not find this.', refs: [], grounded: false, needs_expert: true, missing: 'Whether it exists.' } }] };
    return { content: [{ type: 'tool_use', id: `s${n}`, name: 'search_book', input: { query: 'plinth' } }] };
  }, searchAnswers: async () => [],
});
assert.equal(n, 7);
assert.deepEqual([stubborn.grounded, stubborn.needs_expert, stubborn.missing], [false, true, 'Whether it exists.']);

// prose instead of a structured finish gets one nudge
let p = 0;
const prose = await runExpert({ question: 'Hi', callModel: async (body) => (p++ === 0
  ? { content: [{ type: 'text', text: 'It is outside what I can help with.' }] }
  : { content: [{ type: 'tool_use', id: 'x', name: 'final_answer', input: { answer: 'That is outside what I can help with.', refs: [], grounded: false, needs_expert: false } }] }),
  searchAnswers: async () => [] });
assert.equal(prose.answer, 'That is outside what I can help with.');
assert.equal(prose.needs_expert, false);

// a failing tool is reported to the model, not thrown
const broken = await runExpert({ question: 'x?', searchAnswers: async () => { throw new Error('db down'); }, callModel: async (body) => {
  const last = body.messages[body.messages.length - 1];
  if (Array.isArray(last.content)) { assert.match(last.content[0].content, /Tool failed: db down/); return { content: [{ type: 'tool_use', id: 'z', name: 'final_answer', input: { answer: 'Not found.', refs: [], grounded: false, needs_expert: true } }] }; }
  return { content: [{ type: 'tool_use', id: 'y', name: 'search_confirmed_answers', input: { query: 'x' } }] };
} });
assert.equal(broken.needs_expert, true);

// API caller: retries an overload, gives up on a bad request, sends the right headers
let tries = 0;
const flaky = anthropicCaller('k', { fetchImpl: async (url, init) => {
  tries += 1;
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(init.headers['x-api-key'], 'k');
  assert.equal(init.headers['anthropic-version'], '2023-06-01');
  return tries === 1 ? { ok: false, status: 529, text: async () => 'overloaded' } : { ok: true, json: async () => ({ content: [] }) };
} });
assert.deepEqual(await flaky({ model: 'm' }), { content: [] });
assert.equal(tries, 2);
let bad = 0;
await assert.rejects(anthropicCaller('k', { fetchImpl: async () => { bad += 1; return { ok: false, status: 400, text: async () => 'bad request' }; } })({}), /Anthropic API 400/);
assert.equal(bad, 1, 'a bad request is not retried');

// prompt and tool definitions are well-formed
assert.ok(SYSTEM_PROMPT.includes('Never state a price'));
assert.equal(TOOLS.length, 6);
assert.ok(TOOLS.every((t) => t.name && t.description && t.input_schema?.type === 'object'));
assert.equal(contextBlock({}), "<context>\nToday's date: 2026-12-12\n</context>\n\n", 'the date is always given: the spec books switch on 1 January');
assert.match(contextBlock({ room: { name: 'Kitchen', spec: { product_line: 'Y-line', handle: 'Handleless' } }, role: 'designer' }), /product line: Y-line[\s\S]*a dealer's designer/);

console.log(`Kitchen Expert checks passed. Knowledge: ${sum.counts.passages} passages, ${sum.counts.catalog_items} items, loaded in ${loadMs} ms.`);
