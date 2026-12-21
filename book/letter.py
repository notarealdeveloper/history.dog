#!/usr/bin/env python3
"""Prepare The Russell Dynasty for a copy shop. Requires PyMuPDF.

Run python3 letter.py history-dog.pdf history-dog-letter.pdf.
Print at 100% on US Letter, duplex on long edge. Trim to 6 × 8 inches.
Preserves vector text and photographs, strips web links, and adds 1/8 inch
of matching bleed. On odd-length inputs, inserts a plain inside back cover.
"""
from argparse import ArgumentParser
from pathlib import Path
import fitz

ART = fitz.Rect(0, 0, 432, 576)
SHEET = fitz.Rect(0, 0, 612, 792)
TRIM = fitz.Rect(90, 108, 522, 684)
BLEED = fitz.Rect(81, 99, 531, 693)


def background(page):
    """Read the TeX pagecolor rectangle and any folds crossing the edges."""
    if page.rotation or any(abs(a-b) > .01 for a, b in zip(page.rect, ART)):
        raise ValueError(f'Expected an upright 6 × 8 inch page at page {page.number+1}')
    paths = page.get_drawings()
    if not paths or not paths[0]['fill'] or not paths[0]['rect'].contains(ART):
        raise ValueError(f'No full-page TeX background at page {page.number+1}')
    folds = [d for d in paths if d['type'] == 's' and d['rect'].height < .01
             and d['rect'].x0 <= .02 and d['rect'].x1 >= ART.width-.02]
    return paths[0]['fill'], folds


def add_sheet(book, color, folds):
    dest = book.new_page(width=SHEET.width, height=SHEET.height)
    dest.set_trimbox(TRIM)
    dest.set_bleedbox(BLEED)
    dest.draw_rect(BLEED, color=None, fill=color)
    for rule in folds:
        y = TRIM.y0 + rule['rect'].y0
        dest.draw_line((BLEED.x0, y), (BLEED.x1, y),
                       width=rule['width'], color=rule['color'])
    marks = dest.new_shape()
    for x, dx in ((TRIM.x0, -1), (TRIM.x1, 1)):
        for y, dy in ((TRIM.y0, -1), (TRIM.y1, 1)):
            marks.draw_line((x+dx*13, y), (x+dx*32, y))
            marks.draw_line((x, y+dy*13), (x, y+dy*32))
    marks.finish(width=.35, color=(0,), closePath=False)
    marks.commit()
    return dest


def check_edges(page):
    """Stop on unexpected edge artwork rather than put a mismatched bleed in print."""
    proof = page.get_pixmap(clip=BLEED, annots=False)
    w, h = proof.width, proof.height
    def check(x, y, u, v):
        if any(abs(a-b) > 3 for a, b in zip(proof.pixel(x,y), proof.pixel(u,v))):
            raise ValueError(f'Check edge at {x},{y} on page {page.number+1}')
    for y in range(9, h-9):
        check(5,y,10,y)
        check(w-6,y,w-11,y)
    for x in range(9, w-9):
        check(x,5,x,10)
        check(x,h-6,x,h-11)


def prepare(src, out):
    if src.resolve() == out.resolve():
        raise ValueError('Keep the original as a separate file')
    with fitz.open(src) as original, fitz.open() as book:
        book.set_metadata(dict(title='The Russell Dynasty — print on US Letter at 100%',
                               author=original.metadata.get('author',''),
                               subject='Duplex, long edge. Trim each sheet to 6 × 8 inches.'))
        size = len(original)
        for page in original:
            if page.number == size-1 and size % 2:
                add_sheet(book, background(original[1])[0], [])
                print('Added a plain inside back cover for duplex printing.')
            letter = add_sheet(book, *background(page))
            letter.show_pdf_page(TRIM, original, page.number)
            check_edges(letter)
        book.save(out, garbage=3, deflate=True)
        print(f'{len(book)} pages, {len(book)//2} sheets. All edges checked. Output: {out}')


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    prepare(args.input, args.output)
