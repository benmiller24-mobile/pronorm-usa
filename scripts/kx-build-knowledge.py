#!/usr/bin/env python3
"""Build the knowledge files for the Pronorm European Kitchen Expert.

Reads the Pronorm spec books (the sales manuals) and brochures (PDF), the price-book data the
portal already ships (public/data/*.json), and writes compact, price-free
knowledge files to netlify/kx-data/. The answer function (netlify/functions/
kx-ask.mjs) bundles that folder and answers ONLY from it plus the confirmed
answers stored in the database.

Run again whenever Pronorm issues a new book:

    python3 scripts/kx-build-knowledge.py --manuals /path/to/folder/with/the/pdfs

The three full manuals are not in the repo (about 480 MB). Download them from
the portal library (Resources > Catalogs) into one folder first. Put the
2027-season documents in the same folder under the file names listed in SOURCES
(they came from Pronorm's partner download area and from Pronorm's emails). The
older brochures are read from public/downloads/.

One edition per document: when a newer edition arrives, replace its line in
SOURCES rather than adding a second one, so the expert never holds two editions
of the same book.

Prices are removed on purpose. The expert never quotes a price: list prices
change with the catalogue year, and locked quotes come from Pronorm USA.

Requires: pdftotext (poppler-utils).
"""
import argparse
import gzip
import json
import os
import re
import subprocess
import sys
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'netlify', 'kx-data')
LIBRARY = 'https://zsbzyazabqtjamhzqqxn.supabase.co/storage/v1/object/public/dealer-resources/resources'
SITE = 'https://pronormusa.com/downloads'

# key, title shown to dealers, edition year, file name, where the file lives, public link, product lines
# `year` is the sales year Pronorm prints on the document, not the print date: the manuals
# printed 09/2025 are "Sales manual 2026" (valid for orders to 31 Dec 2026); the 09/2026 print
# is "Sales manual 2027" (valid from 1 Jan 2027).
SOURCES = [
    ('pc25', 'Proline & Classicline spec book', 2026, 'Proline-Classic-Catalog-2025.pdf', 'manuals', LIBRARY, ['proline', 'classicline']),
    ('yx25', 'Y-line & X-line spec book', 2026, 'Y-line-X-line-Catalog-2025.pdf', 'manuals', LIBRARY, ['y-line', 'x-line']),
    ('lv25', 'Living spaces spec book', 2026, 'Living-Catalog-2025.pdf', 'manuals', LIBRARY, ['living']),
    ('rp26', 'Product range Proline128 / Classicline', 2026, 'Product-Range-Pro-Classic-2026-EN.pdf', 'downloads', SITE, ['proline', 'classicline']),
    ('ry26', 'Product range Y-line / X-line', 2026, 'Product-Range-Y-X-2026-EN.pdf', 'downloads', SITE, ['y-line', 'x-line']),
    # 2027-season documents. Not on the public site, so they carry no link (None): the page number is still shown.
    ('new27', 'New products 2027 (Pronorm in-house fair presentation)', 2027, 'New-Products-2027.pdf', 'manuals', None, []),
    ('fo27', 'Fronts overview', 2027, 'Fronts-Overview-2027.pdf', 'manuals', None, []),
    ('hc27', 'Handle collection', 2027, 'Handle-Collection-2027.pdf', 'manuals', None, []),
    ('wt27', 'Worktop decors Y-line / X-line', 2027, 'Worktop-Decors-YX-2027.pdf', 'manuals', None, ['y-line', 'x-line']),
    ('ld27', 'Loving Detail (interior fittings)', 2027, 'Loving-Detail-2027.pdf', 'manuals', None, []),
    ('care', 'Care and operating instructions', None, 'Care-and-Operating-Instructions.pdf', 'downloads', SITE, []),
]

# The price-book data file tells us which manual each product line's page numbers refer to.
LINE_SOURCE = {'proline': 'pc25', 'y-line': 'yx25', 'x-line': 'yx25', 'living': 'lv25'}

SKU = re.compile(r'\b[A-Z]{1,8}(?:/[A-Z]{1,3})?\s?\d{2,4}-\d{2,4}')
PRICE_RUN = re.compile(r'(?:\s+\d{2,5}){6,}\s*$')  # the ten price-group columns at the end of an order line
PRICE_HEAD = re.compile(r'\bPrice groups?\b.*$', re.I)
NUMS_ONLY = re.compile(r'^\s*\d{2,5}(?:\s+\d{2,5})+\s*$')
SPACES = re.compile(r'[ \t]{2,}')
CHUNK = 1400


def _is_price_series(v):
    """Ten or eleven list prices across the price groups: they climb, and the last is well above the first."""
    if not 9 <= len(v) <= 12 or v[0] <= 0:
        return False
    rising = sum(1 for a, b in zip(v, v[1:]) if b >= a)
    return rising >= len(v) - 2 and v[-1] >= v[0] * 1.4


TAIL = re.compile(r'((?:\s+\d{2,5}){9,12})\s*$')


def strip_prices(line):
    """Remove the price-group columns from a line. Returns '' when nothing else is left."""
    if NUMS_ONLY.match(line):
        v = [int(x) for x in line.split()]
        if _is_price_series(v) or (8 <= len(v) <= 12 and sum(1 for x in v if x >= 100) >= len(v) * 0.8
                                    and sum(1 for a, b in zip(v, v[1:]) if b >= a) >= len(v) - 2 and v[-1] > v[0]):
            return ''
        return line
    m = TAIL.search(line)
    if m and _is_price_series([int(x) for x in m.group(1).split()]):
        return line[:m.start()]
    if SKU.search(line):
        return PRICE_RUN.sub('', line)
    return line


def page_texts(pdf):
    out = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, check=True)
    return out.stdout.decode('utf-8', errors='replace').split('\f')


def clean_page(text):
    """Return the page's lines with prices removed, or None for index pages."""
    if text.count('....') > 25:  # contents / order-number index: dotted leaders, no knowledge
        return None
    lines = []
    for raw in text.split('\n'):
        line = raw.rstrip()
        if not line.strip():
            continue
        line = strip_prices(line)
        if not line.strip():
            continue
        line = PRICE_HEAD.sub('', line)
        line = SPACES.sub('  ', line).strip()
        if line:
            lines.append(line)
    if sum(len(l) for l in lines) < 60:
        return None
    return lines


def chunk_page(lines):
    head = lines[0][:140]
    chunks, cur, size = [], [], 0
    for line in lines:
        if size + len(line) > CHUNK and cur:
            chunks.append(cur)
            cur, size = [], 0
        cur.append(line)
        size += len(line) + 1
    if cur:
        chunks.append(cur)
    out = []
    for i, c in enumerate(chunks):
        body = '\n'.join(c)
        out.append(body if i == 0 else head + ' (continued)\n' + body)
    return out


def build_book(manuals_dir):
    sources, chunks = [], []
    for key, title, year, fname, where, base, lines in SOURCES:
        path = os.path.join(manuals_dir if where == 'manuals' else os.path.join(ROOT, 'public', 'downloads'), fname)
        if not os.path.exists(path):
            print(f'  ! missing {path} - skipped', file=sys.stderr)
            continue
        pages = page_texts(path)
        kept = 0
        idx = len(sources)
        for n, text in enumerate(pages, start=1):
            cleaned = clean_page(text)
            if not cleaned:
                continue
            for body in chunk_page(cleaned):
                chunks.append([idx, n, body])
                kept += 1
        sources.append({'key': key, 'title': title, 'year': year, 'url': f'{base}/{fname}' if base else None, 'lines': lines,
                        'pages': len(pages), 'chunks': kept})
        print(f'  {key}: {len(pages)} pages -> {kept} passages')
    return sources, chunks


def build_catalog():
    with open(os.path.join(ROOT, 'public', 'data', 'pricing-catalog.json')) as f:
        data = json.load(f)
    lines = list(data.keys())
    cats, items, seen = [], [], set()
    sizes = {}
    for li, line in enumerate(lines):
        sizes[line] = {}
        for cat, groups in data[line].items():
            if cat not in cats:
                cats.append(cat)
            ci = cats.index(cat)
            widths, heights = set(), set()
            for height, rows in groups.items():
                h = int(height) if str(height).isdigit() else 0
                for r in rows:
                    sku = (r.get('s') or '').strip()
                    if not sku or (sku, li) in seen:
                        continue
                    seen.add((sku, li))
                    w = r.get('w')
                    desc = (r.get('d') or '').strip()
                    if desc.upper() == 'N/A':
                        desc = ''
                    items.append([sku, li, ci, w if isinstance(w, (int, float)) else None, h, desc,
                                  r.get('pg') if isinstance(r.get('pg'), int) else None, (r.get('dr') or '') or ''])
                    if isinstance(w, (int, float)):
                        widths.add(w)
                    if h:
                        heights.add(h)
            sizes[line][cat] = {'widths_cm': sorted(widths), 'carcase_heights_mm': sorted(heights),
                                'items': sum(len(v) for v in groups.values())}
    return {'lines': lines, 'categories': cats, 'line_source': LINE_SOURCE, 'items': items}, sizes


def build_special():
    with open(os.path.join(ROOT, 'public', 'data', 'special-constructions.json')) as f:
        data = json.load(f)
    out = []
    for line, cats in data.items():
        for cat, rows in cats.items():
            for r in rows:
                out.append({'line': line, 'category': cat, 'code': r.get('sku'), 'what': r.get('description'),
                            'notes': r.get('notes') or ''})  # price left out on purpose
    return out


def write_sizes_module(sizes, sources):
    """The Design Desk pre-flight check reads the book's standard widths from this generated module."""
    by_key = {s['key']: s for s in sources}
    widths, edition = {}, {}
    for line, cats in sizes.items():
        src = by_key.get(LINE_SOURCE.get(line))
        if not src:
            continue
        edition[line] = f"{src['title']} {src['year']}" if src.get('year') else src['title']
        widths[line] = {cat: [int(round(w * 10)) for w in v['widths_cm']] for cat, v in cats.items() if v['widths_cm']}
    path = os.path.join(ROOT, 'src', 'lib', 'pronorm-standard-sizes.js')
    with open(path, 'w') as f:
        f.write('// Generated by scripts/kx-build-knowledge.py from the Pronorm spec book data. Do not edit by hand:\n')
        f.write('// load the new book and run the script again.\n')
        f.write('// Widths (mm) that appear on at least one orderable item, per product line and category.\n')
        f.write('export const STANDARD_WIDTHS_MM = ' + json.dumps(widths, separators=(',', ':')) + ';\n')
        f.write('export const SIZE_SOURCE = ' + json.dumps(edition, separators=(',', ':')) + ';\n')
    print(f'  wrote {os.path.relpath(path, ROOT)}')


def write(name, obj, gz=False):
    raw = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    path = os.path.join(OUT, name + ('.gz' if gz else ''))
    if gz:
        with open(path, 'wb') as f:
            with gzip.GzipFile(fileobj=f, mode='wb', mtime=0, compresslevel=9) as g:  # mtime=0: stable output
                g.write(raw)
    else:
        with open(path, 'wb') as f:
            f.write(raw)
    print(f'  wrote {os.path.relpath(path, ROOT)}  {os.path.getsize(path) / 1e6:.2f} MB')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--manuals', required=True, help='folder holding the three full sales-manual PDFs')
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    print('Reading the books...')
    sources, chunks = build_book(args.manuals)
    if not chunks:
        sys.exit('No book text was read. Check --manuals and that pdftotext is installed.')
    print('Reading the price-book data...')
    catalog, sizes = build_catalog()
    special = build_special()
    print('Writing...')
    write('book.json', {'chunks': chunks}, gz=True)
    write('catalog.json', catalog, gz=True)
    write('sizes.json', sizes)
    write('special.json', special)
    write('sources.json', {'built': date.today().isoformat(), 'sources': sources,
                           'counts': {'passages': len(chunks), 'catalog_items': len(catalog['items']),
                                      'special_constructions': len(special)}})
    write_sizes_module(sizes, sources)
    print(f'Done: {len(chunks)} passages, {len(catalog["items"])} catalogue items, {len(special)} special constructions.')


if __name__ == '__main__':
    main()
