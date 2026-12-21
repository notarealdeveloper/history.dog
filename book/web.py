"""Run python3 book/web.py to publish the manuscript's stories as static data.

The reading order and IDs come from the book. Add new prose macros below
alongside their print definitions in master.tex.
"""

import json
import re
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def plain(text):
    text = text.replace(r"\&", "&").replace(r"\\", " ").replace("~", " ")
    return " ".join(text.split())


def inline(text):
    text = escape(plain(text), quote=False)
    text = text.replace(r"\quad", "·").replace(r"\par", "<br>").replace(r"\hfill ", "")
    text = re.sub(r"\\(?:emph|textit)\{([^{}]*)\}", r"<em>\1</em>", text)
    text = re.sub(r"\\OtherHand\{([^{}]*)\}", r"<strong>\1</strong>", text)
    text = re.sub(r"\\textsuperscript\{([^{}]*)\}", r'<sup class="citation">\1</sup>', text)
    if "\\" in text:
        raise ValueError(f"Unrecognized manuscript command in {text!r}")
    return text


def paragraphs(body):
    notes = []

    def footnote(match):
        notes.append(inline(match[1]))
        return rf"\textsuperscript{{{len(notes)}}}"

    body = re.sub(r"\\footnote\{([^{}]*)\}", footnote, body)
    day = 0
    for block in re.split(r"\n\s*\n", body.strip()):
        if block.startswith(r"\Diary"):
            yield f'<ol class="diary" start="{day + 1}">'
            for line in block.splitlines():
                last, entry = re.fullmatch(r"\\Diary\{(\d+)\}\{(.*)\}", line.strip()).groups()
                while day < int(last):
                    day += 1
                    yield f"<li>{inline(entry)}</li>"
            yield "</ol>"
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
            yield f"<h3>{inline(entry[1])}</h3><p>{inline(entry[2])}</p>"
        elif note := re.fullmatch(r"\\Annotation\{(.*)\}", block, re.S):
            yield f'<p class="source">{inline(note[1])}</p>'
        elif speech := re.fullmatch(r"\\Speech\{(.*)\}", block, re.S):
            yield f"<p>“{inline(speech[1])}”</p>"
        else:
            yield f"<p>{inline(block)}</p>"
    for number, text in enumerate(notes, 1):
        yield f'<p class="source footnote" role="doc-footnote"><sup>{number}</sup> {text}</p>'


def letter(source):
    heading, body = source.split("\n", 1)
    key, title = re.fullmatch(r"\\begin\{Letter\}\{(.*?)\}\{(.*?)\}", heading).groups()
    body = body.removesuffix(r"\end{Letter}").replace(r"\TurnSheet", "")
    body, _, note = body.partition(r"\LetterNote")
    html = '<div class="letter">'
    for stanza in re.split(r"\n\s*\n", body.strip()):
        html += "<p>" + "<br>".join(map(inline, stanza.splitlines())) + "</p>"
    html += "</div>"
    if note:
        html += f'<p class="source">{inline(note.strip()[1:-1])}</p>'
    return key, {"title": plain(title), "html": html}


def album(source):
    title, image = re.match(r"\\Album\{(.*?)\}\s*\{(.*?)\}", source).groups()
    html = ""
    sittings = re.findall(r"\\Sitting(?:\[([^\]]*)\])?\{([^}]*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}", source, re.S)
    names = []
    for index, (era, name, text) in enumerate(sittings):
        names.append(plain(name))
        label = f'<p class="era">{inline(era)}</p>' if era else ""
        html += (
            '<section class="sitting"><span class="album-print">'
            f'<img src="plates/album.jpg" alt="" style="width:{100 * len(sittings)}%;left:{-100 * index}%">'
            f'</span><h3>{inline(name)}</h3>{label}<p>{inline(text)}</p></section>'
        )
    return "album", {"title": plain(title), "image": image, "sitters": names, "html": html}


def comics(source):
    title = re.match(r"\\Comics\{([^}]+)\}", source)[1]
    pages = []
    html = ""
    for block in re.split(r"^\\Comic(?=\{)", source, flags=re.M)[1:]:
        key, heading, alt, dialogue = re.fullmatch(
            r"\{([a-z-]+)\}\{([^}]+)\}\s*\{([^}]+)\}\s*\{(.*)\}", block.strip(), re.S
        ).groups()
        path = f"comics/{key}.png"
        if not (ROOT / "site" / path).is_file():
            raise FileNotFoundError(path)
        pages.append({"id": key, "title": plain(heading), "alt": plain(alt)})
        html += (
            f'<section class="comic-page"><h3>{inline(heading)}</h3>'
            f'<a href="{path}" target="_blank" rel="noopener">'
            f'<img src="{path}" alt="{escape(plain(alt))}"></a>'
            f'<details><summary>Read the dialogue</summary><p>{inline(dialogue)}</p></details></section>'
        )
    return "comics", {"title": plain(title), "pages": pages, "html": html}


def papers(source):
    if source.startswith(r"\begin{Letter}"):
        yield letter(source)
    elif source.startswith(r"\Album{"):
        yield album(source)
    elif source.startswith(r"\Comics{"):
        yield comics(source)
    elif r"\Chapter{" in source:
        for spread in re.split(r"(?=^\\Plate\{)", source, flags=re.M):
            if not spread.strip():
                continue
            opening, title, body = re.split(r"\\Chapter\{[^}]*\}\{([^}]*)\}", spread)
            story = {"title": plain(title)}
            if opening.startswith(r"\Plate"):
                key, image, caption = re.fullmatch(
                    r"\\Plate\{(.*?)\}\s*\{(.*?)\}\s*\{[^}]*\}\s*\{(.*?)\}\s*", opening, re.S
                ).groups()
                story["image"] = image
                story["caption"] = plain(caption)
            else:
                # A diary spread opens with a portrait and an introductory paragraph.
                key = re.search(r"\\ListPage\{(.*?)\}", opening)[1]
                body = opening.split("\n\n", 1)[1] + body
            story["html"] = "".join(paragraphs(body))
            yield key, story


def read_stories():
    master = (ROOT / "master.tex").read_text(encoding="utf-8")
    stories = {}
    section = owner = None
    for line in master.splitlines():
        if group := re.fullmatch(r"\\Book\{([^}]+)\}", line):
            section = group[1]
        elif correspondence := re.match(r"\\begin\{Correspondence\}\{([^}]+)\}", line):
            owner = correspondence[1]
        elif line == r"\end{Correspondence}":
            owner = None
        elif chapter := re.fullmatch(r"\\input\{(book/[^}]+)\}", line):
            path = ROOT / (chapter[1] + ".tex")
            for key, story in papers(path.read_text(encoding="utf-8").strip()):
                if key in stories:
                    raise ValueError(f"Repeated story ID {key!r} in {path}")
                story["section"] = section
                if owner:
                    story["owner"] = owner
                stories[key] = story
    return stories


def main():
    data = json.dumps(read_stories(), ensure_ascii=False, indent=2)
    (ROOT / "site/stories.js").write_text(
        f"// Generated from the book by book/web.py.\nconst stories = {data};\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
