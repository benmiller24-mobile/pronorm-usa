#!/usr/bin/env python3
"""Build the portal's price and item list for one sales year from that year's Pronorm spec books.

    python3 scripts/build-pricebook.py --year 2027 --books /folder/with/the/pdfs [--previous 2026]

THE OUTPUT HOLDS PRONORM'S LIST PRICES AND IS NOT COMMITTED: this repository is public. data/pricebook/ and
reports/ are in .gitignore. Keep the lists where only Pronorm USA can read them.

Writes reports/pricebook-<year>.json (counts, and every row a person should look at before the list is used) and data/pricebook/<year>/:
    pricing-catalog.json        line -> category -> carcase height -> items   (what the pricing tool browses)
    pricing-search.json         the same items as one flat list                (what the pricing tool searches)
    special-constructions.json  surcharges for factory modifications
    proline-catalog-summary.json

Prices are read by position on the page (scripts/pricebook_reader.py): a price belongs to the column
it is printed under, so rows that skip price groups keep the right group for every price.

Not taken from the book, carried over by order number from the list that shipped before
(data/pricebook/shipped/pricing-catalog.json): the diagram image of an item and its place in the browse order.
With --previous the new list is compared with that year's list (built by this same script) and the
report shows what was added, dropped and repriced.

Classicline pages (marker "C" alone) are left out: the portal sells ProLine, Y-Line, X-Line and Living.

Requires: pymupdf.
"""
import argparse
import collections
import json
import os
import re
import statistics
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pricebook_reader as reader  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# The first list the portal shipped: diagram images and browse order are carried from it. It holds prices, so it
# is kept with the yearly lists outside the repository (it used to be served from public/data/).
SHIPPED = os.path.join(ROOT, 'data', 'pricebook', 'shipped')
DATA = os.path.join(ROOT, 'data', 'pricebook')     # yearly lists built here; not committed

BOOKS = {
    2026: {'pc': 'Proline-Classic-Catalog-2025.pdf', 'yx': 'Y-line-X-line-Catalog-2025.pdf', 'lv': 'Living-Catalog-2025.pdf'},
    2027: {'pc': 'Proline-Classic-Spec-Book-2027.pdf', 'yx': 'Y-line-X-line-Spec-Book-2027.pdf', 'lv': 'Living-Spec-Book-2027.pdf'},
}
# Section titles -> categories, in the order the first price list used. First match wins.
# First match in the page title wins. 'Top-mounted units' stands before 'Handle': their pages are titled
# "Top-mounted units / vertical handle configuration" and are units, not handles.
CATS = ['Base units', 'Wall units', 'Tall units', 'Wall shelf units', 'Countertop units', 'Top-mounted units', 'Tall shelf units', 'Sliding door',
        'Utility room', 'Wardrobe', 'Dressing room', 'Single parts', 'Front material', 'Panel', 'Processing possibilities',
        'Worktop', 'Bridging panels', 'Merchandise', 'Spare parts', 'Fronts', 'Wall recess', 'Living sets', 'Accessories',
        'Extractor hoods', 'Handle', 'Plinth', 'Lighting', 'Cornice', 'Shelves', 'Shelf', 'C-Profiles', 'Filler']
CAT_NAMES = {'Panel': 'Panels', 'Worktop': 'Worktops', 'Wall recess': 'Wall recess panels', 'Handle': 'Handles', 'Plinth': 'Plinths',
             'Shelf': 'Shelves', 'Filler': 'Filler panels', 'Front material': 'Front material', 'Wardrobe': 'Wardrobe'}
SC_TITLE = 'Special constructions'
UNIT_CATS = ('Base units', 'Wall units', 'Tall units', 'Tall shelf units', 'Countertop units', 'Top-mounted units', 'Wardrobe', 'Sliding door',
             'Utility room', 'Wall shelf units', 'Dressing room')
PG_ORDER = ['N', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']


def lines_for(row):
    """Product lines a row belongs to, from its book and the marker in the page title (P, P+, C, Y, Y+, X, X+)."""
    book = row['book']
    marker = {m[0] for m in row['marker'].split() if m[0] in 'PCYX'}
    if book == 'lv':
        return ['living']
    if book == 'pc':
        return [] if marker == {'C'} else ['proline']
    if marker == {'X'}:
        return ['x-line']
    if marker == {'Y'}:
        return ['y-line']
    if marker == {'Y', 'X'}:
        # a unit page printed for both lines: the order number says which line a row is (HPY ... / HPX ...)
        prefix = re.match(r'[A-Z]+', row['sku'])
        last = prefix.group(0)[-1] if prefix else ''
        if last == 'X':
            return ['x-line']
        if last == 'Y':
            return ['y-line']
    return ['y-line', 'x-line']  # parts and accessories on shared or unmarked pages belong to both lines


def category_of(row):
    low = row['title'].lower()
    for c in CATS:
        if c.lower() in low:
            return CAT_NAMES.get(c, c)
    return 'Other'


def width_of(text):
    if text is None:
        return None
    if ',' in text:
        return float(text.replace(',', '.'))
    return int(text)


def ordered(prices):
    key = lambda k: (0, PG_ORDER.index(k)) if k in PG_ORDER else (1, 0)
    if all(k in PG_ORDER for k in prices):
        return {k: prices[k] for k in sorted(prices, key=key)}
    return dict(prices)  # material columns stay in the order the page prints them


def read_books(year, folder):
    rows = []
    for tag, name in BOOKS[year].items():
        path = os.path.join(folder, name)
        if not os.path.exists(path):
            sys.exit(f'Missing {path}')
        got, stats = reader.parse_book(path, tag)
        print(f'  {name}: {dict(stats)}')
        rows.extend(got)
    return rows


def build_items(rows, carry):
    """Order rows -> items keyed (line, order number). Returns (items, special rows, notes for the report)."""
    items, special, dup_conflicts, classic = {}, [], [], 0
    # Surcharge codes such as MP-K are printed on many unit pages with a different price on each: the price
    # belongs to the unit, not to the code, so they are not items of their own.
    seen_prices = collections.defaultdict(set)
    for r in rows:
        for line in lines_for(r):
            seen_prices[(line, r['sku'])].add(json.dumps(r['p'], sort_keys=True))
    contextual = {k for k, v in seen_prices.items() if len(v) > 1 and k[1].startswith('MP-')}
    # A boxed C beside the first row of a block means "Only available in classicline" (the books' own legend):
    # the whole block is left out, like the pages marked C.
    classic_blocks = {r['gid'] for r in rows if 'C' in r.get('flags', [])}
    for r in rows:
        lines = lines_for(r)
        if not lines or r['gid'] in classic_blocks:
            classic += 1
            continue
        if r['title'].startswith(SC_TITLE):
            special.append(r)
            continue
        for line in lines:
            key = (line, r['sku'])
            if key in contextual:
                continue
            cat = category_of(r)
            desc = r['d']
            if r['note']:
                desc = f"{desc}. {r['note']}" if desc else r['note']
            item = {'s': r['sku'], 'd': re.sub(r'\s+', ' ', desc).strip()[:300], 'w': width_of(r['w']), 'dr': r['dr'],
                    'pt': 'material' if r['pt'] == 'material' else 'price_group', 'p': ordered(r['p']), 'pg': r['pg'],
                    't': (r.get('sub') or r['title'])[:80], 'r': r.get('rem', ''), 'b': r.get('blk', ''),
                    '_cat': cat, '_h': str(r['h']) if r['h'] and cat in UNIT_CATS else '0', '_y': r['y'], '_book': r['book']}
            old = items.get(key)
            if old:
                if old['p'] != item['p'] and len(dup_conflicts) < 400:
                    dup_conflicts.append({'line': line, 's': r['sku'], 'kept_page': old['pg'], 'kept': old['p'], 'other_page': r['pg'], 'other': item['p']})
                continue
            c = carry.get(key)
            if c:
                if c.get('img'):
                    item['img'] = c['img']
                if isinstance(c.get('seq'), int) and c['seq'] != 99999:
                    item['seq'] = c['seq']
            items[key] = item
    return items, special, dup_conflicts, classic, sorted({k[1] for k in contextual})


def carry_from_previous_list():
    """Diagram image and browse position by (line, order number), from the list that shipped before."""
    path = os.path.join(SHIPPED, 'pricing-catalog.json')
    out = {}
    if not os.path.exists(path):
        return out
    for line, cats in json.load(open(path)).items():
        for groups in cats.values():
            for rows in groups.values():
                for r in rows:
                    if r.get('img') or (isinstance(r.get('seq'), int) and r['seq'] != 99999):
                        out.setdefault((line, r['s']), {'img': r.get('img'), 'seq': r.get('seq')})
    return out


def nest(items):
    """line -> category -> height -> rows, each level in book order."""
    catalog = {}
    order = sorted(items.items(), key=lambda kv: (kv[1]['_book'], kv[1]['pg'], kv[1]['_y']))
    n = 0
    for (line, sku), it in order:
        n += 1
        row = {k: v for k, v in it.items() if not k.startswith('_')}
        row.setdefault('seq', 100000 + n)  # items without a carried position follow in book order
        catalog.setdefault(line, {}).setdefault(it['_cat'], {}).setdefault(it['_h'], []).append(row)
    lines = ['proline', 'x-line', 'y-line', 'living']
    return {l: catalog[l] for l in lines if l in catalog}


def flat(catalog):
    out = []
    for line, cats in catalog.items():
        for cat, groups in cats.items():
            for h, rows in groups.items():
                for r in rows:
                    e = {'s': r['s'], 'd': r['d'], 'w': r['w'], 'pl': line, 'cat': cat, 'ch': int(h) if h != '0' else '', 'pt': r['pt'], 'p': r['p'], 'dr': r['dr'] or '', 'pg': r['pg']}
                    if r.get('img'):
                        e['img'] = r['img']
                    if r.get('chk'):
                        e['chk'] = r['chk']
                    if r.get('t'):
                        e['t'] = r['t']
                    if r.get('r'):
                        e['r'] = r['r']
                    if r.get('b'):
                        e['b'] = r['b']
                    out.append(e)
    return out


def build_special(special_rows, year_note):
    """Reprice the special constructions the portal already lists; report the ones it cannot find."""
    path = os.path.join(SHIPPED, 'special-constructions.json')
    old = json.load(open(path)) if os.path.exists(path) else {}
    by = collections.defaultdict(list)
    for r in special_rows:
        for line in lines_for(r):
            if 'N' in r['p']:
                by[(line, r['sku'].replace(' ', ''))].append(r)
    out, missing, conflicts, used = {}, [], [], set()
    for line, cats in old.items():
        for cat, entries in cats.items():
            for e in entries:
                found = by.get((line, e['sku'].replace(' ', '')))
                if not found:
                    missing.append({'line': line, 'category': cat, 'sku': e['sku'], 'old_price': e.get('price')})
                    continue
                prices = sorted({r['p']['N'] for r in found})
                if len(prices) > 1:
                    conflicts.append({'line': line, 'sku': e['sku'], 'prices': prices, 'pages': [r['pg'] for r in found]})
                used.add((line, e['sku'].replace(' ', '')))
                out.setdefault(line, {}).setdefault(cat, []).append({**e, 'price': found[0]['p']['N'], 'pg': found[0]['pg']})
    new_codes = sorted({f'{l}: {s}' for (l, s) in by if (l, s) not in used})
    return out, {'repriced': sum(len(v) for c in out.values() for v in c.values()), 'not_found_in_book': missing,
                 'printed_with_two_prices': conflicts, 'codes_in_book_not_in_portal_list': len(new_codes), 'examples_of_those': new_codes[:25]}


def summary(catalog, line='proline'):
    cats = {}
    for cat in ('Base units', 'Wall units', 'Tall units', 'Countertop units', 'Tall shelf units', 'Wardrobe'):
        rows = [r for g in catalog.get(line, {}).get(cat, {}).items() for r in g[1]]
        if not rows:
            continue
        heights = sorted({int(h) for h in catalog[line][cat] if h != '0'})
        prefixes = collections.defaultdict(list)
        for r in rows:
            prefixes[r['s'].rsplit(' ', 1)[0]].append(r)
        cats[cat] = {
            'orderableItems': len(rows),
            'widths_cm': sorted({r['w'] for r in rows if isinstance(r['w'], int)}),
            'carcase_heights_mm': heights,
            'doorOrientations': sorted({r['dr'] for r in rows if r['dr']}),
            'skuPrefixes': {p: {'count': len(v), 'widths_cm': sorted({r['w'] for r in v if isinstance(r['w'], int)}),
                                'sampleSKUs': [r['s'] for r in v[:2]], 'description': (v[0]['d'] or '')[:120]}
                            for p, v in sorted(prefixes.items(), key=lambda kv: -len(kv[1]))},
        }
    return {'productLine': line, 'dimensionUnit': 'cm',
            'note': 'All dimensions in centimeters unless marked mm. Order number format: PREFIX WIDTH-HEIGHT-VARIANT. Example: U 60-76-01 = base unit, 60 cm wide, height code 76, variant 01.',
            'categories': cats}


def compare(items, prev_path):
    """What changed against the previous year's list (built by this script)."""
    prev = {(e['pl'], e['s']): e for e in json.load(open(prev_path))}
    now = {k: v for k, v in items.items()}
    added = [k for k in now if k not in prev]
    dropped = [k for k in prev if k not in now]
    ratios, moved, heading, columns = [], [], [], []
    for k, it in now.items():
        old = prev.get(k)
        if not old:
            continue
        if set(it['p']) != set(old['p']):
            entry = {'line': k[0], 's': k[1], 'page': it['pg'], 'previous': old['p'], 'now': it['p']}
            if it['pt'] != old['pt']:
                heading.append(entry)
                it['chk'] = f"The {it['pt'].replace('_', ' ')} heading over this row is new: the previous book printed these columns as {old['pt'].replace('_', ' ')} columns. Confirm with Pronorm before quoting."
            elif len(it['p']) != len(old['p']):
                columns.append(entry)
            continue
        for col, v in it['p'].items():
            o = old['p'][col]
            if o:
                q = v / o
                ratios.append(q)
                if not 0.97 <= q <= 1.12:
                    moved.append({'line': k[0], 's': k[1], 'column': col, 'previous': o, 'now': v, 'change_pct': round((q - 1) * 100, 1), 'page': it['pg']})
    qs = sorted(ratios)
    stats = {}
    if qs:
        n = len(qs)
        stats = {'prices_compared': n, 'median_change_pct': round((statistics.median(qs) - 1) * 100, 2),
                 'share_between_3_and_4_8_pct': round(100 * sum(1 for q in qs if 1.03 <= q <= 1.048) / n, 2),
                 'unchanged': sum(1 for q in qs if q == 1), 'lower': sum(1 for q in qs if q < 1)}
    by_line = lambda keys: dict(collections.Counter(k[0] for k in keys))
    moved.sort(key=lambda m: -abs(m['change_pct']))
    return {'items_added': by_line(added), 'items_dropped': by_line(dropped), 'price_change': stats,
            'prices_that_moved_more_than_12pct_or_fell_more_than_3pct': {'count': len(moved), 'largest': moved[:200]},
            'column_heading_changed_type': heading, 'columns_offered_changed': {'count': len(columns), 'rows': columns[:300]},
            'added_examples': [f'{l}: {s}' for l, s in added[:40]], 'dropped_examples': [f'{l}: {s}' for l, s in dropped[:40]]}


def audit_shipped(items):
    """How the list that shipped before (data/pricebook/shipped/pricing-catalog.json) compares with this build of the same year."""
    path = os.path.join(SHIPPED, 'pricing-catalog.json')
    if not os.path.exists(path):
        return None
    norm = lambda p: {k: float(v) for k, v in (p or {}).items()}
    kinds, by_line, examples, seen = collections.Counter(), collections.defaultdict(collections.Counter), {}, set()
    for line, cats in json.load(open(path)).items():
        for groups in cats.values():
            for rows in groups.values():
                for r in rows:
                    key = (line, r['s'])
                    if key in seen:
                        continue
                    seen.add(key)
                    old, new = norm(r.get('p')), items.get(key)
                    if r['s'].startswith('R ') and not new:
                        kind = 'door letter read as part of the order number'
                    elif not new and any((l, r['s']) in items for l in ('proline', 'y-line', 'x-line', 'living') if l != line):
                        kind = 'filed under the wrong product line'
                    elif not new:
                        kind = 'priced, but not an order line of the book' if old else 'no price and not an order line of the book'
                    elif not old:
                        kind = 'listed without a price; the book has one'
                    elif norm(new['p']) == old:
                        kind = 'same prices under the same columns'
                    elif sorted(norm(new['p']).values()) == sorted(old.values()):
                        kind = 'right prices under the wrong price group or material'
                    else:
                        kind = 'different prices'
                    kinds[kind] += 1
                    by_line[kind][line] += 1
                    examples.setdefault(kind, {'line': line, 's': r['s'], 'shipped': r.get('p'), 'book': new['p'] if new else None})
    return {'distinct_rows_in_shipped_list': len(seen), 'items_in_this_build_missing_from_shipped_list': sum(1 for k in items if k not in seen),
            'rows': {k: {'count': v, 'by_line': dict(by_line[k]), 'example': examples[k]} for k, v in kinds.most_common()}}


def write(folder, name, obj):
    path = os.path.join(folder, name)
    with open(path, 'w') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
    print(f'  wrote {os.path.relpath(path, ROOT)}  {os.path.getsize(path) / 1e6:.2f} MB')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--year', type=int, required=True, choices=sorted(BOOKS))
    ap.add_argument('--books', required=True, help='folder holding the spec book PDFs')
    ap.add_argument('--previous', type=int, help='sales year to compare with (its list must have been built already)')
    ap.add_argument('--audit-shipped', action='store_true', help='also compare with the list that shipped before (same sales year)')
    args = ap.parse_args()
    out_dir = os.path.join(DATA, str(args.year))
    os.makedirs(out_dir, exist_ok=True)
    print(f'Reading the {args.year} spec books...')
    rows = read_books(args.year, args.books)
    items, special_rows, dup_conflicts, classic, contextual = build_items(rows, carry_from_previous_list())
    report = {'year': args.year, 'built': date.today().isoformat(), 'books': BOOKS[args.year],
              'order_rows_read': len(rows), 'classicline_rows_left_out': classic,
              'surcharge_codes_left_out_because_their_price_depends_on_the_unit': contextual}
    if args.previous:
        prev = os.path.join(DATA, str(args.previous), 'pricing-search.json')
        if not os.path.exists(prev):
            sys.exit(f'Build the {args.previous} list first: {prev} is missing.')
        report['compared_with'] = args.previous
        report['changes'] = compare(items, prev)
    if args.audit_shipped:
        report['compared_with_the_list_that_shipped_before'] = audit_shipped(items)
    catalog = nest(items)
    search = flat(catalog)
    sc, sc_report = build_special(special_rows, args.year)
    report['items'] = {line: sum(len(r) for g in cats.values() for r in g.values()) for line, cats in catalog.items()}
    report['items_total'] = len(search)
    report['with_diagram'] = sum(1 for e in search if e.get('img'))
    report['price_columns'] = dict(collections.Counter(''.join(k if len(k) == 1 else f'[{k}]' for k in e['p']) for e in search if e['pt'] == 'price_group').most_common(8))
    report['printed_twice_with_different_prices'] = {'count': len(dup_conflicts), 'rows': dup_conflicts[:100]}
    report['rows_marked_to_confirm_with_pronorm'] = sum(1 for e in search if e.get('chk'))
    report['special_constructions'] = sc_report
    print('Writing...')
    write(out_dir, 'pricing-catalog.json', catalog)
    write(out_dir, 'pricing-search.json', search)
    write(out_dir, 'special-constructions.json', sc)
    write(out_dir, 'proline-catalog-summary.json', summary(catalog))
    os.makedirs(os.path.join(ROOT, 'reports'), exist_ok=True)
    write(os.path.join(ROOT, 'reports'), f'pricebook-{args.year}.json', report)  # not under public/: the report is for review, not for the site
    print(json.dumps({k: v for k, v in report.items() if k in ('items', 'items_total', 'with_diagram', 'classicline_rows_left_out', 'price_columns')}, indent=1))
    if args.previous:
        c = report['changes']
        print(json.dumps({k: c[k] for k in ('items_added', 'items_dropped', 'price_change')}, indent=1))
        print('  heading type changed:', len(c['column_heading_changed_type']), '| columns offered changed:', c['columns_offered_changed']['count'],
              '| big price moves:', c['prices_that_moved_more_than_12pct_or_fell_more_than_3pct']['count'])
    print('  special constructions:', {k: (v if isinstance(v, int) else len(v)) for k, v in sc_report.items() if k != 'examples_of_those'})


if __name__ == '__main__':
    main()
