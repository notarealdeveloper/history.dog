"""Lulu US Trade, 80 lb coated white, 444 pages/inch. All PDF dimensions in points.

https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf
https://help.lulu.com/en/support/solutions/articles/64000308572
"""
from math import ceil, floor, isfinite
from pathlib import Path

import pymupdf as pdf


INCH = 72
WIDTH, HEIGHT = 6 * INCH, 9 * INCH
BLEED = .125 * INCH
DPI = 360
MIN_PAGES = {"paperback": 32, "hardcover": 24}
MAX_PAGES = 800

# Upper endpoints in the manufacturer's casewrap table, Book Creation Guide p. 14.
# After the first two boards the widths increase by 1/16 in at each step.
CASE_BOUNDS = (84, 140, 168, 194, 222, 250, 278, 306, 334, 360, 388, 416, 444,
               472, 500, 528, 556, 582, 610, 638, 666, 694, 722, 750, 778, 799, 800)


def page_issues(count, binding):
    minimum = MIN_PAGES[binding]
    if count % 2 or not minimum <= count <= MAX_PAGES:
        return [f"Lulu requires an even number of interior pages between {minimum} and {MAX_PAGES} "
                f"for this {binding}. This edition has {count}."]
    return []


def spine(count, binding):
    """Return inches, including a provisional minimum board for short proofs."""
    if binding == "paperback":
        return count / 444 + .06
    if binding != "hardcover":
        raise ValueError("Unknown binding")
    index = next(i for i, stop in enumerate(CASE_BOUNDS) if count <= stop)
    return (.25, .5)[index] if index < 2 else (index + 8) / 16


def geometry(count, binding, dimensions=None):
    if not 0 < count <= MAX_PAGES:
        raise ValueError("Edition exceeds Lulu's maximum page count")
    case = binding == "hardcover"
    wrap = .75 * INCH if case else BLEED
    panel = WIDTH + (BLEED if case else 0)
    spine_pt = spine(count, binding) * INCH
    w, h = 2 * (panel + wrap) + spine_pt, HEIGHT + 2 * (BLEED if case else 0) + 2 * wrap
    # Lulu returns whole points for the finished paperback sheet. Keep
    # panel and bleed sizes fixed and absorb the sub-point delta at the spine.
    if not case:
        rounded = floor(w+.5)
        spine_pt += rounded-w
        w = rounded
    if dimensions:
        # Only a matching Lulu cover-dimensions response may override rounding.
        dw, dh = dimensions
        if not all(isfinite(x) for x in dimensions) or abs(w - dw) > 2 or abs(h - dh) > 2:
            raise ValueError("The supplied cover dimensions do not match this 6 × 9 edition")
        spine_pt += dw - w
        w, h = dw, dh
    return dict(width=w, height=h, spine=spine_pt, wrap=wrap, hinge=.25*INCH if case else 0,
                panelWidth=panel, unit="pt")


def gutter(pages):
    """Increase the binding margin with page count, Book Creation Guide p. 9."""
    return INCH * (.70 if pages <= 150 else 1 if pages <= 400 else 1.125 if pages <= 600 else 1.25)


def flatten(source, destination: Path, bleed=0):
    """Render the approved pages in one RGB layer, with no interactive PDF objects.

    The reading copy stays vector and searchable. Extend each page's actual
    paper colour into the bleed, keeping the entire trim rectangle intact.
    """
    with pdf.open() as out:
        for page in source:
            box = page.rect
            raster = page.get_pixmap(dpi=DPI, alpha=False)
            if bleed:
                base = raster.pixel(0, 0)
                offset = round(bleed*DPI/INCH)
                box += (-bleed, -bleed, bleed, bleed)
                bounds = pdf.IRect(0, 0, ceil(box.width*DPI/INCH), ceil(box.height*DPI/INCH))
                background = bytes(base) * (bounds.width * bounds.height)
                paper = pdf.Pixmap(pdf.csRGB, bounds.width, bounds.height, background, False)
                del background
                raster.set_origin(offset, offset)
                paper.copy(raster, raster.irect)
                raster = paper
                del paper
            target = out.new_page(width=box.width, height=box.height)
            # PDF media dimensions have sub-pixel precision. MuPDF rounds the
            # raster up to a whole pixel, including the solid outer bleed.
            target.insert_image(target.rect, stream=raster.tobytes("jpeg", jpg_quality=96),
                                keep_proportion=False)
            del raster
        out.save(destination, garbage=3, deflate=True)


def preflight(path, count, width, height):
    """Reject wrong media boxes, missing pages, transparency and under-resolution."""
    with pdf.open(path) as doc:
        if doc.needs_pass or len(doc) != count:
            raise ValueError(f"Invalid page count or protection in {path.name}")
        for i, page in enumerate(doc, 1):
            images = page.get_images()
            w, h = page.rect.width, page.rect.height
            if (abs(w-width) > .01 or abs(h-height) > .01 or len(images) != 1 or images[0][1]
                    or page.get_links() or page.get_fonts() or page.first_annot
                    or not all(300 <= density <= 600 for density in
                               (images[0][2]*INCH/w, images[0][3]*INCH/h))):
                raise ValueError(f"Preflight failed for {path.name} page {i}")
