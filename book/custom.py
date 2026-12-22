"""Compose a private edition from the reviewed LuaLaTeX press master."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import os
import re
import subprocess
import sys
import tempfile
import unicodedata

import pymupdf as pdf

import lulu
from encyclopedia import print_subjects, read_family
from reading import compact_images
from print_layout import add_covers, render, wraparound
from web import read_stories


ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
MASTER = BUILD / "history-dog.pdf"
FAMILY = ROOT / "book/family.json"
COVERS = ROOT / "book/covers.json"
POLICY = ROOT / "book/publication.json"
PARTS = ("narrative", "photographs", "diaries", "comics")
PLAIN = {"recipient":80, "dedication":480, "inscription":200, "subtitle":100}
OPTIONS = {"binding": ("hardcover", "paperback"), "color": ("premium", "standard"),
           "finish": ("matte", "glossy")}
PER_INDEX = 12


def load(path):
    if path == FAMILY:
        return print_subjects(read_family())
    return json.loads(path.read_text(encoding="utf-8"))


def eligible(family):
    withheld = set(load(POLICY)["exclude"])
    return {slug: article for slug, article in print_subjects(family).items()
            if slug not in withheld and article.get("print", True)}


def validate(raw, family, covers):
    """No arbitrary path, template, executable or markup comes from a customer."""
    if not isinstance(raw, dict):
        raise ValueError("Expected one JSON object")
    allowed = set(PARTS) | set(PLAIN) | set(OPTIONS) | {"quantity", "encyclopedia", "cover", "revision"}
    if raw.keys() - allowed:
        raise ValueError("Unknown edition options: " + ", ".join(sorted(raw.keys() - allowed)))
    config = {key: raw.get(key, True) for key in PARTS}
    if any(type(value) is not bool for value in config.values()):
        raise ValueError("Content switches must be true or false")
    entries = raw.get("encyclopedia", list(family))
    if not isinstance(entries, list) or not all(isinstance(s, str) and s in family for s in entries):
        raise ValueError("Unknown entry. Use a list of approved article IDs from book/family.json.")
    chosen = set(entries)
    if not chosen and not any(config.values()):
        raise ValueError("Select at least one section or article")
    config["encyclopedia"] = [slug for slug in family if slug in chosen]
    for key, choices in OPTIONS.items():
        config[key] = raw.get(key, choices[0])
        if config[key] not in choices:
            raise ValueError("Unsupported " + key)
    config["quantity"] = raw.get("quantity", 1)
    if type(config["quantity"]) is not int or not 1 <= config["quantity"] <= 25:
        raise ValueError("Choose 1–25 copies")
    cover = raw.get("cover", "original")
    if not isinstance(cover, str) or cover not in covers:
        raise ValueError("Choose an approved cover")
    config["cover"] = cover
    for key, limit in PLAIN.items():
        value = raw.get(key, "")
        if not isinstance(value, str):
            raise ValueError(key + " must be plain text")
        value = unicodedata.normalize("NFC", value.replace("\r\n", "\n").replace("\r", "\n")).strip()
        if len(value) > limit or any(unicodedata.category(c) in ("Cc", "Cs") and c != "\n" for c in value):
            raise ValueError(f"Keep {key} within {limit} plain text characters")
        config[key] = value
    return config


def press_labels(aux):
    """Read page boundaries from TeX instead of maintaining page numbers here."""
    pattern = r"\\newlabel\{((?:paper|dog):[a-z0-9-]+)\}\{\{[^}]*\}\{(\d+)\}"
    labels = re.findall(pattern, aux)
    if not labels or len(set(k for k, _ in labels)) != len(labels):
        raise ValueError("Rebuild the press master with make book-pdf")
    return {key: int(page) for key, page in labels}


def plan(config, family, labels, toc):
    """Select leaves in manuscript order. Reading and physical folios agree."""
    pages = [{"kind":"title", "title":"The Russell Dynasty"}]
    if any(config[k] for k in ("dedication", "recipient", "inscription")):
        pages.extend([{"kind":"seal"}, {"kind":"dedication", "title":"Dedication"}])
    pages += [{"kind":"frontispiece", "src":2} if config["photographs"] else {"kind":"quote"},
              {"kind":"contents", "title":"Contents", "key":"contents"}]
    papers = [(key, page) for key, page in labels.items() if key.startswith("paper:")]
    stories = read_stories(split_spreads=True)
    # The contents use the same combined books as the website. Keep the
    # individual spread keys so every photograph remains a citation target.
    books = read_stories()
    continuations = {slug for item in books.values() for slug in item.get("continuations", {})}
    chapters = {page:title for depth,title,page in toc if depth >= 2}
    running = {page:title.split(" · ")[-1] for depth,title,page in toc if depth == 1}
    group = "The Russell Dynasty"
    for (key, first), (_, stop) in zip(papers, papers[1:]):
        slug = key.split(":")[1]
        story = stories[slug]
        diary = "card" in story
        letter = "owner" in story and not diary
        group = running.get(first, group)
        full = range(first, stop)
        if "sitters" in story:
            selection = full if config["photographs"] else ()
        elif "pages" in story:
            selection = full if config["comics"] else ()
            group = chapters[first]
        elif letter:
            selection = full if config["diaries"] else ()
        else:
            if diary and not config["diaries"]:
                continue
            selection = [n for n in full if (config["photographs"] if n == first
                                              else diary or config["narrative"])]
        for i, n in enumerate(selection):
            page = {"kind":"paper", "src":n, "running":group, "slug":slug, "letter":letter}
            if not i:
                page.update(key=key, title=chapters[first])
                if slug in continuations:
                    page["child"] = True
                elif story.get("era") and story["section"] != story["era"]:
                    page["title"] = books[slug]["title"]
            elif "pages" in story:
                page.update(title=chapters[n], child=True)
            pages.append(page)
    selected = config["encyclopedia"]
    if selected:
        for start in range(0, len(selected), PER_INDEX):
            page = {"kind":"index", "ids":selected[start:start+PER_INDEX]}
            if not start:
                page.update(title="The Encyclopedia", key="paper:encyclopedia")
            pages.append(page)
        for index, slug in enumerate(selected):
            pages.append({"kind":"article", "slug":slug, "title":family[slug]["name"],
                          "key":"dog:"+slug, "child":True,
                          "next":selected[index+1] if index+1 < len(selected) else None})
    if len(pages) % 2:
        pages.append({"kind":"colophon"})
    return pages


def compile_book(config, out, date, dimensions):
    family, covers = load(FAMILY), load(COVERS)
    revision = load(BUILD/"approved.json")["revision"]
    if "revision" in config and config["revision"] != revision:
        raise ValueError("This edition belongs to another printing snapshot")
    config = validate(config, eligible(family), covers)
    labels = press_labels((BUILD/"history-dog.aux").read_text(encoding="utf-8"))
    if [key[4:] for key in labels if key.startswith("dog:")] != list(family):
        raise ValueError("Approved articles have changed. Rebuild the press master.")
    art = (ROOT / covers[config["cover"]]["file"]).resolve()
    if not art.is_relative_to(ROOT) or not art.is_file():
        raise ValueError("Missing approved cover artwork")
    with pdf.open(MASTER) as source:
        pages = plan(config, family, labels, source.get_toc())
        count = len(pages)
        geometry = lulu.geometry(count, config["binding"], dimensions)
        issues = lulu.page_issues(count, config["binding"])
        bookmarks = [[2 if page.get("child") else 1, page["title"], i]
                     for i, page in enumerate(pages, 1) if "title" in page]
        toc = [{"title": title, "page": n} for _, title, n in bookmarks]
        with render(source, pages, family, config, date, BUILD) as reading:
            lulu.flatten(reading, out/"interior.pdf", lulu.BLEED)
            # Covers belong to the digital book, never the billable page count.
            add_covers(reading, source, config, art, bookmarks)
            # Six sittings uses the same panorama for four square crops.
            # Recompressing it per placement destroys the later portraits.
            compact_images(reading)
            reading.save(out/"reading.pdf", garbage=3, deflate=True)
        with wraparound(source, config, geometry, art) as cover:
            lulu.flatten(cover, out/"cover.pdf")
    lulu.preflight(out/"interior.pdf", count, lulu.WIDTH+2*lulu.BLEED, lulu.HEIGHT+2*lulu.BLEED)
    lulu.preflight(out/"cover.pdf", 1, geometry["width"], geometry["height"])
    with pdf.open(out/"reading.pdf") as reading:
        if len(reading) != count + 2 or [(title, n) for _, title, n in reading.get_toc()] != [
                ("Front cover", 1), *((x["title"], x["page"]+1) for x in toc), ("Back cover", count+2)]:
            raise ValueError("Reading copy navigation is incomplete")
        for i, page in enumerate(reading, 1):
            for link in page.get_links():
                if link["kind"] != pdf.LINK_URI and not 1 <= link.get("page", -1) <= count:
                    raise ValueError(f"Unresolved link on reading page {i}")
    digest = {name:hashlib.sha256((out/name).read_bytes()).hexdigest()
              for name in ("reading.pdf", "interior.pdf", "cover.pdf")}
    manifest = dict(pages=count, readingPages=count+2, toc=toc, printable=not issues, issues=issues,
                    date=date, revision=revision, cover=geometry, spineInches=geometry["spine"]/lulu.INCH,
                    trimInches=[lulu.WIDTH/lulu.INCH, lulu.HEIGHT/lulu.INCH], dpi=lulu.DPI, sha256=digest)
    (out/"manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False)+"\n",
                                    encoding="utf-8")
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("preview", "lulu", "validate"))
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=BUILD/"custom")
    parser.add_argument("--date", type=dt.date.fromisoformat,
                        default=dt.datetime.now(dt.timezone.utc).date())
    parser.add_argument("--cover-width", type=float, help="Lulu cover width in points")
    parser.add_argument("--cover-height", type=float, help="Lulu cover height in points")
    parser.add_argument("--prepared", action="store_true", help="Use an existing make book-pdf press master")
    args = parser.parse_args()
    if (args.cover_width is None) != (args.cover_height is None):
        parser.error("Supply both cover dimensions")
    dimensions = (args.cover_width, args.cover_height) if args.cover_width is not None else None
    config = load(args.config)
    validate(config, eligible(load(FAMILY)), load(COVERS))
    if not args.prepared:
        subprocess.run(["make","book-pdf"], cwd=ROOT, check=True)
    os.umask(0o077)
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        result = compile_book(config, Path(tmp), args.date.isoformat(), dimensions)
        for name in (*result["sha256"], "manifest.json"):
            (Path(tmp)/name).replace(out/name)
    print(f"{result['pages']} pages · {out}")
    for issue in result["issues"]:
        print(issue, file=sys.stderr)
    return 0 if result["printable"] or args.action == "preview" else 2


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError) as error:
        sys.exit(str(error))
