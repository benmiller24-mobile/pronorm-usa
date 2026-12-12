#!/usr/bin/env python3
"""Read the order lines of a Pronorm spec book (sales manual PDF) by position on the page.

Every price page of the book is a table: description | ! | width | door | order number | price columns.
The price columns are named in a header row ("N 0 1 2 ... 10" for price groups, "N K KS LU ..." for
prices by material) and a price belongs to the column it is printed under. A row can skip columns
(Y-line has no price group 5; a unit may exist only in some groups), so prices must never be
assigned by counting from the left. This reader takes the word boxes from the PDF (PyMuPDF) and
assigns each price to the header label it sits under.

    python3 scripts/pricebook_reader.py book.pdf pc out.json      # dump the rows of one book

Requires: pymupdf.
"""
import bisect
import collections
import json
import re
import sys

import pymupdf

NUM = re.compile(r'^\d{1,6}(?:[.,]\d{1,2})?$')
LABEL = re.compile(r'^(?:N|\d{1,2}|[A-Z]{1,2}\d{0,2}(?:/[A-Z]\d?)?)$')
HEADER_WORDS = {'Planning', 'and', 'order', 'number', 'no.', 'classified', 'by', 'material', 'Price', 'groups', 'cm', 'N'}
DOORS = ('L/R', 'L', 'R')
ROW_GAP = 2.4  # points between text baselines that still count as one row
SKU_OK = re.compile(r'^[A-Z0-9][A-Z0-9 /.,+\-]*$')
STANDARD = re.compile(r'^[A-Z]{1,8}(?: [A-Z]{1,5})? ?\d{1,4}(?:-\d{1,4}){1,4}(?:-[A-Z]{1,3})?$')


def is_echo(token):
    """The 2027 books repeat each order number as hidden text glued to its plain copy: "U30-38-30U303830", "SB6SB6"."""
    if len(token) < 5 or not token[0].isupper():
        return False
    strip = lambda s: re.sub(r'[-,. ]', '', s)
    plain = strip(token)
    if len(plain) % 2 or len(plain) < 6:
        return False
    half, seen = len(plain) // 2, 0
    for i, ch in enumerate(token):
        if ch not in '-,. ':
            seen += 1
        if seen == half:
            return strip(token[:i + 1]) == strip(token[i + 1:])
    return False


def page_rows(page):
    """Words of the page grouped into rows by baseline, each row sorted left to right."""
    words = [(w[0], w[1], w[2], w[3], w[4]) for w in page.get_text('words')]
    words.sort(key=lambda w: ((w[1] + w[3]) / 2, w[0]))
    rows, cur, cy = [], [], None
    for w in words:
        y = (w[1] + w[3]) / 2
        if cy is None or y - cy > ROW_GAP:
            if cur:
                rows.append(sorted(cur))
            cur, cy = [w], y
        else:
            cur.append(w)
            cy = (cy * (len(cur) - 1) + y) / len(cur)
    if cur:
        rows.append(sorted(cur))
    return rows


def find_header(row):
    """A header row of price columns -> (price type, [(label, centre x)]) or None."""
    n = [w for w in row if w[4] == 'N']
    if not n:
        return None
    if all(w[4] in ('!', 'N', 'cm', 'no.', 'order', 'number') for w in row):
        # a table with one price column (special constructions, merchandise, spare parts): the price does not depend on a group
        return 'price_group', [('N', (n[0][0] + n[0][2]) / 2)]
    start = n[0][0]
    labels = [(w[4], (w[0] + w[2]) / 2) for w in row if w[0] >= start - 0.5]
    if len(labels) < 3 or any(not LABEL.match(t) for t, _ in labels):
        return None
    rest = [t for t, _ in labels[1:]]
    if len(set(rest)) != len(rest):
        return None
    ptype = 'price_group' if all(t.isdigit() for t in rest) else 'material'
    return ptype, labels


def looks_like_echo(token):
    """Hidden repeats that are not exact ("MP-LS-KORPUS-1MPLSKORPUS", "UY75-76-01UY757751"): the letter prefix comes twice."""
    if is_echo(token):
        return True
    m = re.match(r'^([A-Z]{2,8})[\d-]', token)
    if not m or ' ' in token:
        return False
    plain = re.sub(r'[-,.]', '', token)
    return plain.count(re.sub(r'-', '', m.group(1))) >= 2 and len(token) >= 12


def clean_sku(text):
    """Order number as printed, without the footnote marks that follow it."""
    star = text.endswith('*') or '■' in text
    text = re.sub(r'[\s*■▪●]+$', '', text).strip()
    return text, star


def page_rules(page):
    """The y positions of the rules drawn right across the table. Pronorm rules off every block of a price page
    (one illustration, its description, its order rows, its closing remarks), so a rule tells which block a line of
    description belongs to. The shorter lines that box a remark beside the order rows ("Not available in: ...")
    start at the width column and are not block rules."""
    lines = []
    for d in page.get_drawings():
        for it in d['items']:
            if it[0] == 'l':
                a, b = it[1], it[2]
                if abs(a.y - b.y) < 0.6 and abs(a.x - b.x) > 100:
                    lines.append(((a.y + b.y) / 2, abs(a.x - b.x)))
            elif it[0] in ('re', 'qu'):
                r = it[1] if it[0] == 're' else it[1].rect
                if r.height < 1.5 and r.width > 100:
                    lines.append(((r.y0 + r.y1) / 2, r.width))
    if not lines:
        return []
    span = max(w for _, w in lines)
    return sorted({round(y, 1) for y, w in lines if w >= 0.8 * span})


def parse_book(pdf, tag):
    """All order rows of a book. `tag` is 'pc', 'yx' or 'lv'."""
    doc = pymupdf.open(pdf)
    out, stats = [], collections.Counter()
    for pno in range(len(doc)):
        page = doc[pno]
        if page.get_text().count('....') > 25:  # contents and order-number index
            stats['index_pages'] += 1
            continue
        rows = page_rows(page)
        rules = None  # read only on pages that turn out to hold a price table
        if not rows:
            continue
        top = sorted(w for r in rows for w in r if (w[1] + w[3]) / 2 < 33)
        title_words = [w[4] for w in top]
        marker = []
        while title_words and re.fullmatch(r'[PCYX]\+?|-|P/C', title_words[-1]):
            marker.insert(0, title_words.pop())
        title = ' '.join(title_words)
        # the line under the page title names what the page lists ("Visible sides", "Panel material")
        sub = ' '.join(w[4] for w in sorted((w for r in rows for w in r if 33 <= (w[1] + w[3]) / 2 < 52), key=lambda w: (round(w[1]), w[0])))
        if re.search(r'Description|Planning|Width', sub):
            sub = ''
        head_text = ' '.join(w[4] for r in rows[:8] for w in r)
        ptype = cols = None
        sku_x = width_x = door_x = bang_x = desc_x = None
        height = None
        m = re.search(r'Carcase height (\d{3,4}) mm', head_text)
        if m:
            height = int(m.group(1))
        group = None       # the description block the current rows belong to
        pending = []       # description lines printed above the first order row of the next block
        cur_iv = None      # which ruled block of the page the current row is in
        iv_groups = []     # the description blocks that have order rows in that ruled block

        def close_block():
            # Lines left over when a ruled block ends were printed under its last order row ("Price per m²",
            # "minimum calculation area = 0.45 m²"): they close that block and say nothing about the next one.
            nonlocal pending
            if pending and iv_groups:
                g = iv_groups[-1]  # the rows right above the remark; earlier rows of the block may be other items
                g['desc'].extend(pending)
                g['other'].extend(pending)
                for g in iv_groups:  # kept apart for every row of the block: "Price per m²" covers all its sizes
                    g['rem'] = list(pending)
                pending = []
        last_y = None      # last row that belonged to the current block
        prev_order_y = None
        table = 0
        for row in rows:
            y = sum((w[1] + w[3]) / 2 for w in row) / len(row)
            line = ' '.join(w[4] for w in row)
            m = re.search(r'Carcase height (\d{3,4}) mm', line)
            if m:
                height = int(m.group(1))
            # the table head ("Description | Width | Door | Planning and order number | ..."): only there do these
            # words mark columns; the same words occur in running text ("Planning depth 680 mm", "Door left")
            words = [w[4] for w in row]
            is_head = any(a == 'Planning' and b == 'and' for a, b in zip(words, words[1:]))
            for w in row:
                if is_head and w[4] == 'Planning':
                    sku_x = w[0]
                elif is_head and w[4] == 'Width':
                    width_x = w[0]
                elif is_head and w[4] == 'Door':
                    door_x = w[0]
                elif is_head and w[4] == 'Description':
                    desc_x = w[0]
                elif w[4] == '!' and len(row) <= 2:
                    bang_x = w[0]
            if is_head:
                continue
            h = find_header(row)
            if h:
                ptype, cols = h
                first = cols[0][1]
                if sku_x is None or sku_x > first - 30:
                    sku_x = first - 69
                close_block()
                group, prev_order_y, pending, last_y = None, None, [], None
                cur_iv, iv_groups = None, []
                table += 1
                continue
            if not cols:
                continue
            if rules is None:
                rules = page_rules(page)
            iv = bisect.bisect_left(rules, y)
            if iv != cur_iv:
                # a rule ends the block above it: nothing printed under the rule continues that block's description
                close_block()
                cur_iv, iv_groups = iv, []
                # nothing carries over a rule: a block without order rows is a note of its own, not a heading
                group, prev_order_y, last_y, pending = None, None, None, []
            first_col = cols[0][1] - 4
            wx = width_x if width_x is not None else sku_x - 46
            dx = desc_x if desc_x is not None else wx - 141
            bx = bang_x if bang_x is not None else wx - 13
            sku_words = [w for w in row if sku_x - 5 <= w[0] < first_col - 8 and not looks_like_echo(w[4])]
            desc_words, flags = [], []
            for w in row:
                if w[0] < dx - 4 or w[0] >= wx - 5:
                    continue
                if w[0] >= bx - 8 and re.fullmatch(r'[A-Z0-9]{1,3}', w[4]):
                    flags.append(w[4])
                else:
                    desc_words.append(w[4])
            desc = ' '.join(desc_words)
            lead_width = None
            while len(sku_words) > 1 and re.fullmatch(r'\d{1,4}(?:,\d)?', sku_words[0][4]):
                lead_width = sku_words.pop(0)[4]  # a width printed so far right that it starts in the order-number column
            sku, star = clean_sku(' '.join(w[4] for w in sku_words))
            is_order = bool(sku_words) and not all(w[4] in HEADER_WORDS for w in sku_words) and bool(SKU_OK.match(sku)) \
                and bool(re.search(r'[A-Z]', sku)) and bool(re.search(r'[\d-]', sku)) and len(sku) <= 28 \
                and not re.match(r'^\d+x\b', sku)
            prices, far, words_in_prices = {}, [], 0
            if is_order:
                for w in row:
                    if w[0] < first_col - 8:
                        continue
                    t = w[4]
                    if t in ('-', '–'):
                        continue
                    if not NUM.match(t):
                        words_in_prices += 1
                        continue
                    cx = (w[0] + w[2]) / 2  # a price sits centred about 4 pt right of the centre of its column label
                    label, lx = min(cols, key=lambda c: abs(c[1] + 4 - cx))
                    if abs(lx + 4 - cx) > 8.5 or label in prices:
                        far.append(t)
                        continue
                    prices[label] = float(t.replace(',', '.')) if not t.isdigit() else int(t)
                if words_in_prices >= 2 and not prices and len(cols) > 1:
                    is_order = False  # running text that happens to start in the order-number column
                if not prices and not STANDARD.match(sku):
                    is_order = False  # a code or note printed in the order-number column, not an item
            if not is_order:
                # description and notes: of the block above, or the heading of the block that follows a gap
                if group is not None and desc and last_y is not None and y - last_y > 16:
                    group = None
                if group is None:
                    if desc:
                        pending.append(desc)
                    continue
                last_y = y
                if group is not None:
                    if desc:
                        group['desc'].append(desc)
                        group['other'].append(desc)
                    note = ' '.join(w[4] for w in row if w[0] >= wx - 5)
                    if note and re.match(r'^\*?(Not )?[Aa]vailable in', note) or (group['notes'] and note and group['open_note']):
                        group['notes'].append(note)
                        group['open_note'] = note.rstrip().endswith(',')
                    else:
                        group['open_note'] = False
                continue
            gap = None if prev_order_y is None else y - prev_order_y
            starts = group is None or (desc and (gap is None or gap >= 20 or (gap >= 12.6 and desc[:1].isupper())))
            if starts:
                group = {'desc': list(pending), 'other': list(pending), 'notes': [], 'open_note': False, 'rows': 0, 'own': 0, 'id': f'{tag}:{pno + 1}:{table}:{round(y)}', 'blk': f'{tag}:{pno + 1}:{table}:{cur_iv}'}
                pending = []
                iv_groups.append(group)
            if desc:
                group['desc'].append(desc)
            group['rows'] += 1
            group['own'] += bool(desc)
            prev_order_y = last_y = y
            width = door = None
            for w in row:
                if wx - 6 <= w[0] < (door_x if door_x is not None else sku_x) - 2 and re.fullmatch(r'\d{1,3}(?:,\d)?', w[4]):
                    width = w[4]
                if door_x is not None and door_x - 4 <= w[0] < sku_x - 5 and w[4] in DOORS:
                    door = w[4]
            if width is None and lead_width and re.fullmatch(r'\d{1,3}(?:,\d)?', lead_width):
                width = lead_width
            out.append({'book': tag, 'pg': pno + 1, 'y': round(y), 'sku': sku, 'pt': ptype, 'p': prices, 'cols': [c[0] for c in cols],
                        'w': width, 'dr': door, 'h': height, 'title': title, 'sub': sub[:80], 'head': head_text[:400], 'marker': ' '.join(marker), 'flags': flags,
                        'far': far, 'star': star, 'own': desc, 'group': group})
            stats['order_rows'] += 1
            stats['priced'] += bool(prices)
        close_block()
    # resolve the shared description blocks into text
    for r in out:
        g = r.pop('group')
        own = r.pop('own')
        listing = len(r['cols']) == 1 or re.search(r'Spare parts|Merchandise', r['title'])
        if listing and g['rows'] >= 2 and g['own'] >= 0.8 * g['rows']:
            # a list where every row describes itself (spare-part fronts by size, merchandise): the row's own text
            extra = ', '.join(dict.fromkeys(g['other']))
            r['d'] = own + (f', {extra}' if extra and len(extra) <= 90 else '') if own else extra
        else:
            # a unit shown once with its description beside several widths: the block is shared by its rows
            r['d'] = ', '.join(dict.fromkeys(x for x in g['desc'] if x))
        r['note'] = ' '.join(g['notes'])
        r['rem'] = ', '.join(g.get('rem', []))[:200]
        r['blk'] = g['blk']  # the ruled block of the page the row is printed in
        r['gid'] = g['id']
    return out, stats


if __name__ == '__main__':
    pdf, tag, dest = sys.argv[1:4]
    rows, stats = parse_book(pdf, tag)
    json.dump(rows, open(dest, 'w'))
    print(tag, dict(stats))
