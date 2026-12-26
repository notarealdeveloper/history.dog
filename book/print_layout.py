"""Compositor for US Trade editions. All variable text goes through PDF glyph drawing."""
from functools import lru_cache
from html import unescape
import json
from pathlib import Path
import re
import subprocess

import pymupdf as pdf

from lulu import WIDTH, HEIGHT, gutter
from web import bookends

PINE, RUST, BRASS, PAPER, INK, BLUE, STATIONERY = [
    tuple(v / 255 for v in bytes.fromhex(rgb)) for rgb in
    ("143B32", "90411E", "DCBA79", "FCF7EB", "30261E", "243E60", "F4EAD1")
]
# TeX writes five decimal places for the cloth. Match the embedded PDF
# exactly so the imported panels have no visible colour seam.
CLOTH = tuple(round(c, 5) for c in PINE)
REGULAR, ITALIC, BOLD, LABEL = ("EBGaramond-Regular", "EBGaramond-Italic",
                               "EBGaramond-SemiBold", "texgyreheros-bold")
ARCHIVE = "From The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive"
ROOT = Path(__file__).resolve().parents[1]


@lru_cache(maxsize=4)
def font(name):
    path = subprocess.check_output(["kpsewhich", name + ".otf"], text=True).strip()
    return pdf.Font(fontfile=path)


def text(page, x, baseline, value, size=14, face=REGULAR, color=INK, align="center", limit=None):
    """Single line. Use real font advances for alignment and long multi-part names."""
    if not value:
        return
    f = font(face)
    w = f.text_length(value, fontsize=size)
    if limit and w > limit:
        size *= limit / w
        w = limit
    x -= {"left":0, "center":.5, "right":1}[align] * w
    writer = pdf.TextWriter(page.rect)
    writer.append((x, baseline), value, font=f, fontsize=size)
    writer.write_text(page, color=color)


def lines(value, face, size, width):
    """Wrap at word boundaries or, for an unbroken word, at the last fitting glyph."""
    f = font(face)
    for row in value.split("\n"):
        current = ""
        for word in row.split():
            candidate = (current + " " + word).strip()
            if f.text_length(candidate, fontsize=size) <= width:
                current = candidate
                continue
            if current:
                yield current
            current = ""
            for ch in word:
                if f.text_length(current + ch, fontsize=size) > width:
                    yield current
                    current = ""
                current += ch
        yield current


def paragraph(page, rect, value, face=REGULAR, size=16, color=INK, minimum=10):
    if not value:
        return
    for point in range(size, minimum - 1, -1):
        rows = list(lines(value, face, point, rect.width))
        if len(rows) * point * 1.24 <= rect.height:
            break
    else:
        raise ValueError("This text has too many lines for its frame. Use fewer line breaks.")
    baseline = (rect.y0 + rect.y1) / 2 + point * .29 - (len(rows)-1) * point * .62
    for row in rows:
        text(page, (rect.x0+rect.x1)/2, baseline, row, point, face, color, limit=rect.width)
        baseline += point * 1.24


def rule(page, x, y, radius, color=BRASS, weight=.65):
    page.draw_line((x-radius, y), (x+radius, y), color=color, width=weight)


def title(page, x, y, width, color):
    first, last = "The Russell ", "Dynasty"
    advance = font(REGULAR).text_length(first, 1) + font(ITALIC).text_length(last, 1)
    size = min(39, width/advance)
    start = x - advance * size / 2
    text(page, start, y, first, size, REGULAR, color, "left")
    text(page, start + font(REGULAR).text_length(first, size), y, last, size, ITALIC, color, "left")


def credit(page, x, y, color):
    text(page, x, y, "From The Hancock Mahan Clegg", 15, REGULAR, color)
    text(page, x, y+17, "Myles Wilkes Tillotson", 15, REGULAR, color)
    text(page, x, y+38, "F A M I L Y   A R C H I V E", 8, LABEL, color)


def cloth(page, source, cfg, art, front, x, trim_y, frame, inset):
    """Use the illustrated edition's typesetting at its original aspect ratio."""
    panel = pdf.Rect(x-frame/2, trim_y+inset, x+frame/2, trim_y+HEIGHT-inset)
    for n in (0, 3):
        page.draw_rect(panel+(n,n,-n,-n), color=BRASS, width=.5)
    if not front or (cfg["cover"] == "original" and not cfg["subtitle"]):
        # Import one complete panel inside its rules, including the signed
        # Petie print or Yogi's quotation and the archive imprint. The extra
        # inch of cloth surrounds the art, without stretching the portrait.
        index = 0 if front else len(source)-1
        sheet = source[index]
        cx = sheet.rect.width/2 + (3.6 if front else -3.6)
        clip = pdf.Rect(cx-165, 32, cx+165, sheet.rect.height-32)
        shift = pdf.Matrix(1, 0, 0, 1, x-cx, trim_y+(HEIGHT-sheet.rect.height)/2)
        page.show_pdf_page(clip * shift, source, index, clip=clip)
        if not front:
            for mark in sheet.get_links():
                if mark.get("uri") == "https://history.dog/":
                    link(page, mark["from"] * shift, mark["uri"])
        return

    # Leave room for an optional subtitle and the reader's chosen portrait.
    text(page, x, trim_y+71, "W A X H A W ,   N O R T H   C A R O L I N A", 8, LABEL, BRASS)
    title(page, x, trim_y+137, frame-25, PAPER)
    paragraph(page, pdf.Rect(x-frame/2+18,trim_y+146,x+frame/2-18,trim_y+204),
              cfg["subtitle"], ITALIC, 18, BRASS)
    image = pdf.Pixmap(str(art))
    picture = min(frame*.78, 240, max(image.width,image.height)*72/300)
    y = trim_y + HEIGHT/2 + (34 if cfg["subtitle"] else 6)
    page.insert_image(pdf.Rect(x-picture/2,y-picture/2,x+picture/2,y+picture/2), pixmap=image)
    credit(page, x, trim_y+HEIGHT-108, BRASS)


def add_covers(doc, source, cfg, art, toc):
    """Add two unnumbered leaves only to the digital reading copy."""
    for front in (True, False):
        page = doc.new_page(pno=0 if front else -1, width=WIDTH, height=HEIGHT)
        page.draw_rect(page.rect, color=None, fill=CLOTH)
        # Reproduce the illustrated edition's wider inner margin.
        center = WIDTH/2 + (8.5 if front else -8.5)
        cloth(page, source, cfg, art, front, center, 0, WIDTH-51, 17)
    doc.set_toc([[1, "Front cover", 1], *[[level, title, n+1] for level, title, n in toc],
                 [1, "Back cover", len(doc)]])
    doc.set_page_labels([dict(startpage=0, prefix="Front cover"),
                         dict(startpage=1, style="D", firstpagenum=1),
                         dict(startpage=len(doc)-1, prefix="Back cover")])


def wraparound(source, cfg, geo, art):
    doc = pdf.open()
    w, h, wrap = geo["width"], geo["height"], geo["wrap"]
    page = doc.new_page(width=w, height=h)
    page.draw_rect(page.rect, color=None, fill=CLOTH)
    # Keep the double rules and artwork clear of turn-ins and hinges.
    inset = 37
    edge = wrap + inset
    joint = (w-geo["spine"])/2 - geo["hinge"] - inset
    x = (edge + joint)/2
    for front, center in ((False, x), (True, w-x)):
        cloth(page, source, cfg, art, front, center, (h-HEIGHT)/2, joint-edge, inset)
    return doc


def link(page, area, target):
    if isinstance(target, int):
        page.insert_link(dict(kind=pdf.LINK_GOTO, page=target-1, to=pdf.Point(0, 0), **{"from":area}))
    elif target.startswith("https://history.dog/"):
        page.insert_link({"kind":pdf.LINK_URI, "from":area, "uri":target})


def heading(page, box, running, number, target):
    # The inner label leads back to the contents. Folios sit at the outer edge.
    left, right = (running.upper(), str(number)) if number % 2 else (str(number), running.upper())
    text(page, box.x0, 45, left, 8.5, LABEL, PINE if number%2 else RUST, "left", box.width-25)
    text(page, box.x1, 45, right, 8.5, LABEL, RUST if number%2 else PINE, "right", box.width-25)
    rule(page, (box.x0+box.x1)/2, 52, box.width/2, RUST, .45)
    link(page, pdf.Rect(box.x0,32,box.x1,54), target)


def manuscript(page, box, item, source, number, contents):
    n = item["src"]
    sheet = source[n-1]
    letter = item.get("letter")
    marks = sheet.get_links()
    furniture = any(x.get("nameddest") == "contents" and x["from"].y0 < 34 for x in marks)
    if letter:
        page.draw_rect(page.rect, color=None, fill=STATIONERY)
        furniture = False
    if furniture:
        # Repair the previous folio in the actual text layer as well as on screen.
        sheet.add_redact_annot(pdf.Rect(0,0,sheet.rect.width,48), fill=PAPER)
        sheet.apply_redactions(images=0, graphics=0)
    # Preserve the manuscript's scale and aspect ratio within the new gutter.
    # Mounted portraits and comics have fewer source pixels than the full prints.
    scale = min(box.width/338.4, .975)
    for image in sheet.get_image_info():
        a,b,c,d,_,_ = image["transform"]
        scale = min(scale, image["width"]*72/(300*(a*a+b*b)**.5),
                    image["height"]*72/(300*(c*c+d*d)**.5))
    if letter:
        scale = min(scale, box.width / 360)
    cx, cy = (box.x0+box.x1)/2, HEIGHT/2
    left = cx - (216 + (3.6 if n%2 else -3.6)) * scale
    top = cy - 288*scale
    target = pdf.Rect(left, top, left+432*scale, top+576*scale)
    page.show_pdf_page(target, source, n-1)
    if furniture:
        heading(page, box, item["running"], number, contents)
    for mark in marks:
        if furniture and mark["from"].y0 < 34:
            continue
        if mark["kind"] == pdf.LINK_URI:
            dest = mark["uri"]
        elif mark.get("nameddest") == "contents":
            dest = contents
        elif mark.get("nameddest", "").startswith("Hfootnote.") and mark.get("page") == n-1:
            area = mark["from"] * pdf.Matrix(scale,0,0,scale,left,top)
            point = pdf.Point(box.x0, top+(sheet.rect.height-mark["to"].y)*scale)
            page.insert_link({"kind":pdf.LINK_GOTO, "from":area, "page":number-1, "to":point})
            continue
        else:
            continue
        area = mark["from"] * pdf.Matrix(scale,0,0,scale,left,top)
        link(page, area, dest)
    if not furniture and item["kind"] == "paper":
        text(page, box.x1 if number%2 else box.x0, HEIGHT-39, str(number), 8, LABEL, RUST)


def list_rows(page, box, top, rows, step):
    for row, (label, destination) in enumerate(rows):
        y = top + step*row
        text(page, box.x0, y, label, min(16,step*.72), REGULAR, INK, "left", box.width-27)
        text(page, box.x1, y, str(destination), 11, LABEL, RUST, "right")
        rule(page, (box.x0+box.x1)/2, y+5, box.width/2, BRASS, .32)
        link(page, pdf.Rect(box.x0, y-step+5, box.x1, y+5), destination)


def contents_page(page, box, pages):
    text(page, box.x0, 90, "The family papers", 30, BOLD, PINE, "left")
    rule(page, (box.x0+box.x1)/2, 105, box.width/2, RUST)
    rows = [(part["title"], n) for n,part in enumerate(pages,1)
            if part.get("key") and part["key"]!="contents" and not part.get("child")]
    list_rows(page, box, 147, rows, min(31, 330/len(rows)))
    paragraph(page, pdf.Rect(box.x0,490,box.x1,551),
              unescape(bookends()["surnames"]), ITALIC, 12, RUST)


def index_page(page, box, ids, family, targets, build):
    x = (box.x0+box.x1)/2
    text(page, x, 107, "The Encyclopedia", 29, BOLD, PINE)
    rule(page, x, 121, 41)
    size = min(186, 380 - 22*len(ids))
    frame = pdf.Rect(x-size/2,142,x+size/2,142+size)
    page.insert_image(frame, filename=str(build/"wiki/globe.png"))
    link(page, frame, targets["dog:"+ids[0]])
    list_rows(page, box, 176+size, [(family[s]["name"], targets["dog:"+s]) for s in ids], 22)


def article_image(page, box, build, item, targets):
    slug = item["slug"]
    stem = build/"wiki"/slug
    end = json.loads(stem.with_suffix(".print.json").read_text())["articleBottom"]
    image = pdf.Pixmap(str(stem.with_suffix(".png")))
    if not .5 < end <= 1:
        raise ValueError("Check the article navigation for " + slug)
    # Only the complete book's navigation is replaced. The article, its pictures and
    # every reference are taken from the same approved screenshot as the book.
    height = round(image.height * end)
    body = pdf.Pixmap(pdf.csRGB, pdf.IRect(0,0,image.width,height), False)
    body.copy(image, body.irect)
    scale = min(box.width/body.width, (HEIGHT - 135)/height, 72/300)
    left = (box.x0+box.x1-body.width*scale)/2
    top = 65
    page.insert_image(pdf.Rect(left,top,left+body.width*scale,top+height*scale), pixmap=body)
    for row in stem.with_suffix(".tex").read_text().splitlines():
        x, y, width, h, dest = re.findall(r"\{([^}]*)\}", row)
        if float(y) >= end:
            continue
        x0, y0 = left+float(x)*image.width*scale, top+float(y)*image.height*scale
        rect = pdf.Rect(x0,y0,x0+float(width)*image.width*scale,y0+float(h)*image.height*scale)
        # Every citation and in-article link must resolve inside this edition.
        link(page, rect, targets[dest])


def article_page(page, box, build, item, family, targets):
    slug = item["slug"]
    leaf = item.get("leaf")
    if leaf:
        with pdf.open(build / "wiki" / (slug + ".leaves.pdf")) as sheets:
            if len(sheets) != len(family[slug]["printLeaves"]):
                raise ValueError("Rebuild the print leaves for " + slug)
            page.show_pdf_page(pdf.Rect(box.x0,65,box.x1,HEIGHT-84), sheets, leaf-1)
    else:
        article_image(page, box, build, item, targets)
    next_id = item["next"]
    continued = leaf and leaf < len(family[slug]["printLeaves"])
    x = (box.x0+box.x1)/2
    rule(page, x, HEIGHT-63, box.width/2, BRASS)
    text(page, box.x0, HEIGHT-46, "history.dog/wiki/"+slug, 9, LABEL, PINE, "left", box.width*.42)
    link(page, pdf.Rect(box.x0,HEIGHT-62,x-14,HEIGHT-36), "https://history.dog/wiki/"+slug)
    name = "Continued" if continued else family[next_id]["name"] if next_id else "The Encyclopedia"
    text(page, box.x1, HEIGHT-46, name+" →", 10, ITALIC, BLUE, "right", box.width*.55)
    link(page, pdf.Rect(x-12,HEIGHT-62,box.x1,HEIGHT-36),
         page.number+2 if continued else targets["dog:"+next_id if next_id else "paper:encyclopedia"])


def front(page, box, cfg, kind, date):
    x = (box.x0+box.x1)/2
    offset = (HEIGHT - 596)/2
    if kind == "title":
        text(page, x, 95+offset, "W A X H A W ,   N O R T H   C A R O L I N A", 8, LABEL, RUST)
        title(page, x, 251+offset, box.width, PINE)
        rule(page, x, 273+offset, 55)
        paragraph(page, pdf.Rect(box.x0,285+offset,box.x1,377+offset), cfg["subtitle"], ITALIC, 20, RUST)
        credit(page, x, 459+offset, PINE)
        text(page, x, 535+offset, date, 9, LABEL, RUST)
    elif kind == "dedication":
        paragraph(page, pdf.Rect(box.x0,65+offset,box.x1,156+offset), cfg["recipient"], BOLD, 24, PINE)
        rule(page, x, 165+offset, 39)
        paragraph(page, pdf.Rect(box.x0,176+offset,box.x1,406+offset), cfg["dedication"], ITALIC, 20, INK)
        paragraph(page, pdf.Rect(box.x0,418+offset,box.x1,534+offset), cfg["inscription"], REGULAR, 14, RUST)
    else:
        size = 106 if kind == "seal" else 55
        mark = pdf.open(str(ROOT/"site/terrier.svg"))
        with pdf.open("pdf", mark.convert_to_pdf()) as logo:
            page.show_pdf_page(pdf.Rect(x-size/2,260+offset-size/2,x+size/2,260+offset+size/2), logo, 0)
        mark.close()
        rule(page, x, 328+offset, 42)
        text(page, x, 358+offset, "H I S T O R Y . D O G", 10, LABEL, PINE)
        if kind == "colophon":
            text(page, x, 382+offset, date, 12, ITALIC, RUST)
        link(page, pdf.Rect(x-75,205+offset,x+75,392+offset), "https://history.dog/")


def render(source, pages, family, cfg, date, build):
    doc = pdf.open()
    doc.set_metadata({"title":"The Russell Dynasty", "author":ARCHIVE, "subject":date})
    for _ in pages:
        doc.new_page(width=WIDTH, height=HEIGHT)
    targets = {part["key"]:i for i,part in enumerate(pages,1) if part.get("key")}
    inside = gutter(len(doc))
    for i, item in enumerate(pages,1):
        page = doc[i-1]
        page.draw_rect(page.rect, color=None, fill=PAPER)
        l, r = (inside, 39) if i%2 else (39, inside)
        box = pdf.Rect(l,36,WIDTH-r,HEIGHT-36)
        kind = item["kind"]
        if kind in ("paper", "frontispiece"):
            manuscript(page, box, item, source, i, targets["contents"])
        elif kind == "divider":
            text(page, (box.x0+box.x1)/2, HEIGHT*.40, item["title"], 30, BOLD, PINE, limit=box.width)
            rule(page, (box.x0+box.x1)/2, HEIGHT*.44, box.width*.36)
            text(page, (box.x0+box.x1)/2, HEIGHT*.49, item["subtitle"], 17, ITALIC, RUST, limit=box.width)
            link(page, pdf.Rect(box.x0, HEIGHT*.32, box.x1, HEIGHT*.54), targets["contents"])
        elif kind == "contents":
            contents_page(page, box, pages)
        elif kind == "index":
            heading(page, box, "The Russell Dynasty", i, targets["contents"])
            index_page(page, box, item["ids"], family, targets, build)
        elif kind in ("article", "article-continuation"):
            heading(page, box, "The Encyclopedia", i, targets["paper:encyclopedia"])
            article_page(page, box, build, item, family, targets)
        else:
            front(page, box, cfg, kind, date)
    return doc
