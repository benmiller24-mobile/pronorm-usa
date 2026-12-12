import { STANDARD_WIDTHS_BY_YEAR, SIZE_SOURCE_BY_YEAR, SIZE_YEARS } from './pronorm-standard-sizes.js';

// Design Desk core rules. Plain JS on purpose: the browser and the Netlify
// functions both import this file, so the pre-flight check a dealer sees is the
// same one the server enforces before anything goes to Kitchen Finder.

// Price catalogue years Pronorm USA still quotes from. 2026 is closed: every room is priced from 2027.
export const PRICE_YEARS = ['2027'];

export const SPEC_FIELDS = [
  { key: 'product_line', label: 'Product line', type: 'select', required: true, options: ['ProLine', 'X-Line', 'Y-Line', 'ProLine + Y-Line', 'Other (see notes)'] },
  { key: 'catalogue_year', label: 'Price catalogue year', type: 'select', required: true, options: PRICE_YEARS },
  { key: 'front_main', label: 'Main front finish', type: 'text', required: true, placeholder: 'e.g. Walnut Light laminate' },
  { key: 'front_main_pp', label: 'Main front price point', type: 'text', placeholder: 'e.g. 1' },
  { key: 'front_accent', label: 'Accent finish', type: 'text', placeholder: 'Leave blank if one finish throughout' },
  { key: 'front_accent_where', label: 'Accent finish goes on', type: 'text', placeholder: 'e.g. peninsula front and back panel only' },
  { key: 'handle', label: 'Opening', type: 'select', required: true, options: ['Handleless channel', 'Handles', 'Push-to-open', 'Mixed (see detail)'] },
  { key: 'handle_detail', label: 'Handle detail', type: 'text', placeholder: 'e.g. Japandi pull on base units, by others' },
  { key: 'sizing_rule', label: 'Sizing rule', type: 'select', required: true, options: ['Standard Pronorm sizes only, nearest fit', 'Match my drawing exactly, flag anything non-standard'] },
  { key: 'output_units', label: 'Drawing units', type: 'select', required: true, options: ['Metric', 'Metric with imperial reference'] },
  { key: 'base_depth_mm', label: 'Base and tall depth (mm)', type: 'text', placeholder: 'e.g. 615' },
  { key: 'plinth_mm', label: 'Plinth height (mm)', type: 'text', placeholder: 'e.g. 115' },
  { key: 'plinth_finish', label: 'Plinth finish', type: 'text', placeholder: 'e.g. match base unit colour' },
  { key: 'interiors', label: 'Carcase and interior', type: 'text', placeholder: 'e.g. Stratus Gray, lowest cost' },
  { key: 'drawers', label: 'Drawer boxes and inserts', type: 'text', placeholder: 'e.g. Anthracite, plastic inserts in kitchen only' },
  { key: 'worktop', label: 'Worktop', type: 'text', placeholder: 'e.g. by others / laminate top on pantry bases' },
  { key: 'lighting', label: 'Lighting', type: 'text', placeholder: 'e.g. under-cabinet LED; 3 pantries door-activated' },
  { key: 'appliances', label: 'Appliances (one per line: type, brand, model, width)', type: 'textarea', placeholder: 'Wine fridge, Sub-Zero DEU2450W, 24 in\nHood, Miele DAR 1255, cut-out by factory' },
  { key: 'notes', label: 'Standing notes for every revision', type: 'textarea', placeholder: 'Anything Kitchen Finder should assume on every pass' },
];

export const ACTIONS = ['add', 'remove', 'replace', 'resize', 'move', 'finish', 'accessory', 'lighting', 'other'];
export const DELIVERABLES = { pricing_only: 'Pricing only, no perspectives', pricing_and_drawings: 'Pricing, plans and elevations', with_renderings: 'Pricing, drawings and renderings' };
export const ROOM_TYPES = ['kitchen', 'bath', 'laundry', 'mudroom', 'pantry', 'bar', 'closet', 'living', 'other'];

export const ALERT_LABELS = {
  price_change: 'Price changed',
  currency_change: 'Currency changed',
  catalogue_change: 'Catalogue year changed',
  third_revision: 'Third revision or later',
  new_package: 'New billable package',
  kf_cannot: 'Kitchen Finder cannot do an item',
  kf_question: 'Kitchen Finder has a question',
  quote_requested: 'Dealer asked for a locked quote',
};

export function revLabel(room, revNo) {
  const n = String(revNo).padStart(2, '0');
  return room && room.kf_package_no ? `#${room.kf_package_no}.${n}` : `Rev .${n}`;
}

export function hoursUntil(iso, now = Date.now()) {
  if (!iso) return null;
  return (new Date(iso).getTime() - now) / 36e5;
}

export function specDiff(before, after) {
  const a = before || {}, b = after || {};
  return SPEC_FIELDS.filter((f) => String(a[f.key] ?? '').trim() !== String(b[f.key] ?? '').trim()).map((f) => f.key);
}

// What a revision costs the dealer at Kitchen Finder, in KF's own units.
export function revisionCost(room, rev, settings) {
  const free = settings?.free_revisions_per_package ?? 1;
  if (rev.kind === 'initial') return { billable: true, unit: `1 ${room.package_kind} design credit`, why: 'New room package' };
  if (rev.kind === 'new_package' || rev.layout_changed) return { billable: true, unit: `1 ${room.package_kind} design credit`, why: 'Layout changed, so Kitchen Finder treats this as a new package' };
  const priorPaidOrFree = rev.rev_no; // .01 is the first revision of the package
  if (priorPaidOrFree <= free) return { billable: false, unit: 'Included', why: `Revision ${priorPaidOrFree} of ${free} included with the package` };
  return { billable: true, unit: '1 revision credit', why: `Past the ${free} included revision${free === 1 ? '' : 's'}` };
}

/** The spec book year to check against: the room's price catalogue year when that book is loaded, else the newest book. */
export function bookYear(catalogueYear) {
  const y = parseInt(catalogueYear, 10);
  return SIZE_YEARS.includes(y) ? y : SIZE_YEARS[SIZE_YEARS.length - 1];
}

/**
 * Standard tall-unit widths (mm) from the spec book for the room's product line; all lines when it is not set.
 * `catalogueYear` picks the book (the room's price catalogue year); the newest loaded book when it is not set.
 */
export function bookTallWidths(productLine, catalogueYear) {
  const year = bookYear(catalogueYear);
  const STANDARD_WIDTHS_MM = STANDARD_WIDTHS_BY_YEAR[String(year)] || {};
  const SIZE_SOURCE = SIZE_SOURCE_BY_YEAR[String(year)] || {};
  const p = String(productLine || '').toLowerCase().replace(/[\s-]+/g, '');
  let lines = [];
  if (p.includes('proline')) lines.push('proline');
  if (p.includes('yline')) lines.push('y-line');
  if (p.includes('xline')) lines.push('x-line');
  const known = lines.length > 0;
  if (!known) lines = ['proline', 'y-line', 'x-line'];
  const set = new Set();
  for (const l of lines) for (const cat of ['Tall units', 'Tall shelf units']) for (const w of STANDARD_WIDTHS_MM[l]?.[cat] || []) set.add(w);
  const names = { proline: 'ProLine', 'y-line': 'Y-Line', 'x-line': 'X-Line' };
  return {
    widths: [...set].filter((w) => w >= 250).sort((a, b) => a - b),
    label: known ? lines.map((l) => names[l]).join(' or ') : 'Pronorm',
    source: [...new Set(lines.map((l) => SIZE_SOURCE[l]).filter(Boolean))].join('; '),
    year,
  };
}

const TALL_WORDS = /\b(tall|pantry|pantries|larder|highboard|full[- ]height)\b/i;
const INCH = /(\d+(?:\.\d+)?)\s*(?:"|”|''|in\b|inch(?:es)?\b)/gi;
const MM = /(\d{3,4})\s*mm\b/gi;

function widthFindings(text, tallWidths) {
  const out = [];
  if (!text || !tallWidths?.length) return out;
  for (const sentence of String(text).split(/(?<=[.;\n])/)) {
    if (!TALL_WORDS.test(sentence)) continue;
    const sizes = [];
    for (const m of sentence.matchAll(INCH)) sizes.push({ raw: `${m[1]} in`, mm: Math.round(parseFloat(m[1]) * 25.4) });
    for (const m of sentence.matchAll(MM)) sizes.push({ raw: `${m[1]} mm`, mm: parseInt(m[1], 10) });
    for (const s of sizes) {
      if (s.mm < 250 || s.mm > 1300) continue; // heights and room sizes are not unit widths
      if (!tallWidths.some((w) => Math.abs(w - s.mm) <= 6)) out.push(s);
    }
  }
  return out;
}

/**
 * @returns {{level:'error'|'warning'|'info', code:string, message:string}[]}
 */
export function preflight({ job, room, revision, items, files, settings, lastSentSpec, now = Date.now() }) {
  const out = [];
  const spec = room.spec || {};
  const add = (level, code, message) => out.push({ level, code, message });
  const val = (k) => String(spec[k] ?? '').trim();

  for (const f of SPEC_FIELDS) if (f.required && !val(f.key)) add('error', `spec_${f.key}`, `Spec sheet: "${f.label}" is not set.`);
  if (val('catalogue_year') && !PRICE_YEARS.includes(val('catalogue_year'))) {
    add('error', 'catalogue_year_closed', `Spec sheet: the price catalogue year is ${val('catalogue_year')}. Pronorm USA prices from the ${PRICE_YEARS.join(' or ')} catalogue only: change it before sending.`);
  }
  if (val('front_accent') && !val('front_accent_where')) add('error', 'accent_where', `Spec sheet: say exactly where "${val('front_accent')}" goes. Everything else is drawn in "${val('front_main') || 'the main finish'}".`);
  if (val('handle').startsWith('Mixed') && !val('handle_detail')) add('error', 'handle_detail', 'Spec sheet: opening is "Mixed", so describe which units get which.');

  const roomFiles = (files || []).filter((f) => !f.room_id || f.room_id === room.id);
  if (revision.kind === 'initial' && !roomFiles.some((f) => f.category === 'dealer_drawing')) add('error', 'no_drawing', 'Upload a plan or elevation for this room before the first request.');

  if (revision.kind !== 'initial') {
    if (!items.length) add('error', 'no_items', 'Add at least one change item. A revision with no itemized changes is how requests get misread.');
    items.forEach((it, i) => {
      const located = (String(it.elevation || '').trim() && String(it.position_no || '').trim()) || it.markup_file_id;
      if (!located) add('error', `item_${i + 1}_where`, `Change ${i + 1}: give the elevation and position number from Kitchen Finder's drawing, or attach a marked-up drawing.`);
    });
  }

  // Standard widths come from the Pronorm spec book (generated file), never from a hand-typed list.
  const book = bookTallWidths(val('product_line'), val('catalogue_year'));
  // a width that is standard only in another year's book is worth a hint only while that year is still quoted
  const otherBooks = SIZE_YEARS.filter((y) => y !== book.year && PRICE_YEARS.includes(String(y))).map((y) => bookTallWidths(val('product_line'), y));
  const texts = [...items.map((it, i) => ({ where: `Change ${i + 1}`, text: it.instruction })), { where: 'Spec notes', text: val('notes') }, { where: 'Summary', text: revision.summary }];
  for (const t of texts) {
    for (const s of widthFindings(t.text, book.widths)) {
      const handleless = val('handle') === 'Handleless channel';
      const below = [...book.widths].reverse().find((w) => w < s.mm);
      const above = book.widths.find((w) => w > s.mm);
      const nearest = [below, above].filter(Boolean).map((w) => `${w} mm (${(w / 25.4).toFixed(2)} in)`).join(' and ');
      const elsewhere = otherBooks.filter((o) => o.widths.includes(s.mm)).map((o) => o.year);
      add('warning', 'tall_width', `${t.where}: a tall unit ${s.raw} wide (${s.mm} mm) is not a standard ${book.label} tall width in the Pronorm spec book.`
        + (elsewhere.length ? ` It is a standard width in the ${elsewhere.join(' and ')} spec book, and this room is set to price catalogue year ${book.year}: check which year the order will be entered in.` : '')
        + (nearest ? ` Nearest standard: ${nearest}.` : '')
        + ` Book widths: ${book.widths.join(', ')} mm (${book.source}). Not every tall unit comes in every width, so check the exact unit with the Kitchen Expert.`
        + (handleless ? ' With a handleless channel the nearest build is two narrower units with a vertical channel between them, or one wider opening on handles or push-to-open.' : ' Expect the nearest standard size, or a priced special.'));
    }
  }

  const appliances = val('appliances').split('\n').map((l) => l.trim()).filter(Boolean);
  if (room.room_type === 'kitchen' && !appliances.length) add('warning', 'no_appliances', 'No appliances listed. Kitchen Finder will guess sizes for anything shown on the drawing.');
  const hasModel = (line) => line.split(/[\s,]+/).some((t) => t.length >= 4 && /[A-Za-z]/.test(t) && /\d/.test(t)) || /\b[A-Z]{1,4}[- ]\d{3,}/.test(line);
  appliances.forEach((line) => { if (!hasModel(line)) add('warning', 'appliance_model', `Appliance "${line}" has no model number.`); });

  const h = hoursUntil(job.deadline_at, now);
  if (h === null) add('warning', 'no_deadline', 'No client deadline on the job. Set one so Kitchen Finder can prioritise.');
  else if (h < 0) add('warning', 'deadline_past', 'The client deadline on this job has passed.');
  else if (h < 48) add('warning', 'deadline_48h', `The client deadline is in ${Math.max(1, Math.round(h))} hours.`);

  if (lastSentSpec) {
    const changed = specDiff(lastSentSpec, spec);
    if (changed.length) add('info', 'spec_changed', `Spec sheet changed since the last request: ${changed.map((k) => SPEC_FIELDS.find((f) => f.key === k)?.label || k).join(', ')}. These are flagged in the brief.`);
  }
  if (revision.rev_no >= 3) add('warning', 'third_revision', `This is revision .${String(revision.rev_no).padStart(2, '0')}. Pronorm USA is alerted from the third revision on.`);

  const cost = revisionCost(room, revision, settings);
  if (cost.billable && !revision.cost_approved_at) add('error', 'cost_approval', `Approve the Kitchen Finder cost first: ${cost.unit}. ${cost.why}.`);
  return out;
}

export function buildBrief({ job, dealerName, requesterName, room, revision, items, files, lastSentSpec, link }) {
  const spec = room.spec || {};
  const changed = new Set(lastSentSpec ? specDiff(lastSentSpec, spec) : []);
  const L = [];
  L.push('PRONORM USA DESIGN DESK');
  L.push(revision.kind === 'initial' ? 'NEW DESIGN REQUEST' : revision.kind === 'new_package' ? 'NEW PACKAGE (LAYOUT CHANGED)' : 'REVISION REQUEST');
  L.push('');
  L.push(`Job: ${job.name}${job.kf_reference ? ` (${job.kf_reference})` : ''}`);
  L.push(`Dealer: ${dealerName}${requesterName ? `, requested by ${requesterName}` : ''}`);
  L.push(`Room: ${room.unit_label ? room.unit_label + ' / ' : ''}${room.name} [${room.package_kind}]`);
  L.push(`Requesting: ${revLabel(room, revision.rev_no)}`);
  L.push(`Deliver: ${DELIVERABLES[revision.deliverables] || revision.deliverables}`);
  if (job.deadline_at) L.push(`Client deadline: ${new Date(job.deadline_at).toUTCString()}${job.deadline_note ? ` (${job.deadline_note})` : ''}`);
  if (revision.summary && revision.summary.trim()) { L.push(''); L.push(`Summary: ${revision.summary.trim()}`); }
  L.push('');
  L.push(`SPEC SHEET v${room.spec_version}${changed.size ? '   (* = changed since the last request)' : ''}`);
  for (const f of SPEC_FIELDS) {
    const v = String(spec[f.key] ?? '').trim();
    if (!v) continue;
    L.push(`${changed.has(f.key) ? '* ' : '  '}${f.label}: ${v.replace(/\n/g, '\n      ')}`);
  }
  if (revision.kind !== 'initial') {
    L.push('');
    L.push(`CHANGES (${items.length}) — please answer each one: done, cannot, or question`);
    items.forEach((it, i) => {
      const where = [it.elevation && `Elevation ${it.elevation}`, it.position_no && `Pos ${it.position_no}`].filter(Boolean).join(' · ') || 'see attached markup';
      const markup = it.markup_file_id ? (files || []).find((f) => f.id === it.markup_file_id) : null;
      L.push(`${i + 1}. [${where}] ${String(it.action || 'other').toUpperCase()}: ${it.instruction.trim()}${markup ? `  (markup: ${markup.file_name})` : ''}`);
    });
  }
  const roomFiles = (files || []).filter((f) => (!f.room_id || f.room_id === room.id) && f.uploaded_by_role !== 'kf');
  if (roomFiles.length) { L.push(''); L.push('FILES FROM THE DEALER'); roomFiles.forEach((f) => L.push(`  - ${f.file_name} (${f.category.replace(/_/g, ' ')})`)); }
  L.push('');
  if (link) { L.push('Open the job, download files, answer each item and upload your package here:'); L.push(link); L.push(''); }
  L.push('Replying to this email still works. Answers given at the link reach the dealer and Pronorm USA at the same time.');
  return L.join('\n');
}

/* ── After Kitchen Finder delivers: quote and order ── */

/**
 * Where a job stands between quote and order, for the person looking at it.
 *   state: 'none' | 'requested' | 'locked' | 'expired' | 'ordered' | 'lost' | 'archived'
 * A locked quote counts as expired from the day after its "valid until" date.
 */
export function quoteState(job, quote, now = Date.now()) {
  const status = job?.status || 'open';
  if (status === 'ordered' || status === 'lost' || status === 'archived') return { state: status, quote: quote || null };
  if (status === 'quote_requested') return { state: 'requested', quote: quote || null };
  if (!quote) return { state: 'none', quote: null };
  if (quote.valid_until) {
    const end = new Date(`${String(quote.valid_until).slice(0, 10)}T23:59:59`).getTime();
    if (Number.isFinite(end) && end < now) return { state: 'expired', quote };
  }
  return { state: 'locked', quote };
}

const usd = (n) => (n == null || n === '' ? '' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const roomName = (room) => (room ? `${room.unit_label ? room.unit_label + ' ' : ''}${room.name}` : '');

/**
 * The email that tells the dealer and Pronorm USA what Kitchen Finder just did at its link.
 * kind: 'delivered' | 'question' | 'cannot' | 'message'. Returns { subject, text }.
 * It never carries the dealer's price or a locked quote: Kitchen Finder's totals are Pronorm list prices.
 */
export function kfUpdateEmail({ kind, job, room, revision, items = [], previous = null, item = null, message = '', who = 'Kitchen Finder', settings = null, link = '' }) {
  const rev = revision ? revLabel(room, revision.rev_no) : '';
  const where = [roomName(room), job?.name].filter(Boolean).join(', ');
  const L = [];
  let subject;
  const itemLine = (it) => {
    const at = [it.elevation && `Elevation ${it.elevation}`, it.position_no && `Pos ${it.position_no}`].filter(Boolean).join(' · ');
    return `  ${it.seq}. ${at ? `[${at}] ` : ''}${String(it.instruction || '').trim()}\n     ${String(it.kf_status || '').toUpperCase()}${it.kf_reply ? `: ${String(it.kf_reply).trim()}` : ''}`;
  };
  if (kind === 'delivered') {
    const done = items.filter((i) => i.kf_status === 'done').length;
    const open = items.filter((i) => i.kf_status === 'cannot' || i.kf_status === 'question');
    subject = `Kitchen Finder delivered ${rev} - ${where}`;
    L.push(`${who} delivered ${rev} for ${where}.`);
    if (items.length) {
      L.push('');
      L.push(`Changes: ${done} of ${items.length} done${open.length ? `, ${open.length} need your attention:` : '.'}`);
      open.forEach((it) => L.push(itemLine(it)));
    }
    if (revision.list_total != null && revision.list_total !== '') {
      L.push('');
      L.push(`List total: ${revision.list_currency || ''} ${Number(revision.list_total).toLocaleString('en-US')} (Pronorm list price, not the dealer's price).`);
      if (previous && previous.list_total && previous.list_currency === revision.list_currency) {
        const pct = ((Number(revision.list_total) - Number(previous.list_total)) / Number(previous.list_total)) * 100;
        const jump = settings?.price_jump_pct ?? 5;
        L.push(`Previous revision: ${previous.list_currency} ${Number(previous.list_total).toLocaleString('en-US')}, so ${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%.${Math.abs(pct) >= jump ? ' CHECK THIS CHANGE before it reaches the client.' : ''}`);
      } else if (previous && previous.list_total && previous.list_currency !== revision.list_currency) {
        L.push(`The currency changed from ${previous.list_currency} to ${revision.list_currency}: the totals cannot be compared.`);
      }
    }
    const wanted = String(room?.spec?.catalogue_year || '').trim();
    if (revision.catalogue_year && wanted && String(revision.catalogue_year) !== wanted) {
      L.push('');
      L.push(`CATALOGUE YEAR: Kitchen Finder priced this from the ${revision.catalogue_year} catalogue. The room is set to ${wanted}. Ask for it to be re-priced before using the total.`);
    }
    if (revision.kf_notes && String(revision.kf_notes).trim()) { L.push(''); L.push(`Kitchen Finder's notes: ${String(revision.kf_notes).trim()}`); }
    L.push('');
    L.push('Next: open the job, check each change against the drawings, then approve the room or start a revision.');
  } else if (kind === 'question' || kind === 'cannot') {
    subject = kind === 'question' ? `Kitchen Finder has a question - ${rev} - ${where}` : `Kitchen Finder cannot do a change - ${rev} - ${where}`;
    L.push(kind === 'question' ? `${who} needs an answer before ${rev} for ${where} can be finished:` : `${who} cannot do one of the changes in ${rev} for ${where}:`);
    L.push('');
    if (item) L.push(itemLine(item));
    L.push('');
    L.push(kind === 'question' ? 'Next: answer in the job thread. Work on this item waits for you.' : 'Next: decide whether to drop the change or ask for it another way, and say so in the job thread.');
  } else {
    subject = `Message from Kitchen Finder - ${where}`;
    L.push(`${who} wrote about ${where}:`);
    L.push('');
    L.push(String(message || '').trim());
  }
  if (link) { L.push(''); L.push(`Open the job: ${link}`); }
  return { subject: subject.slice(0, 180), text: L.join('\n') };
}

/**
 * The email for a step between the dealer and Pronorm USA.
 * kind: 'quote_requested' | 'quote_locked' | 'ordered' | 'lost'. Returns { subject, text, to: 'pronorm' | 'dealer' }.
 */
export function deskStepEmail({ kind, job, dealerName = '', byName = '', quote = null, rooms = [], link = '' }) {
  const L = [];
  const by = byName ? `${byName} (${dealerName})` : dealerName || 'The dealer';
  const basis = (quote?.based_on || []).filter((x) => x.rev).map((x) => `${x.unit ? x.unit + ' ' : ''}${x.room} ${x.rev}`).join(', ');
  let subject; let to = 'pronorm';
  if (kind === 'quote_requested') {
    subject = `Locked quote requested - ${job.name} - ${dealerName}`;
    L.push(`${by} asks for a locked quote on ${job.name}.`);
    const waiting = rooms.filter((r) => r.status !== 'approved').map(roomName);
    L.push(waiting.length ? `Rooms not approved yet: ${waiting.join(', ')}.` : `All ${rooms.length} room${rooms.length === 1 ? ' is' : 's are'} approved.`);
    L.push('');
    L.push('Next: open the job and lock the dealer price.');
  } else if (kind === 'quote_locked') {
    to = 'dealer';
    subject = `Your price is locked - ${job.name}`;
    L.push(`Pronorm USA locked your price for ${job.name}: ${usd(quote?.amount_usd)}${quote?.freight_usd != null ? `, freight estimate ${usd(quote.freight_usd)}` : ''}.`);
    if (quote?.valid_until) L.push(`Valid until ${String(quote.valid_until).slice(0, 10)}.`);
    if (basis) L.push(`Based on ${basis}.`);
    if (quote?.notes) L.push(String(quote.notes).trim());
    L.push('');
    L.push('Next: open the job and choose "Order at this price", or tell us what should change.');
  } else if (kind === 'ordered') {
    subject = `ORDER - ${job.name} - ${dealerName} - ${usd(quote?.amount_usd)}`;
    L.push(`${by} orders ${job.name} at the locked price of ${usd(quote?.amount_usd)}${quote?.freight_usd != null ? ` (freight estimate ${usd(quote.freight_usd)})` : ''}.`);
    if (basis) L.push(`Based on ${basis}.`);
    L.push('');
    L.push('Next: enter the order with Pronorm from exactly these revisions, then create it under Orders in the portal.');
  } else {
    subject = `Not going ahead - ${job.name} - ${dealerName}`;
    L.push(`${by} is not going ahead with ${job.name}.`);
  }
  if (link) { L.push(''); L.push(`Open the job: ${link}`); }
  return { subject: subject.slice(0, 180), text: L.join('\n'), to };
}
