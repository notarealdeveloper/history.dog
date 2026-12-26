"""Run python3 book/web.py to publish the manuscript's stories as static data.

The reading order and IDs come from the book. Add new prose macros below
alongside their print definitions in master.tex.
"""

import json
import re
import struct
from html import escape
from pathlib import Path
from shutil import copyfile
from string import Template

ROOT = Path(__file__).resolve().parents[1]


def plain(text):
    text = text.replace(r"\&", "&").replace(r"\\", " ").replace("~", " ")
    return " ".join(text.split())


def space_sentences(html):
    """Preserve real, wrappable spaces and give sentence boundaries extra room."""
    # Consume tags intact so punctuation inside an alt or title stays plain text.
    def gap(match):
        if match[1] is None:
            return match[0]
        return match[1] + '<span class="sentence-gap"> </span>'

    return re.sub(r'<[^>]*>|\bSt\. |([.!?][”’"]?) (?=(?:<a [^>]+>)?[A-Z“])', gap, html)


def inline(text):
    text = escape(plain(text), quote=False)
    text = text.replace(r"\quad", "·").replace(r"\par", "<br>").replace(r"\hfill ", "")
    text = re.sub(r"\\(?:emph|textit)\{([^{}]*)\}", r"<em>\1</em>", text)
    text = re.sub(r"\\OtherHand\{([^{}]*)\}", r"<strong>\1</strong>", text)
    text = re.sub(r"\\textsuperscript\{([^{}]*)\}", r'<sup class="citation">\1</sup>', text)
    if "\\" in text:
        raise ValueError(f"Unrecognized manuscript command in {text!r}")
    return text


# Centers on the original 1536 × 1024 diptych, in pixels from its left edge.
# The photographs are mirrored in position. Each printed label is slightly off center.
def portrait_offsets(side):
    photo = 400 if side == "left" else 1536 - 400
    label = {"left": 413, "right": 1131}[side]
    return photo - 400, label - 400


def mounted_portrait(side, caption=None):
    photo, label = portrait_offsets(side)
    attrs = f'role="img" aria-label="{escape(caption)}"' if caption else 'aria-hidden="true"'
    return (f'<span class="portrait-card" {attrs}>'
            f'<span class="print" style="--left:{photo+40}"></span>'
            f'<span class="nameplate" style="--left:{label+64}"></span></span>')


QUOTATION = re.compile(r"\\Quotation\*?\{([^{}]+)\}\{([^{}]+)\}")


def quote_html(words, credit, small=False):
    style = ' class="small-quote"' if small else ""
    return f'<blockquote{style}><p>{inline(words)}</p><cite>{inline(credit)}</cite></blockquote>'


def paragraphs(body):
    notes = []

    def footnote(match):
        notes.append(inline(match[1]))
        return rf"\textsuperscript{{{len(notes)}}}"

    body = re.sub(r"\\footnote\{([^{}]*)\}", footnote, body)
    for block in re.split(r"\n\s*\n", body.strip()):
        if leaf := re.fullmatch(r"\\DiaryLeaf\{([^{}]*)\}", block, re.S):
            yield f'<div class="diary-leaf"><p>{inline(leaf[1])}</p></div>'
        elif caption := re.fullmatch(r"\\Caption\{(.*)\}", block, re.S):
            yield f'<p class="source">{inline(caption[1])}</p>'
        elif quotation := QUOTATION.fullmatch(block):
            yield quote_html(*quotation.groups(), small=block.startswith(r"\Quotation*"))
        elif signed := re.fullmatch(r"\\Signed\{([^{}]+)\}\{([^{}]+)\}", block):
            yield f'<p class="signed">{inline(signed[1])}<br>{inline(signed[2])}</p>'
        elif block.startswith(r"\Subhead"):
            heading, *records = block.splitlines()
            title = re.fullmatch(r"\\Subhead\{(.*)\}", heading)[1]
            yield f"<h3>{inline(title)}</h3>"
            yield '<dl class="log">'
            for line in records:
                label, value = re.fullmatch(r"\\Record\{(.*?)\}\{(.*)\}", line.strip()).groups()
                yield f"<dt>{inline(label)}</dt><dd>{inline(value)}</dd>"
            yield "</dl>"
        elif entry := re.fullmatch(r"\\Entry\{(.*?)\}\{(.*)\}", block, re.S):
            yield f"<h3>{inline(entry[1])}</h3>"
            for paragraph in entry[2].split(r"\par"):
                yield "<p>" + "<br>".join(map(inline, paragraph.split(r"\\"))) + "</p>"
        elif note := re.fullmatch(r"\\Annotation\{(.*)\}", block, re.S):
            lines = "<br>".join(map(inline, note[1].split(r"\\")))
            yield f'<p class="source">{lines}</p>'
        elif speech := re.fullmatch(r"\\Speech\{(.*)\}", block, re.S):
            yield f"<p>“{inline(speech[1])}”</p>"
        else:
            yield f"<p>{inline(block)}</p>"
    for number, text in enumerate(notes, 1):
        yield f'<p class="source footnote" role="doc-footnote"><sup>{number}</sup> {text}</p>'


def letter(source):
    heading, body = source.split("\n", 1)
    key, title, attribution = re.fullmatch(
        r"\\begin\{Letter\}\{(.*?)\}\{(.*?)\}(?:\[(.*?)\])?", heading
    ).groups()
    body = body.removesuffix(r"\end{Letter}").replace(r"\TurnSheet", "")
    body, _, note = body.partition(r"\LetterNote")
    html = '<div class="letter">'
    for stanza in re.split(r"\n\s*\n", body.strip()):
        html += "<p>" + "<br>".join(map(inline, stanza.splitlines())) + "</p>"
    html += "</div>"
    if note:
        html += f'<p class="source">{inline(note.strip()[1:-1])}</p>'
    story = {"title": plain(title), "html": html}
    if attribution:
        story["heading"] = plain(attribution)
    return key, story


def album(source):
    title, image = re.match(r"\\Album\{(.*?)\}\s*\{(.*?)\}", source).groups()
    html = ""
    sittings = re.findall(r"\\Sitting(?:\[([a-z0-9-]+)\])?\{([^}]*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}", source, re.S)
    names = []
    replacements = {}
    for index, (stem, name, caption) in enumerate(sittings):
        names.append(plain(name))
        if stem:
            replacements[plain(name)] = stem + ".png"
            picture = f'<img src="plates/{stem}.png" alt="" style="width:100%">'
        else:
            picture = f'<img src="plates/album.jpg" alt="" style="width:{100 * len(sittings)}%;left:{-100 * index}%">'
        html += (
            f'<section class="sitting"><span class="album-print">{picture}</span>'
            f'<h3>{inline(name)}</h3><p class="sitting-caption">{inline(caption)}</p></section>'
        )
    return "album", {"title": plain(title), "image": image, "sitters": names,
                     "replacements": replacements, "html": html}


def comic_size(path):
    # The first render of a typeset strip precedes the creation of its PNG.
    if not path.exists():
        return ""
    with path.open("rb") as png:
        width, height = struct.unpack(">II", png.read(24)[16:])
    return f' width="{width}" height="{height}"'


def comics(source):
    title, introduction = re.match(r"\\Comics\{([^}]+)\}\s*\{([^}]+)\}", source).groups()
    pages = []
    html = ""
    for block in re.split(r"^\\Comic(?=\[|\{)", source, flags=re.M)[1:]:
        height, width, key, heading, alt, dialogue = re.fullmatch(
            r"(?:\[([1-9]\d*)/([1-9]\d*)\])?"
            r"\{([a-z-]+)\}\{([^}]+)\}\s*\{([^}]+)\}\s*\{(.*)\}", block.strip(), re.S
        ).groups()
        path = f"comics/{key}.png"
        page = {"id": key, "title": plain(heading), "alt": plain(alt)}
        layout = ROOT / "book" / f"{key}.html"
        if layout.exists():
            # The last three turns supply the lettering on the new row.
            balloon, redaction, note = map(inline, dialogue.split(r"\par")[-3:])
            page["layout"] = Template(layout.read_text()).substitute(
                balloon=balloon.removeprefix("“").removesuffix("”").replace(", ", ",<br>", 1),
                redaction=redaction, footnote=note)
        elif not (ROOT / "site" / path).is_file():
            raise FileNotFoundError(path)
        image = f'<img src="{path}" alt="{escape(plain(alt))}"'
        if height:
            page["aspectRatio"] = f"{width} / {height}"
            art = (
                '<button type="button" aria-haspopup="dialog" aria-controls="comic-viewer" '
                f'aria-label="Enlarge {escape(plain(heading))}">'
                f'{image} style="aspect-ratio:{page["aspectRatio"]}"></button>'
            )
        else:
            # Reserve the full page, including any footnote, before a deep
            # link scrolls past it. A new layout gets its first PNG in Chrome.
            image += comic_size(ROOT / "site" / path)
            art = f'<a href="{path}" target="_blank" rel="noopener">{image}></a>'
        pages.append(page)
        html += (
            f'<section class="comic-page"><h3>{inline(heading)}</h3>{art}'
            f'<details><summary>Read the dialogue</summary><p>{inline(dialogue)}</p></details></section>'
        )
    return "comics", {"title": plain(title), "introduction": plain(introduction), "pages": pages, "html": html}


def comic_pages(story):
    """Publish each strip using the same passages and order as the series editor."""
    template = Template((ROOT / "book/comic.html").read_text(encoding="utf-8"))
    pages = story["pages"]
    dialogues = re.findall(r"<p>(.*?)</p>", story["html"], re.S)

    def link(index, rel, label):
        if not 0 <= index < len(pages):
            return ""
        page = pages[index]
        return (f'<a rel="{rel}" href="{page["id"]}.html">{label}'
                f'<span>{escape(page["title"])}</span></a>')

    # Entry zero in story/comics is the series introduction.
    for index, (page, dialogue) in enumerate(zip(pages, dialogues, strict=True), 1):
        stem = ROOT / "site/comics" / page["id"]
        yield stem.with_suffix(".html"), template.substitute(
            id=page["id"], title=escape(page["title"]), series=escape(story["title"]),
            alt=escape(page["alt"]), size=comic_size(stem.with_suffix(".png")),
            dialogue=dialogue, index=index, number=f"{index:02d}", count=f"{len(pages):02d}",
            previous=link(index - 2, "prev", "← Previous"),
            following=link(index, "next", "Next →"),
        )


def papers(source, owner=None):
    if source.startswith(r"\begin{Letter}"):
        yield letter(source)
    elif source.startswith(r"\Album{"):
        yield album(source)
    elif source.startswith(r"\Comics{"):
        yield comics(source)
    elif r"\Chapter{" in source:
        for spread in re.split(r"(?=^\\Photograph\{)", source, flags=re.M):
            if not spread.strip():
                continue
            opening, title, body = re.split(r"\\Chapter\{[^}]*\}\{([^}]*)\}", spread)
            story = {"title": plain(title)}
            if opening.startswith(r"\Photograph"):
                key, image, caption = re.fullmatch(
                    r"\\Photograph\{(.*?)\}\s*\{(.*?)\}\s*\{[^}]*\}\s*\{(.*?)\}\s*", opening, re.S
                ).groups()
                story["image"] = image
                story["caption"] = plain(caption)
            else:
                key = owner or re.search(r"\\ListPage\{(.*?)\}", opening)[1]
                if pair := re.search(r"\\Snapshots\{(.*?)\}\s*\{(.*?)\}\s*\{(.*?)\}\s*\{(.*?)\}", opening, re.S):
                    values = pair.groups()
                    story["snapshots"] = [{"file": stem + ".png", "alt": plain(alt)}
                                          for stem, alt in zip(values[::2], values[1::2])]
                intro = opening.split("\n\n", 1)[1]
                if portrait := re.search(r"\\Diarist\{[^}]+\}\{(left|right)\}", opening):
                    story["card"] = mounted_portrait(portrait[1])
                    story["intro"] = space_sentences("".join(paragraphs(intro)))
                else:
                    body = intro + body
            if quotations := QUOTATION.findall(body):
                story["quotations"] = quotations
            story["html"] = "".join(paragraphs(body))
            yield key, story


def read_stories(*, split_spreads=False):
    master = (ROOT / "master.tex").read_text(encoding="utf-8")
    stories = {}
    section = owner = era = None
    for line in master.splitlines():
        if group := re.fullmatch(r"\\(Book|Era)\{([^}]+)\}", line):
            section = group[2]
            if group[1] == "Era":
                era = section
        elif personal := re.match(r"\\begin\{PersonalPapers\}\{([^}]+)\}", line):
            owner = personal[1]
        elif line == r"\end{PersonalPapers}":
            owner = None
        elif chapter := re.fullmatch(r"\\input\{(book/[^}]+)\}", line):
            path = ROOT / (chapter[1] + ".tex")
            for key, story in papers(path.read_text(encoding="utf-8").strip(), owner):
                if key in stories:
                    raise ValueError(f"Repeated story ID {key!r} in {path}")
                story["section"] = section
                story["source"] = path.relative_to(ROOT).as_posix()
                if era:
                    story["era"] = era
                story["html"] = space_sentences(story["html"])
                if owner:
                    story["owner"] = owner
                stories[key] = story
    if split_spreads:
        return stories

    # Each named book within an era reads as one paper online. Keep the
    # individual photograph IDs so links to later spreads still work.
    books = {}
    for key, story in list(stories.items()):
        era, title = story.get("era"), story["section"]
        if not era or title == era:
            continue
        if story["source"] not in books:
            books[story["source"]] = story
            story["title"], story["section"] = title, era
        else:
            parts = books[story["source"]].setdefault("continuations", {})
            parts[key] = {field: story[field] for field in ("image", "caption", "html")}
            del stories[key]
    return stories


def write(path, data):
    if not path.exists() or path.read_text(encoding="utf-8") != data:
        path.write_text(data, encoding="utf-8")


def bookends():
    """Read the frontispiece and back cover without adding them to the era list."""
    front = (ROOT / "book/front.tex").read_text(encoding="utf-8")
    master = (ROOT / "master.tex").read_text(encoding="utf-8")
    portrait, caption = re.search(r"\\Frontispiece\{([\w-]+)\}\s*\{([^{}]+)\}", front).groups()
    surnames = re.search(r"\\newcommand\{\\Surnames\}\{([^{}]+)\}", front)[1]
    quote = re.search(r"^\\BackCover\{([^{}]+)\}\{([^{}]+)\}", master, re.M).groups()
    return {"portrait": portrait + ".png", "caption": list(map(inline, caption.split(r"\\"))),
            "surnames": inline(surnames), "quote": list(map(inline, quote))}


def main():
    stories = read_stories()
    build = ROOT / "build"
    build.mkdir(exist_ok=True)
    for side in ("left", "right"):
        photo, label = portrait_offsets(side)
        write(build / f"portrait-{side}.tex", rf"\PortraitCard{{{photo}}}{{{label}}}" + "\n")
    for filename in stories["album"]["replacements"].values():
        copyfile(ROOT / "include" / filename, ROOT / "site/plates" / filename)
    for story in stories.values():
        for snapshot in story.get("snapshots", []):
            filename = snapshot["file"]
            copyfile(ROOT / "include" / filename, ROOT / "site/plates" / filename)
    layouts = []
    for page in stories["comics"]["pages"]:
        if layout := page.pop("layout", None):
            layouts.append(page["id"])
            write(build / (page["id"] + ".html"), layout)
    write(build / "comic-layouts.json", json.dumps(layouts) + "\n")
    for path, html in comic_pages(stories["comics"]):
        write(path, html)
    ends = bookends()
    copyfile(ROOT / "include" / ends["portrait"], ROOT / "site/plates" / ends["portrait"])
    data = json.dumps(stories, ensure_ascii=False, indent=2)
    (ROOT / "site/stories.js").write_text(
        f"// Generated from the book by book/web.py.\nconst bookends = {json.dumps(ends, ensure_ascii=False)};\n"
        f"const stories = {data};\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
