"""Build four Lulu paperback editions from the committed, linked reading PDF.

    python3 -B book/lulu.py history-dog.pdf site/print

Only the standalone encyclopedia articles vary. Keep the stories, letters,
photographs, and cartoons intact, including references to the other animals.
No connection to Lulu or access to live reader submissions is required.
"""
from argparse import ArgumentParser
from hashlib import sha256
import json
import math
from pathlib import Path

import pymupdf as pdf

if __package__:
    from .letter import background
else:
    from letter import background


# Lulu's product sheet and Book Creation Guide, pp. 13, 23–24:
# https://assets.lulu.com/media/specs/lulu-print-api-spec-sheet.xlsx
# https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf
SKU = '0600X0900.FC.PRE.PB.080CW444.MXX'
WIDTH, HEIGHT, BLEED = 432, 648, 9  # points, US Trade plus 1/8 inch on each edge
SHEET = pdf.Rect(0, 0, WIDTH+2*BLEED, HEIGHT+2*BLEED)
ART = pdf.Rect(9, 45, 441, 621)     # 6 × 8 inches, centered without stretching
DOGS = {'buddy', 'piper'}
ANIMALS = {'helen'}
OMIT = {'dynasty': DOGS | ANIMALS, 'dogs': ANIMALS, 'animals': DOGS, 'all': set()}


def sheet(book, color, width=SHEET.width):
    page = book.new_page(width=width, height=SHEET.height)
    page.set_trimbox(page.rect + (BLEED, BLEED, -BLEED, -BLEED))
    page.set_bleedbox(page.rect)
    page.draw_rect(page.rect, fill=color, color=None)
    return page


def cover(source, count):
    """One wrap. Leave the narrow spine unlettered, with the same green cloth."""
    if not 32 <= count <= 800 or count % 2:
        raise ValueError('Lulu perfect binding requires 32–800 interior pages in pairs.')
    spine = 72 * (count / 444 + .06)
    book = pdf.open()
    page = sheet(book, background(source[0])[0], WIDTH*2 + spine + BLEED*2)
    # Discard the 6 × 8 rules and set new double rules around each 6 × 9 panel.
    # The reading edition can end on either parity, so center the type anew.
    for index, left in ((len(source)-1, BLEED), (0, BLEED+WIDTH+spine)):
        panel = pdf.Rect(left, BLEED, left+WIDTH, BLEED+HEIGHT)
        crop = pdf.Rect(42, 36, 390, 540)
        offset = -3.6 if index % 2 == 0 else 3.6
        x = left + offset
        page.show_pdf_page(crop + (x, 45, x, 45), source, index, clip=crop)
        for inset in (36, 39):
            page.draw_rect(panel + (inset, inset, -inset, -inset),
                           color=pdf.sRGB_to_pdf(0xDCBA79), width=.5)
    return book


def flatten_art(page):
    """Render just the layered or out-of-range prints. Leave type as vectors."""
    images = page.get_image_info()
    masks = [ref for ref, mask, *_ in page.get_images() if mask]
    blend = b'Multiply gs' in page.read_contents()
    if not (masks or blend or any(not 300 <= im['width']*72 / abs(im['transform'][0]) <= 600
                                 for im in images)):
        return
    boxes = [pdf.Rect(im['bbox']) for im in images]
    if masks:  # The globe and the complete mount around each trench portrait.
        boxes = page.get_image_rects(masks[0])
    elif any(r.width > page.rect.width for r in boxes):
        # Six sittings clips the panorama to one square at a time.
        for r in boxes:
            if r.x0 < 0:
                r.x0 += math.ceil(-r.x0 / r.height) * r.height
                r.x1 = r.x0 + r.height
    elif blend:  # Jack and Archie's two overlapping signed snapshots.
        boxes = [boxes[0] | boxes[1]]
    prints = []
    for r in boxes:
        tile = pdf.Rect(r.irect)
        if page.get_text('words', clip=tile):
            raise ValueError(f'Artwork overlaps text on page {page.number+1}')
        bitmap = page.get_pixmap(clip=tile, dpi=312, annots=False)
        prints.append((tile, bitmap.tobytes('jpeg', jpg_quality=83)))
        page.add_redact_annot(tile, fill=False)
    # Work on the in-memory press copy only. Replace the source objects as
    # well as the visible pixels so no soft mask passes through to the printer.
    page.apply_redactions(images=pdf.PDF_REDACT_IMAGE_REMOVE,
                          graphics=pdf.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED,
                          text=pdf.PDF_REDACT_TEXT_NONE)
    for rect, data in prints:
        page.insert_image(rect, stream=data, keep_proportion=False)
    page.clean_contents()
    if blend:
        page.parent.xref_set_key(page.xref, 'Resources/ExtGState/pgf@bmMultiply/BM', '/Normal')


def papers(source, opening):
    """Blank recto, original pages 2 through the globe, then selected articles."""
    # Freeze the source object table before PyMuPDF starts copying from it.
    for index in range(1, opening):
        flatten_art(source[index])
    common = pdf.open()
    sheet(common, background(source[1])[0])
    for index in range(1, opening):
        original = source[index]
        color, folds = background(original)
        page = sheet(common, color)
        for rule in folds:
            y = ART.y0 + rule['rect'].y0
            page.draw_line((0, y), (SHEET.width, y), width=rule['width'], color=rule['color'])
        page.show_pdf_page(ART, source, index)
    return common


def articles(source, opening):
    """Keep each original browser capture, clipping off its web-only next link."""
    pages = {}
    for index in range(opening, len(source)-1):
        page = source[index]
        links = page.get_links()
        prefix = 'https://history.dog/wiki/'
        [slug] = [item['uri'][len(prefix):] for item in links
                  if item.get('uri', '').startswith(prefix)]
        [image] = page.get_images()
        [rect] = page.get_image_rects(image[0])
        following = index+1 if index+1 < len(source)-1 else opening
        # The lower of the links to the next article is the onward bar.
        nav = max(link['from'].y0 for link in links if link.get('page') == following)
        if slug in pages or nav < rect.y0 + .8*rect.height or not rect.y0 < nav < rect.y1:
            raise ValueError(f'Check the encyclopedia navigation on page {index+1}')
        # Use an isolated image so no old folio or hidden PDF annotation is imported.
        image_pdf = pdf.open()
        full = image_pdf.new_page(width=rect.width, height=rect.height)
        full.insert_image(full.rect, stream=source.extract_image(image[0])['image'])
        clip = pdf.Rect(0, 0, rect.width, nav-rect.y0-6)
        pages[slug] = (image_pdf, clip)
    if not (DOGS | ANIMALS | {'petie'}) <= pages.keys():
        raise ValueError('Missing encyclopedia subjects. Rebuild the complete reading edition.')
    return pages


def interior(common, pages, omit):
    book = pdf.open()
    book.insert_pdf(common, links=False, annots=False)
    color = common[0].get_drawings()[0]['fill']
    font = pdf.Font('hebo')
    for slug, (image, clip) in pages.items():
        if slug in omit:
            continue
        page = sheet(book, color)
        width = min(360, 536 * clip.width / clip.height)
        left = (SHEET.width-width)/2
        frame = pdf.Rect(left, 60, left+width, 60+width*clip.height/clip.width)
        page.show_pdf_page(frame, image, 0, clip=clip)
        # Generate the printed folio after filtering, keeping the article URL.
        page.insert_font(fontname='Folio', fontbuffer=font.buffer)
        label = 'HISTORY.DOG/WIKI/' + slug.upper()
        number = str(len(book))
        left = (SHEET.width - font.text_length(label+number, fontsize=9) - 14)/2
        for text, ink in ((label, 0x143B32), (number, 0x90411E)):
            page.insert_text((left, 615), text, fontname='Folio', fontsize=9,
                             color=pdf.sRGB_to_pdf(ink))
            left += font.text_length(text, fontsize=9)+14
    if len(book) % 2:
        sheet(book, color)
    return book


def write_print(book, directory, name):
    data = book.tobytes(garbage=4, deflate=True, no_new_id=True)
    if len(data) >= 14_000_000:
        raise ValueError(f'{name} exceeds the 14 MB publishing budget.')
    filename = f'{name}-{sha256(data).hexdigest()[:12]}.pdf'
    (directory / filename).write_bytes(data)
    return filename


def prepare(source_path, directory):
    data = source_path.read_bytes()
    directory.mkdir(exist_ok=True, parents=True)
    # Retire only previously generated, unmodified assets after a successful build.
    index = directory / 'manifest.json'
    old = json.loads(index.read_text())['variants'] if index.is_file() else {}
    def filenames(versions):
        return {v[key] for v in versions.values() for key in ('interior', 'cover')}
    variants, covers = {}, {}
    with pdf.open(stream=data, filetype='pdf') as source:
        [opening] = [n for _, title, n in source.get_toc() if title == 'The Encyclopedia']
        pages = articles(source, opening)
        with papers(source, opening) as common:
            for name, omit in OMIT.items():
                with interior(common, pages, omit) as book:
                    count = len(book)
                    if count not in covers:
                        with cover(source, count) as wrap:
                            covers[count] = write_print(wrap, directory, f'cover-{count}')
                    variants[name] = dict(page_count=count, cover=covers[count],
                                          interior=write_print(book, directory, name),
                                          articles=[slug for slug in pages if slug not in omit])
    manifest = dict(version=sha256(data).hexdigest()[:12], pod_package_id=SKU, variants=variants)
    (directory / 'manifest.json').write_text(json.dumps(manifest, indent=2)+'\n', encoding='utf-8')
    for name in filenames(old) - filenames(variants):
        item = directory / name
        if item.parent == directory and item.is_file() and not item.is_symlink():
            if name.endswith('-'+sha256(item.read_bytes()).hexdigest()[:12]+'.pdf'):
                item.unlink()
    return manifest


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    for name, edition in prepare(args.input, args.output)['variants'].items():
        print(name, edition['page_count'], edition['interior'], edition['cover'])
