import { STANDARD_WIDTHS_BY_YEAR, SIZE_SOURCE_BY_YEAR, SIZE_YEARS } from './pronorm-standard-sizes.js';

// Design Desk core rules. Plain JS on purpose: the browser and the Netlify
// functions both import this file, so the pre-flight check a dealer sees is the
// same one the server enforces before anything goes to Kitchen Finder.

export const SPEC_FIELDS = [
  { key: 'product_line', label: 'Product line', type: 'select', required: true, options: ['ProLine', 'X-Line', 'Y-Line', 'ProLine + Y-Line', 'Other (see notes)'] },
  { key: 'catalogue_year', label: 'Price catalogue year', type: 'select', required: true, options: ['2026', '2027'] },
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
  const otherBooks = SIZE_YEARS.filter((y) => y !== book.year).map((y) => bookTallWidths(val('product_line'), y));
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
