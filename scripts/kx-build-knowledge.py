#!/usr/bin/env python3
"""Build the knowledge files for the Pronorm European Kitchen Expert.

Reads the Pronorm spec books (the sales manuals) and brochures (PDF), the price-book data the
portal already ships (public/data/*.json), and writes compact, price-free
knowledge files to netlify/kx-data/. The answer function (netlify/functions/
kx-ask.mjs) bundles that folder and answers ONLY from it plus the confirmed
answers stored in the database.

Run again whenever Pronorm issues a new book:

    python3 scripts/kx-build-knowledge.py --manuals /path/to/folder/with/the/pdfs

The full manuals are not in the repo (about 500 MB per sales year). Put them in one
folder under the file names listed in SOURCES: the 2026 books come from the portal
library (Resources > Catalogs), the 2027 books and season documents from Pronorm's
download folder and emails. The older brochures are read from public/downloads/.

When Pronorm replaces a book without changing its edition, re-read just that book:

    python3 scripts/kx-build-knowledge.py --manuals /path/to/folder --books-only pc27,yx27,lv27

That needs only the named PDFs: the item list, sizes, special constructions and every other
source stay as built. It prints the pages whose text changed.

Two sales years can be loaded at once for the changeover (Pronorm's books switch on
1 January). Books of the same family ('pc', 'yx', 'lv') are editions of one another:
the answer function prefers the newest and stops using an older edition once the
newer one's sales year has started.

The item list comes from the yearly price lists that scripts/build-pricebook.py reads
from the same books by position on the page (data/pricebook/<year>/, kept out of this
public repository because they hold list prices): order number, category, width,
height, description and page, never a price. An item is marked with the sales years
whose book lists it. Without those lists the script falls back to the first list the
portal shipped (data/pricebook/shipped/pricing-catalog.json) checked against the newer book's text.
When a sales year ends, drop its books from SOURCES and move BASE_YEAR / NEXT_YEAR on.

Prices are removed on purpose. The expert never quotes a price: list prices
change with the catalogue year, and locked quotes come from Pronorm USA.

Requires: pdftotext (poppler-utils).
"""
import argparse
import bisect
import collections
import gzip
import json
import os
import re
import subprocess
import sys
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'netlify', 'kx-data')
PRIVATE_LIBRARY = 'storage://library-private/spec-books'  # see src/lib/private-files.ts
# The 2026 spec books keep their original file names in the working folder; in the portal's private
# library they are stored under these names.
LIBRARY_NAMES = {
    'Proline-Classic-Catalog-2025.pdf': 'Proline-Classic-Spec-Book-2026.pdf',
    'Y-line-X-line-Catalog-2025.pdf': 'Y-line-X-line-Spec-Book-2026.pdf',
    'Living-Catalog-2025.pdf': 'Living-Spec-Book-2026.pdf',
}
SITE = 'https://pronormusa.com/downloads'

# key, title shown to dealers, sales year, file name, where the file lives, public link, product lines, family
# `year` is the sales year Pronorm prints on the document, not the print date: the manuals
# printed 09/2025 are "Sales manual 2026" (valid for orders to 31 Dec 2026); the 09/2026 print
# is "Sales manual 2027" (valid from 1 Jan 2027).
SOURCES = [
    # Spec books: in the portal's private library (they hold list prices), opened through a signed link.
    ('pc27', 'Proline & Classicline spec book', 2027, 'Proline-Classic-Spec-Book-2027.pdf', 'manuals', PRIVATE_LIBRARY, ['proline', 'classicline'], 'pc'),
    ('yx27', 'Y-line & X-line spec book', 2027, 'Y-line-X-line-Spec-Book-2027.pdf', 'manuals', PRIVATE_LIBRARY, ['y-line', 'x-line'], 'yx'),
    ('lv27', 'Living spaces spec book', 2027, 'Living-Spec-Book-2027.pdf', 'manuals', PRIVATE_LIBRARY, ['living'], 'lv'),
    # 2026 spec books: in force for orders entered up to 31 Dec 2026.
    ('pc25', 'Proline & Classicline spec book', 2026, 'Proline-Classic-Catalog-2025.pdf', 'manuals', PRIVATE_LIBRARY, ['proline', 'classicline'], 'pc'),
    ('yx25', 'Y-line & X-line spec book', 2026, 'Y-line-X-line-Catalog-2025.pdf', 'manuals', PRIVATE_LIBRARY, ['y-line', 'x-line'], 'yx'),
    ('lv25', 'Living spaces spec book', 2026, 'Living-Catalog-2025.pdf', 'manuals', PRIVATE_LIBRARY, ['living'], 'lv'),
    ('rp26', 'Product range Proline128 / Classicline', 2026, 'Product-Range-Pro-Classic-2026-EN.pdf', 'downloads', SITE, ['proline', 'classicline'], None),
    ('ry26', 'Product range Y-line / X-line', 2026, 'Product-Range-Y-X-2026-EN.pdf', 'downloads', SITE, ['y-line', 'x-line'], None),
    # 2027-season documents.
    ('new27', 'New products 2027 (Pronorm in-house fair presentation)', 2027, 'New-Products-2027.pdf', 'manuals', None, [], None),
    ('fo27', 'Fronts overview', 2027, 'Fronts-Overview-2027.pdf', 'manuals', None, [], None),
    ('hc27', 'Handle collection', 2027, 'Handle-Collection-2027.pdf', 'manuals', None, [], None),
    ('wt27', 'Worktop decors Y-line / X-line', 2027, 'Worktop-Decors-YX-2027.pdf', 'manuals', None, ['y-line', 'x-line'], None),
    ('ld27', 'Loving Detail (interior fittings)', 2027, 'Loving-Detail-2027.pdf', 'manuals', None, [], None),
    ('care', 'Care and operating instructions', None, 'Care-and-Operating-Instructions.pdf', 'downloads', SITE, [], None),
]

# The price-book data file (data/pricebook/shipped/pricing-catalog.json, not in the repository) is the BASE_YEAR item list: its page numbers refer to these books.
BASE_YEAR = 2026
LINE_SOURCE = {'proline': 'pc25', 'y-line': 'yx25', 'x-line': 'yx25', 'living': 'lv25'}
# The newer books the item list is checked against. Set NEXT_YEAR to None once the data file itself is rebuilt from them.
NEXT_YEAR = 2027
LINE_SOURCE_NEXT = {'proline': 'pc27', 'y-line': 'yx27', 'x-line': 'yx27', 'living': 'lv27'}
UNIT_CATEGORIES = ('Base units', 'Wall units', 'Tall units', 'Tall shelf units', 'Wardrobe', 'Countertop units', 'Top-mounted units')
# Section titles of the book pages -> the categories the item list uses. First match wins.
CATEGORY_WORDS = [('tall shelf', 'Tall shelf units'), ('wardrobe', 'Wardrobe'), ('tall unit', 'Tall units'), ('wall shelf', 'Wall units'),
                  ('wall unit', 'Wall units'), ('countertop', 'Countertop units'), ('top-mounted', 'Top-mounted units'), ('base unit', 'Base units'), ('sliding door', 'Sliding door'),
                  ('utility', 'Utility room'), ('dressing', 'Dressing room'), ('worktop', 'Worktops'), ('panel', 'Panel-'), ('spare part', 'Spare parts')]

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


# on an order line: a tab, then nothing but price columns to the end of the line (numbers, or "-" where a
# material is not offered; the price columns can have tabs between them too)
ORDER_TAIL = re.compile(r'\t+\s*(?:■\s*)?(?:(?:\d{2,5}|0|-)[ \t]*)+$')  # a printed 0 is a price too ("no charge")
# an order number followed by six or more price columns set with spaces, with or without the ■ mark between:
# "SB 6      0  0  0  150  311  471 ...", "SZL 60   ■   169  206  242 ..."
SHORT_TAIL = re.compile(r'(?<![A-Za-z0-9])([A-Z]{1,8} ?\d{1,4}(?:-\d{1,4}){0,4}\*?)\s+(?:■\s+)?((?:(?:\d{1,5}|-)\s+){5,}(?:\d{1,5}|-))\s*$')
SPACE_TAIL = re.compile(r'([A-Z]{1,8} ?\d{1,4}(?:-\d{1,4}){1,4}\*?) {2,}((?:\d{3,5} *){3,})$')
NUMS_DASH = re.compile(r'^\s*(?:\d{2,5}|0|-)(?:\s+(?:\d{2,5}|0|-))*\s*$')
MARK_ROW = re.compile(r'^\s*■\s+((?:\d{1,5}|-)(?:\s+(?:\d{1,5}|-))*)\s*$')
PLAIN_ECHO = re.compile(r'(?<!\S)([A-Z]{1,8}\d{1,4})\1(?!\S)')
GLUED_ECHO = re.compile(r'^([A-Z]{1,8}\d[\d-]*?)[A-Z0-9-]*?\1[A-Z0-9-]*$')
ECHO = re.compile(r'(?<![A-Za-z0-9])([A-Z]{1,8})(\d[\d-]*\d)\1(\d{3,})(?![A-Za-z0-9])')
# Since the 16 Dec 2026 re-issue some order numbers written with a space carry two hidden copies:
# "ZLL 2084-7WZLL2084-7WZLL20847W" = "ZLL 2084-7W" + the same without the space + the same without the hyphen.
SPACED_ECHO = re.compile(r'(?<![A-Za-z0-9])([A-Z]{1,8}) (\d[0-9A-Z-]*?)\1\2\1([0-9A-Z]+)(?![A-Za-z0-9-])')
HAS_ORDER_NO = re.compile(r'[A-Z]{1,8} ?\d{1,4}(?:-\d{1,4}){1,4}')


def _is_echo(token):
    """An order number glued to its own hyphen-less copy: "U30-38-30U303830", "VHYZ32-ESVHYZ32ES"."""
    if len(token) < 7 or '-' not in token or not token[0].isupper():
        return False
    plain = token.replace('-', '')
    if len(plain) % 2:
        return False
    half = len(plain) // 2
    # the first copy keeps its hyphens, the second has none: find where the first copy ends
    seen = 0
    for i, ch in enumerate(token):
        if ch != '-':
            seen += 1
        if seen == half:
            first, second = token[:i + 1], token[i + 1:]
            return '-' in first and '-' not in second and first.replace('-', '') == second
    return False


def _drop_echo(line):
    """The 2027 books repeat each order number as hidden text ("U30-38-30U303830"): remove it."""
    line = SPACED_ECHO.sub(lambda m: f'{m.group(1)} {m.group(2)}' if m.group(2).replace('-', '') == m.group(3) else m.group(0), line)
    line = ECHO.sub(lambda m: '' if m.group(2).replace('-', '') == m.group(3) else m.group(0), line)
    if '-' in line:
        line = re.sub(r'(?<!\S)[A-Z][A-Z0-9-]{6,}(?!\S)', lambda m: '' if _is_echo(m.group(0)) else m.group(0), line)
    # an order number without hyphens repeats as itself twice: "SB6SB6", "SZS90SZS90"
    line = PLAIN_ECHO.sub('', line)
    return line


def _is_price_tail(values):
    """The rest of a price row that the page layout pushed onto its own line: a short rising series."""
    if not 2 <= len(values) <= 12 or min(values) < 20:
        return False
    return sum(1 for a, b in zip(values, values[1:]) if b >= a) >= len(values) - 2 and values[-1] > values[0]


def clean_page(text):
    """Return the page's lines with prices removed, or None for index pages."""
    if text.count('....') > 25:  # contents / order-number index: dotted leaders, no knowledge
        return None
    # first pass: what each non-empty line is
    rows = []
    for raw in text.split('\n'):
        if not raw.strip():
            continue
        line = _drop_echo(raw.rstrip())
        if not line.strip():
            continue  # nothing but the hidden repeat of an order number
        if GLUED_ECHO.match(line.strip()):
            continue  # hidden repeats of two order numbers run together ("SZL60-VHBSZL60")
        marked = MARK_ROW.match(line.replace('\t', ' '))
        if marked:
            # the ■ mark stands in front of the price columns: the rest of the line is prices, whatever follows it
            rows.append([marked.group(1), False, False, True, True])
            continue
        # In these books a tab only ever sits between the columns of an order line (width, order number, prices).
        numeric = bool(NUMS_DASH.match(line.replace('\t', ' ')))  # a row of nothing but price columns
        is_order = not numeric and ('\t' in raw or bool(HAS_ORDER_NO.search(line)))
        open_ended = is_order and raw.rstrip(' ').endswith('\t')  # the line stops at the tab in front of its price columns
        stripped = False
        if is_order:
            cut = ORDER_TAIL.sub('', line)
            # the first price columns can be set with spaces instead of a tab: order number, then three or more rising numbers
            m = SPACE_TAIL.search(cut)
            if m and _is_price_tail([int(x) for x in m.group(2).split()]):
                cut = cut[:m.end(1)]
            stripped, line = cut != line, cut
        m = SHORT_TAIL.search(line)
        if m:
            line, stripped, is_order = line[:m.end(1)], True, True
        rows.append([line, is_order, open_ended, numeric, stripped])
    lines = []
    since_order = 99  # lines since the last order line: its prices can continue on the next few lines
    owed, least = 0, 1  # price rows still expected after an order line, and how many numbers such a row must have
    for i, (line, is_order, open_ended, numeric, stripped) in enumerate(rows):
        if numeric:
            cells = line.split()
            nums = [int(x) for x in cells if x != '-']
            dashes = len(cells) - len(nums)
            next_open = i + 1 < len(rows) and rows[i + 1][2]
            if nums and (stripped                                        # a row that began with the ■ mark
                         or (owed > 0 and len(cells) >= least) or next_open  # the price columns of the order line above or below
                         or (dashes >= 2 and len(nums) >= 2)             # a row priced by material, some not offered
                         or (since_order <= 3 and dashes >= 1)
                         or (since_order <= 3 and len(nums) >= 2 and _is_price_tail(nums))):
                owed = max(0, owed - 1)
                continue
        # an order line with no prices on it owes up to two price rows of any length; one that had prices can
        # still wrap its last columns onto the next line (two numbers or more, so a lone drawing dimension stays)
        owed, least = (2, 1) if open_ended else (1, 2) if stripped else (0, 1)
        since_order = 0 if is_order else since_order + 1
        line = strip_prices(line)
        if not line.strip():
            continue
        line = PRICE_HEAD.sub('', line)
        line = SPACES.sub('  ', line.replace('\t', '  ')).strip()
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
    sources, chunks, raw = [], [], {}
    for key, title, year, fname, where, base, lines, family in SOURCES:
        path = os.path.join(manuals_dir if where == 'manuals' else os.path.join(ROOT, 'public', 'downloads'), fname)
        if not os.path.exists(path):
            print(f'  ! missing {path} - skipped', file=sys.stderr)
            continue
        pages = page_texts(path)
        if family:
            raw[key] = pages
        kept = 0
        idx = len(sources)
        for n, text in enumerate(pages, start=1):
            cleaned = clean_page(text)
            if not cleaned:
                continue
            for body in chunk_page(cleaned):
                chunks.append([idx, n, body])
                kept += 1
        sources.append({'key': key, 'title': title, 'year': year, 'url': f'{base}/{LIBRARY_NAMES.get(fname, fname)}' if base else None, 'lines': lines,
                        'family': family, 'pages': len(pages), 'chunks': kept})
        print(f'  {key}: {len(pages)} pages -> {kept} passages')
    return sources, chunks, raw


# ── Checking the item list against the newer book ───────────────────────────

TOKEN = re.compile(r'(?<![A-Za-z0-9/\-])([A-Z]{1,6}(?: [A-Z]{1,5})?) (\d{1,3}(?:-\d{1,4}){1,4})(?![0-9A-Za-z]|-\d)')
WS = re.compile(r'[ \t\u00a0]+')
CARCASE = re.compile(r'Carcase height\s+(\d{3,4})\s*mm')


def _squeeze(text):
    return re.sub(r'\s+', '', text)


def _is_index(page):
    return page.count('....') > 25


def book_index(pages):
    """Order numbers found on the book's pages, plus a whitespace-free copy of the text for a looser lookup."""
    norm = [WS.sub(' ', p) for p in pages]
    index = [_is_index(p) for p in pages]
    toks = {}
    for n, (q, skip) in enumerate(zip(norm, index), start=1):
        if skip:
            continue
        for m in TOKEN.finditer(q):
            toks.setdefault(m.group(1) + ' ' + m.group(2), n)
    parts, starts, pos = [], [], 0
    for q in norm:
        sq = _squeeze(q)
        starts.append(pos)
        parts.append(sq)
        pos += len(sq) + 1
    return {'toks': toks, 'norm': norm, 'index': index, 'squeezed': '\f'.join(parts), 'starts': starts}


def page_of(bi, sku):
    """Page of the book that lists this order number; 0 when the book does not list it."""
    n = bi['toks'].get(sku)
    if n:
        return n
    needle, text, first, at = _squeeze(sku), bi['squeezed'], 0, 0
    for _ in range(6):  # prefer a page that is not the order-number index
        at = text.find(needle, at)
        if at < 0:
            break
        n = bisect.bisect_right(bi['starts'], at)
        if not bi['index'][n - 1]:
            return n
        first = first or n
        at += len(needle)
    return first


def _yx_line(page):
    """Y-line or X-line, from the marker at the end of the page's section title (same rule as scripts/parse-pricebooks.py)."""
    for raw in page.split('\n')[:6]:
        t = raw.strip()
        if re.search(r'(^|\s)X\s*$', t) and not re.search(r'\bY\s+X\s*$', t):
            return 'x-line'
        if re.search(r'(^|\s)Y(\s+X)?\s*$', t):
            return 'y-line'
    return 'y-line'


def _page_title(page):
    for raw in page.split('\n'):
        t = WS.sub(' ', raw).strip()
        if t:
            return re.sub(r'(\s+(P\+?|C|Y|X|P ?/ ?C|P -))+$', '', t).strip()
    return ''


def align_next_year(catalog, raw):
    """Mark every item of the BASE_YEAR list as listed / not listed in the NEXT_YEAR book, and add the
    order numbers that only the NEXT_YEAR book lists. Items get two extra fields:
      [8] page in the NEXT_YEAR book (0 = not listed there, None = could not be checked)
      [9] 1 when the item is new in the NEXT_YEAR book (it is not in the BASE_YEAR list)."""
    lines, cats, items = catalog['lines'], catalog['categories'], catalog['items']
    if not NEXT_YEAR or any(LINE_SOURCE_NEXT.get(l) not in raw or LINE_SOURCE.get(l) not in raw for l in lines):
        for it in items:
            it.extend([None, 0])
        print('  item list not checked against a newer book (books missing or NEXT_YEAR is None)')
        return None
    idx = {key: book_index(raw[key]) for key in set(LINE_SOURCE.values()) | set(LINE_SOURCE_NEXT.values())}
    stats = collections.Counter()
    on_page = collections.defaultdict(collections.Counter)  # (next book, page) -> categories of the known items there
    known = collections.defaultdict(set)                    # next book -> whitespace-free order numbers already in the list
    for it in items:
        line = lines[it[1]]
        old, new = idx[LINE_SOURCE[line]], idx[LINE_SOURCE_NEXT[line]]
        known[LINE_SOURCE_NEXT[line]].add(_squeeze(it[0]))
        if not page_of(old, it[0]):       # the same lookup cannot find it in its own book: no claim either way
            it.extend([None, 0])
            stats[(line, 'unchecked')] += 1
            continue
        p = page_of(new, it[0])
        it.extend([p, 0])
        stats[(line, 'kept' if p else 'gone')] += 1
        if p:
            on_page[(LINE_SOURCE_NEXT[line], p)][(it[1], it[2])] += 1
    # Width of a new item: the number in the page's width column, taken only when it agrees with the
    # first number of the order number (two independent readings of the same page).
    # Two-word order numbers ("R HG 60-196-02") are real only with a first word the list already uses that way;
    # anything else is a stray letter from the row in front of the number.
    starters = {it[0].split(' ')[0] for it in items if len(it[0].split(' ')) == 3}
    added = 0
    for line_key, (old_key, new_key) in {b: (LINE_SOURCE[l], b) for l, b in LINE_SOURCE_NEXT.items()}.items():
        old, new = idx[old_key], idx[new_key]
        pages = raw[new_key]
        for tok, page in new['toks'].items():
            sq = _squeeze(tok)
            if tok in old['toks'] or sq in known[new_key] or sq in old['squeezed']:
                continue
            words = tok.split(' ')
            if len(words) == 3 and words[0] not in starters:
                continue
            raw_page = pages[page - 1]
            if new_key.startswith('yx'):
                line = _yx_line(raw_page)
            else:
                line = next(l for l, b in LINE_SOURCE_NEXT.items() if b == new_key)
            if line not in lines:
                continue
            li = lines.index(line)
            title = _page_title(raw_page)
            # category: the page's own section title first; the known items on the page only when the title says nothing
            low = title.lower()
            name = next((cat for word, cat in CATEGORY_WORDS if word in low), None)
            votes = collections.Counter({c: n for (l, c), n in on_page[(new_key, page)].items() if l == li})
            if name is None and votes:
                ci = votes.most_common(1)[0][0]
            else:
                name = name or 'Other'
                if name not in cats:
                    cats.append(name)
                ci = cats.index(name)
            first = int(tok.rsplit(' ', 1)[1].split('-')[0])
            m = CARCASE.search(raw_page)
            height = int(m.group(1)) if m and cats[ci] in UNIT_CATEGORIES else 0
            left, column = '', None
            for row in new['norm'][page - 1].split('\n'):
                at = row.find(tok)
                if at >= 0:
                    before = ' ' + row[:at]
                    col = re.search(r'\s(\d{1,3})(?:\s+(?:L/R|L|R))?\s*$', before)
                    column = int(col.group(1)) if col else None
                    left = re.sub(r'(\s+(?:L/R|[A-Z]\d?|\d{1,3}|!))+\s*$', '', before).strip(' !')
                    break
            width = first if cats[ci] in UNIT_CATEGORIES and column == first and 10 <= first <= 300 else None
            desc = '. '.join(x for x in (title, left) if x)[:160]
            items.append([tok, li, ci, width, height, desc, None, '', page, 1])
            known[new_key].add(sq)
            stats[(line, 'new')] += 1
            added += 1
    summary = {}
    for line in lines:
        summary[line] = {k: stats[(line, k)] for k in ('kept', 'gone', 'new', 'unchecked')}
        print(f'  {line}: {summary[line]}')
    return summary


def _catalog_from_first_list(raw):
    """Fallback when no yearly price list has been built: the first list the portal shipped, checked against the newer book's text."""
    with open(os.path.join(ROOT, 'data', 'pricebook', 'shipped', 'pricing-catalog.json')) as f:
        data = json.load(f)
    lines = list(data.keys())
    cats, items, seen = [], [], set()
    for li, line in enumerate(lines):
        for cat, groups in data[line].items():
            if cat not in cats:
                cats.append(cat)
            ci = cats.index(cat)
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
    catalog = {'lines': lines, 'categories': cats, 'line_source': LINE_SOURCE, 'base_year': BASE_YEAR, 'items': items}
    changes = align_next_year(catalog, raw)
    if changes:
        catalog.update({'next_year': NEXT_YEAR, 'line_source_next': LINE_SOURCE_NEXT, 'changes': changes})
    return catalog, changes


def _yearly_items(year):
    """(line, order number) -> (category, carcase height, row) from the year's price list built by scripts/build-pricebook.py."""
    path = os.path.join(ROOT, 'data', 'pricebook', str(year), 'pricing-catalog.json') if year else None
    if not path or not os.path.exists(path):
        return None
    out = {}
    for line, cats in json.load(open(path)).items():
        for cat, groups in cats.items():
            for height, rows in groups.items():
                for r in rows:
                    out.setdefault((line, r['s']), (cat, int(height) if str(height).isdigit() else 0, r))
    return out


def _catalog_from_yearly_lists(base, nxt):
    """The item list from the two yearly price lists: no prices, and for every item which year's book lists it.
    Fields: order number, line, category, width cm, carcase height mm, description, BASE_YEAR page, door,
    NEXT_YEAR page (0 = not in that book), 1 when new in the NEXT_YEAR book."""
    lines = [l for l in ('proline', 'y-line', 'x-line', 'living') if any(k[0] == l for k in list(base) + list(nxt or {}))]
    cats, items = [], []
    stats = collections.defaultdict(collections.Counter)
    keys = list(base) + [k for k in (nxt or {}) if k not in base]
    for key in keys:
        b, n = base.get(key), (nxt or {}).get(key)
        cat, height, row = n or b
        if cat not in cats:
            cats.append(cat)
        desc = (row.get('d') or '').strip()
        if row.get('chk'):
            desc = f"{desc} [{row['chk']}]".strip()
        w = row.get('w')
        items.append([key[1], lines.index(key[0]), cats.index(cat), w if isinstance(w, (int, float)) else None, height, desc[:240],
                      b[2].get('pg') if b else None, row.get('dr') or '',
                      (n[2].get('pg') or 0) if n else (0 if nxt is not None else None), 0 if b else 1])
        stats[key[0]]['kept' if b and n else 'gone' if b else 'new'] += 1
    catalog = {'lines': lines, 'categories': cats, 'line_source': LINE_SOURCE, 'base_year': BASE_YEAR, 'items': items}
    if nxt is not None:
        changes = {l: {k: stats[l][k] for k in ('kept', 'gone', 'new')} | {'unchecked': 0} for l in lines}
        catalog.update({'next_year': NEXT_YEAR, 'line_source_next': LINE_SOURCE_NEXT, 'changes': changes})
        for l in lines:
            print(f'  {l}: {changes[l]}')
    return catalog


def build_catalog(raw):
    base, nxt = _yearly_items(BASE_YEAR), _yearly_items(NEXT_YEAR)
    if base:
        # The yearly price lists are read from the books by position (scripts/build-pricebook.py): use them.
        print(f'  item list from the {BASE_YEAR}' + (f' and {NEXT_YEAR}' if nxt else '') + ' price lists')
        catalog = _catalog_from_yearly_lists(base, nxt)
        items, lines, cats, changes = catalog['items'], catalog['lines'], catalog['categories'], catalog.get('changes')
    else:
        catalog, changes = _catalog_from_first_list(raw)
        items, lines, cats = catalog['items'], catalog['lines'], catalog['categories']
    # standard sizes per line and category, for each sales year the list covers
    def table(keep):
        out = {}
        for it in items:
            if not keep(it):
                continue
            slot = out.setdefault((it[1], it[2]), {'w': set(), 'h': set(), 'n': 0})
            slot['n'] += 1
            if it[3] is not None:
                slot['w'].add(it[3])
            if it[4]:
                slot['h'].add(it[4])
        return out
    base = table(lambda it: not it[9])
    nxt = table(lambda it: it[8] is None or it[8] > 0) if changes else {}
    sizes = {line: {} for line in lines}
    for (li, ci) in sorted(set(base) | set(nxt)):
        entry = {}
        for year, tab in ((BASE_YEAR, base), (NEXT_YEAR, nxt)):
            if (li, ci) in tab:
                t = tab[(li, ci)]
                entry[str(year)] = {'widths_cm': sorted(t['w']), 'carcase_heights_mm': sorted(t['h']), 'items': t['n']}
        sizes[lines[li]][cats[ci]] = entry
    return catalog, sizes


def build_special():
    # the newest yearly list when it has been built, else the first list the portal shipped
    candidates = [os.path.join(ROOT, 'data', 'pricebook', str(y), 'special-constructions.json') for y in (NEXT_YEAR, BASE_YEAR) if y]
    path = next((c for c in candidates if os.path.exists(c)), os.path.join(ROOT, 'data', 'pricebook', 'shipped', 'special-constructions.json'))
    with open(path) as f:
        data = json.load(f)
    out = []
    for line, cats in data.items():
        for cat, rows in cats.items():
            for r in rows:
                out.append({'line': line, 'category': cat, 'code': r.get('sku'), 'what': r.get('description'),
                            'notes': r.get('notes') or ''})  # price left out on purpose
    return out


def write_sizes_module(sizes, sources, has_next):
    """The Design Desk pre-flight check reads the book's standard widths from this generated module."""
    by_key = {s['key']: s for s in sources}
    widths, edition = {}, {}
    for year, mapping in ((BASE_YEAR, LINE_SOURCE), (NEXT_YEAR, LINE_SOURCE_NEXT if has_next else {})):
        if not year or not mapping:
            continue
        widths[str(year)], edition[str(year)] = {}, {}
        for line, cats in sizes.items():
            src = by_key.get(mapping.get(line))
            if not src:
                continue
            edition[str(year)][line] = f"{src['title']} {src['year']}" if src.get('year') else src['title']
            widths[str(year)][line] = {cat: [int(round(w * 10)) for w in v[str(year)]['widths_cm']]
                                       for cat, v in cats.items() if str(year) in v and v[str(year)]['widths_cm']}
    path = os.path.join(ROOT, 'src', 'lib', 'pronorm-standard-sizes.js')
    with open(path, 'w') as f:
        f.write('// Generated by scripts/kx-build-knowledge.py from the Pronorm spec book data. Do not edit by hand:\n')
        f.write('// load the new book and run the script again.\n')
        f.write('// Widths (mm) that appear on at least one orderable item, per sales year, product line and category.\n')
        f.write('export const STANDARD_WIDTHS_BY_YEAR = ' + json.dumps(widths, separators=(',', ':')) + ';\n')
        f.write('export const SIZE_SOURCE_BY_YEAR = ' + json.dumps(edition, separators=(',', ':')) + ';\n')
        f.write('export const SIZE_YEARS = ' + json.dumps(sorted(int(y) for y in widths)) + ';\n')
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


def refresh_books(manuals_dir, keys):
    """Re-read only the named books and splice their passages into the knowledge already built.

    For a book Pronorm re-issues under the same edition (the 09/2026 manuals were replaced on
    16 Dec 2026): the other books, the brochures, the item list, sizes and special constructions
    are left exactly as they are, so it needs neither the other PDFs nor the private price lists.
    A change that adds or removes order numbers still needs a full build for the item list.
    """
    by_key = {src[0]: src for src in SOURCES}
    unknown = [k for k in keys if k not in by_key]
    if unknown:
        sys.exit(f'Unknown book key(s): {", ".join(unknown)}. Known: {", ".join(by_key)}')
    with open(os.path.join(OUT, 'sources.json')) as f:
        meta = json.load(f)
    with gzip.open(os.path.join(OUT, 'book.json.gz'), 'rt', encoding='utf-8') as f:
        old = json.load(f)['chunks']
    position = {src['key']: i for i, src in enumerate(meta['sources'])}
    missing = [k for k in keys if k not in position]
    if missing:
        sys.exit(f'Not in the built knowledge yet, run a full build instead: {", ".join(missing)}')

    fresh, report = {}, []
    for key in keys:
        _, _, _, fname, where, _, _, _ = by_key[key]
        path = os.path.join(manuals_dir if where == 'manuals' else os.path.join(ROOT, 'public', 'downloads'), fname)
        if not os.path.exists(path):
            sys.exit(f'Missing {path}. Nothing was changed.')
        pages = page_texts(path)
        idx = position[key]
        new = []
        for n, text in enumerate(pages, start=1):
            cleaned = clean_page(text)
            if cleaned:
                new.extend([idx, n, body] for body in chunk_page(cleaned))
        if not new:
            sys.exit(f'No text was read from {path}. Nothing was changed.')
        before = collections.defaultdict(list)
        for i, n, body in old:
            if i == idx:
                before[n].append(body)
        after = collections.defaultdict(list)
        for _, n, body in new:
            after[n].append(body)
        changed = sorted(n for n in set(before) | set(after) if before.get(n) != after.get(n))
        fresh[idx] = new
        meta['sources'][idx].update({'pages': len(pages), 'chunks': len(new)})
        report.append((key, len(pages), len(new), changed))

    # Keep the order the answer function expects: every passage of a book together, books in SOURCES order.
    chunks, placed = [], set()
    for row in old:
        idx = row[0]
        if idx in fresh:
            if idx not in placed:
                chunks.extend(fresh[idx])
                placed.add(idx)
            continue
        chunks.append(row)
    for idx in sorted(set(fresh) - placed):  # a book that had no passages before
        chunks.extend(fresh[idx])
    chunks.sort(key=lambda row: row[0])  # stable: page order inside a book is kept

    meta['built'] = date.today().isoformat()
    meta['counts']['passages'] = len(chunks)
    write('book.json', {'chunks': chunks}, gz=True)
    write('sources.json', meta)
    for key, pages, kept, changed in report:
        shown = ', '.join(map(str, changed[:60])) + (' …' if len(changed) > 60 else '')
        print(f'  {key}: {pages} pages -> {kept} passages; {len(changed)} page(s) changed' + (f': {shown}' if changed else ''))
    print(f'Done: {len(chunks)} passages. Item list, sizes and special constructions were not rebuilt.')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--manuals', required=True, help='folder holding the spec book PDFs named in SOURCES')
    ap.add_argument('--books-only', metavar='KEYS', help='comma-separated book keys (e.g. pc27,yx27,lv27): re-read only these '
                    'books into the knowledge already built, leaving the item list and every other source as they are')
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    if args.books_only:
        print('Re-reading ' + args.books_only + '...')
        refresh_books(args.manuals, [k.strip() for k in args.books_only.split(',') if k.strip()])
        return
    print('Reading the books...')
    sources, chunks, raw = build_book(args.manuals)
    if not chunks:
        sys.exit('No book text was read. Check --manuals and that pdftotext is installed.')
    print('Reading the price-book data and checking it against the newer book...')
    catalog, sizes = build_catalog(raw)
    special = build_special()
    print('Writing...')
    write('book.json', {'chunks': chunks}, gz=True)
    write('catalog.json', catalog, gz=True)
    write('sizes.json', sizes)
    write('special.json', special)
    write('sources.json', {'built': date.today().isoformat(), 'sources': sources,
                           'counts': {'passages': len(chunks), 'catalog_items': len(catalog['items']),
                                      'special_constructions': len(special)}})
    write_sizes_module(sizes, sources, 'next_year' in catalog)
    print(f'Done: {len(chunks)} passages, {len(catalog["items"])} catalogue items, {len(special)} special constructions.')


if __name__ == '__main__':
    main()
