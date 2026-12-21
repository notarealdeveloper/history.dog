"""Generate the web articles and the printed directory for the family encyclopedia from book/family.json."""

import json
import re
from html import escape
from shutil import copyfile

from web import ROOT, mounted_portrait, quote_html, read_stories, space_sentences, write


def tex(text):
    return re.sub(r"([&%#$\{\}_])", r"\\\1", text)


def portrait(dog, stories):
    """Build the infobox portrait from the original print or panorama."""
    if "portrait" not in dog:
        name = dog["name"]
        return f'<span class="signature">Always,<br>-{escape(name)}</span>'
    key, *window = dog["portrait"]
    if key == "silent" and len(window) == 1:
        side, = window
        return mounted_portrait(side)
    filename = key + ".webp"
    if key == "album":
        # A solo sitting already carries the subject's name. A joint sitting
        # may supply its shared heading explicitly.
        name = window[0] if window else dog["name"]
        sitters = stories[key]["sitters"]
        index = sitters.index(name)
        # The encyclopedia keeps the original panorama’s 25-year chronology.
        dog["facts"] = {"Sitting": str(1898 + 25 * index), **dog["facts"]}
        size = 1 / len(sitters)
        x, y = index * size, 0
        filename = "album.jpg"
    else:
        x, y, size = window
    style = f"width:{100/size:.4f}%;left:{-100*x/size:.4f}%;top:{-100*y/size:.4f}%"
    photo = f'<span class="crop"><img src="../plates/{filename}" alt="" style="{style}"></span>'
    return photo


def source_ids(dog, stories):
    """List the papers cited by this article once each, in order of first citation."""
    refs = dog["references"]
    if set(refs) != {"lead", *dog["sections"]}:
        raise ValueError(f"Missing or outdated citations for {dog['name']}")
    cited = dict.fromkeys(key for section in ("lead", *dog["sections"]) for key in refs[section])
    if not cited or cited.keys() - stories.keys():
        raise ValueError(f"Check sources for {dog['name']}: {cited.keys() - stories.keys()}")
    return list(cited)


REPOSITORY = "https://github.com/notarealdeveloper/history.dog"
ARCHIVE = "The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive"
WORDMARK = ("The Dynamic Read-Writable Free", "Encyclopedic Repository",
            "of the Modern State of Human Knowledge")


def section_id(title):
    return "section-" + re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")


def page(title, body, family, *, slug=None):
    """One standalone page with ordinary links for the archive and local mirrors."""
    wordmark = " ".join(f"<span>{part}</span>" for part in WORDMARK)
    names = "".join(f'<a href="{key}.html">{escape(dog["name"])}</a>' for key, dog in family.items())
    if slug:
        sections = "".join(f'<a href="#{section_id(label)}">{escape(label)}</a>'
                           for label in family[slug]["sections"])
        sections += '<a href="#references">References</a>'
        tab, companion = "Article", '<a href="#references">References</a>'
    else:
        sections = names
        tab, companion = "Family index", '<a href="../index.html#album">Six sittings</a>'
    return f'''<!doctype html>
<!-- Generated from book/family.json by book/encyclopedia.py -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)} — {" ".join(WORDMARK)}</title>
<link rel="icon" href="../terrier.svg" type="image/svg+xml">
<link rel="stylesheet" href="../archive.css">
<link rel="stylesheet" href="../wiki.css">
<script src="../family.js" defer></script>
<script src="../wiki.js" defer></script>
</head>
<body id="top">
<a class="skip" href="#article">Jump to content</a>
<header class="wiki-head">
  <details class="wiki-menu">
    <summary aria-label="Main menu"><span></span></summary>
    <nav aria-label="Main menu">
      <strong>The Russell Dynasty</strong>
      <a href="index.html">Family index</a>{names}
      <hr><a href="../index.html">History.dog</a>
      <a href="../index.html#album">Six sittings</a>
      <a href="../index.html#comics">Archie Comics</a>
    </nav>
  </details>
  <a class="wordmark" href="index.html">
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <radialGradient id="globe" cx=".39" cy=".32" r=".69">
          <stop stop-color="#fff"/><stop offset=".7" stop-color="#d1d3d5"/>
          <stop offset="1" stop-color="#83878d"/>
        </radialGradient>
      </defs>
      <path fill="url(#globe)" stroke="#909498" stroke-width=".6" d="M4 21Q8 10 20 6L22 10Q17 16 24 15L25 13L32 16L36 10L40 12L41 5Q48 6 53 13L49 17L55 20L59 17A30 30 0 1 1 4 21Z"/>
      <g stroke="#797d83" fill="none" stroke-width=".8">
        <path d="M4 21Q11 25 17 24C19 24 14 19 19 19S19 25 21 25L40 25C41 25 37 20 42 20S42 25 44 25L59 20M3 39L12 42C15 42 11 47 17 47S16 42 20 42H35C38 42 34 37 39 37S39 42 42 42L60 38M12 54Q30 58 53 52"/>
        <path d="M14 10L12 28C12 31 8 25 8 31S13 31 13 34Q14 47 22 60M26 14L26 32C26 35 32 29 32 35S27 35 27 38L29 61M42 8L48 29C48 33 54 26 54 32S49 32 48 36Q48 50 39 60"/>
      </g>
      <g font-family="serif" font-size="10" fill="#202122">
        <text x="4" y="20" transform="rotate(20 9 16)">Λ</text><text x="15" y="37">Ω</text>
        <text x="30" y="23">R</text><text x="29" y="53">д</text><text x="48" y="50">Σ</text>
      </g>
      <image href="../terrier.svg" x="31" y="26" width="15" height="11"/>
    </svg>
    <span>{wordmark}</span>
  </a>
  <form role="search" class="article-search" action="../index.html#find">
    <input type="search" name="q" placeholder="Search articles" aria-label="Search articles" autocomplete="off">
    <button type="submit">Search</button>
    <div class="matches" aria-live="polite" hidden></div>
  </form>
  <nav class="wiki-links"><a href="../index.html">History.dog</a><a href="index.html">Family index</a></nav>
</header>
<div class="wiki-layout">
  <nav class="contents" aria-label="Contents">
    <strong>Contents</strong>
    <a href="#top">(Top)</a>{sections}
  </nav>
  <main id="article">
    <h1>{escape(title)}</h1>
    <div class="article-tabs">
      <nav><span>{tab}</span>{companion}</nav>
      <nav><span>Read</span><a href="{REPOSITORY}/blob/master/book/family.json">View source</a>
        <a class="history" href="{REPOSITORY}/commits/master/book/family.json">View history</a>
        <details class="tools"><summary>Tools</summary>
          <nav><a href="index.html">Family index</a><a href="../index.html#find">Search the archive</a>
          <a href="{REPOSITORY}/releases/latest/download/history-dog.pdf">Download book (PDF)</a>
          <button type="button" id="print">Print this page</button></nav>
        </details>
      </nav>
    </div>
    <p class="byline">From <a href="../index.html">{ARCHIVE}</a></p>
    {body}
  </main>
  <aside class="appearance">
    <strong>Appearance</strong>
    <fieldset><legend>Text</legend>
      <label><input type="radio" name="size" value="small">Small</label>
      <label><input type="radio" name="size" value="standard" checked>Standard</label>
      <label><input type="radio" name="size" value="large">Large</label>
    </fieldset>
    <fieldset><legend>Width</legend>
      <label><input type="radio" name="width" value="standard" checked>Standard</label>
      <label><input type="radio" name="width" value="wide">Wide</label>
    </fieldset>
    <fieldset><legend>Color</legend>
      <label><input type="radio" name="theme" value="auto">Automatic</label>
      <label><input type="radio" name="theme" value="light" checked>Light</label>
      <label><input type="radio" name="theme" value="dark">Dark</label>
    </fieldset>
  </aside>
</div>
<footer class="wiki-footer">The Russell Dynasty · <a href="../index.html">History.dog</a> · <a href="index.html">Family index</a> · <a href="#top">Back to top</a></footer>
</body>
</html>
'''


def article_links(family, current):
    """Link the first mention of each relative. Leave the breed name alone."""
    links = {"The Russell Dynasty": "index.html", "Operation Retriever": "../index.html#story/call",
             "Archie Comics": "../index.html#comics", "Silent Generation": "../index.html#story/silent",
             "Greatest Generation": "../index.html#story/greatest"}
    for key, dog in family.items():
        name = dog["name"]
        if name == current:
            continue
        aliases = [name, name.removeprefix("Captain ").split()[0]]
        aliases.extend(re.findall("“([^”]+)”", name))
        aliases.extend(dog["facts"].get("Also known as", "").split(", "))
        for alias in filter(None, aliases):
            links[alias] = key + ".html"
    options = "|".join(map(re.escape, sorted(links, key=len, reverse=True)))
    pattern = re.compile(r"\b(?:Jack Russells?|" + options + r")\b")
    seen = set()

    def link(text):
        def replace(match):
            label = match[0]
            target = links.get(label)
            if not target or target in seen:
                return label
            seen.add(target)
            return f'<a href="{target}">{label}</a>'
        return pattern.sub(replace, escape(text, quote=False))
    return link


def web_article(dog, image, stories, following, family):
    name = escape(dog["name"], quote=False)
    link = article_links(family, dog["name"])
    references = dog.get("references", {})
    numbers = {key: i for i, key in enumerate(dog["sources"], 1)}

    def paragraphs(label, text):
        chunks = []
        for paragraph in text.split("\n\n"):
            html = link(paragraph).replace("[citation needed]", '<sup class="citation">[citation needed]</sup>')
            if label == "lead" and not chunks:
                html = html.replace(name, f"<b>{name}</b>", 1)
            chunks.append(space_sentences(html))
        for key in references.get(label, []):
            number = numbers[key]
            title = escape(stories[key]["title"])
            chunks[-1] += f'<sup><a href="#cite-{number}" title="{title}">[{number}]</a></sup>'
        return "\n\n".join(f"<p>{chunk}</p>" for chunk in chunks)

    def source(key):
        story = stories[key]
        route = ("story/" if "caption" in story else "") + key
        return (f'<li id="cite-{numbers[key]}"><a href="../index.html#{route}">'
                f'{escape(story["title"])}</a>, <i>{escape(story["section"])}</i>.</li>')

    lead = paragraphs("lead", dog["lead"])
    sections = "\n".join(
        f'<h2 id="{section_id(title)}">{escape(title)}</h2>{paragraphs(title, body)}'
        for title, body in dog["sections"].items())
    if key := dog.get("quotations"):
        sections += "".join(quote_html(*quote) for quote in stories[key]["quotations"])
    facts = "".join(f"<dt>{escape(k)}</dt><dd>{escape(str(v))}</dd>" for k, v in dog["facts"].items())
    return f'''<aside class="infobox" aria-label="{name}">
      <strong>{name}</strong>{image}<div>{escape(dog["role"])}</div>
      <dl>{facts}</dl>
    </aside>
    <article>{lead}
    {sections}</article>
    <h2 id="references">References</h2>
    <ol class="references">{"".join(source(key) for key in dog["sources"])}</ol>
    <nav class="onward"><a href="index.html">The Russell Dynasty</a>{following}</nav>'''


def web_directory(directory):
    introduction = space_sentences(
        '<b>The Russell Dynasty</b> is the collective name for the Jack Russells in the '
        'family archive. The archive attributes differences in surname to the practice '
        'of adopting a human’s name for “professional reasons.”')
    return (f'<p>{introduction}</p><h2>Biographical articles</h2>'
            '<div class="directory">' + "\n".join(directory) + '</div>')


def main():
    stories = read_stories()
    family = json.loads((ROOT / "book/family.json").read_text(encoding="utf-8"))
    wiki = ROOT / "site/wiki"
    wiki.mkdir(exist_ok=True)
    (ROOT / "build").mkdir(exist_ok=True)
    copyfile(ROOT / ("include/" + stories["album"]["image"] + ".jpg"), ROOT / "site/plates/album.jpg")
    articles, directory = [], []
    ids = list(family)
    clippings = {story["article"]: key for key, story in stories.items() if "article" in story}
    if clippings.keys() - family.keys():
        raise ValueError("A clipping must refer to a dog in the family index")
    write(ROOT / "build/clippings.json", json.dumps(clippings) + "\n")
    for index, (slug, dog) in enumerate(family.items()):
        if not re.fullmatch("[a-z-]+", slug):
            raise ValueError(f"Check article ID and sources for {slug}")
        dog["sources"] = source_ids(dog, stories)
        photo = portrait(dog, stories)
        if slug not in clippings:
            articles.append(rf"\Article{{{slug}}}{{{tex(dog['name'])}}}")
        next_id = ids[(index+1) % len(ids)]
        following = f'<a href="{next_id}.html">{escape(family[next_id]["name"])} →</a>'
        body = web_article(dog, photo, stories, following, family)
        write(wiki / (slug + ".html"), page(dog["name"], body, family, slug=slug))
        directory.append(f'<a class="result" href="{slug}.html">{photo}<span><strong>{escape(dog["name"])}</strong>'
                         f'<small>{escape(dog["role"])}</small></span></a>')
    write(wiki / "index.html", page("The Russell Dynasty", web_directory(directory), family))
    index = "\n".join(rf"    \IndexDog{{{slug}}}{{{tex(dog['name'])}}}{{{tex(dog['role'])}}}" for slug, dog in family.items())
    heading = r"\FamilyIndex" + "".join("{" + tex(part) + "}" for part in WORDMARK)
    write(ROOT / "build/encyclopedia.tex", heading + "{\n" + index + "\n}\n" + "\n".join(articles) + "\n")
    data = json.dumps(family, indent=2, ensure_ascii=False)
    write(ROOT / "site/family.js", f"// Generated from book/family.json.\nconst family = {data};\n")


if __name__ == "__main__":
    main()
