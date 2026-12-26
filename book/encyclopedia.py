"""Generate the web articles and their print order from book/family.json."""

import json
import re
from base64 import b64encode
from collections import Counter
from copy import deepcopy
from html import escape
from shutil import copyfile

from supplement import organize, SECTIONS, SUPPLEMENT, SUBTITLE
from subjects import POLICY, print_subjects, group, selected_ids
from web import ROOT, bookends, mounted_portrait, quote_html, read_stories, space_sentences, write


def has_album(subject):
    return subject.get("kind") in ("human", "animal", "unidentified", "place")


def identify(family):
    """Count within each species in manuscript order, including named sitters."""
    counts = Counter()
    for slug, subject in family.items():
        kind = subject.get("kind")
        species = None
        if kind == "human":
            species = "Human"
        elif kind == "animal":
            species = subject["facts"].get("Species")
        if species:
            # Leave a gap when an earlier sitter has been removed. Published
            # numbers are used in reader captions as well as in old URLs.
            number = subject.pop("number", counts[species] + 1)
            if type(number) is not int or number <= counts[species]:
                raise ValueError(f"Out-of-order {species} number for {slug}")
            counts[species] = number
            subject["reference"] = f"{species} #{counts[species]}"
            if not subject.get("name", "").strip():
                subject["name"] = "Unidentified " + subject["reference"]
        if not subject.get("name"):
            raise ValueError(f"Missing name or species for {slug}")


def resolve_family(templates, *, caption_names=None):
    """Use the same approved names in prose, photo captions and descriptions."""
    names = dict(caption_names or {})
    names.update({s["reference"].casefold(): s["name"] for s in templates.values() if "reference" in s})
    family = deepcopy(templates)
    for slug, subject in family.items():
        def resolve(text):
            def replace(match):
                key = match[1].strip().casefold()
                if key == "name":
                    return subject["name"]
                if key not in names:
                    raise ValueError(f"Unknown family reference {key!r} in {slug}")
                return names[key]
            return re.sub(r"\[\[([^\[\]]+)\]\]", replace, text)

        for field in ("role", "lead", "summary"):
            if field in subject:
                subject[field] = resolve(subject[field])
        for field in ("facts", "sections"):
            subject[field] = {key: resolve(value) for key, value in subject[field].items()}
        for photo in subject.get("gallery", []):
            for field in ("label", "caption"):
                if field in photo:
                    photo[field] = resolve(photo[field])
    return family


# Rex's original wording supplies the invitation in the reading and print editions.
CONTRIBUTION_NOTE = ('If you know anything about [[Name]], edit this page and add some stuff. '
                     "If you're reading this in a physical book, and you're not sure what "
                     '"edit this page" even means, then go to history.dog in a web browser and edit the page there.')


def read_family(*, templates=False):
    family = json.loads((ROOT / "book/family.json").read_text(encoding="utf-8"))
    # Both renderers supply the current invitation without writing it into editable prose.
    prompt = ("If anyone has any information on the history or whereabouts of [[Name]], "
              "please use the Edit button to add the details to this page.")
    for person in family.values():
        if person.get("lead") == prompt:
            person["lead"] = ""
        if person.get("kind") == "human":
            person.update(lead="", facts={}, sections={}, references={"lead": []})
    identify(family)
    return family if templates else resolve_family(family)


def read_print_family():
    """Number the complete archive before choosing pages and resolving their text."""
    templates = read_family(templates=True)
    policy = json.loads(POLICY.read_text(encoding="utf-8"))
    # A name on an archive photograph need not have a biography in the book.
    # In particular the final picture in Petie's gallery identifies Helen.
    captions = {templates[slug]["reference"].casefold(): name
                for slug, name in policy.get("captionNames", {}).items()}
    return organize(resolve_family(print_subjects(templates, policy), caption_names=captions))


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
        return mounted_portrait(side, dog["role"])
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
    alt = escape(dog["role"])
    paper = ' data-paper="ivory"' if key == 'album' and name == 'Archie Hancock Mahan' else ''
    if has_album(dog):
        paper = " data-snapshot"
    photo = f'<span class="crop"{paper}><img src="../plates/{filename}" alt="{alt}" style="{style}"></span>'
    return photo


def comic_sources(stories):
    """Cite a strip by its stable slug without adding it to the chapter list."""
    series = stories["comics"]
    return {
        "comics/" + page["id"]: dict(title=page["title"], section=series["title"],
                                     href=f'../comics/{page["id"]}.html')
        for page in series["pages"]
    }


def source_ids(dog, stories):
    """List the papers cited by this article once each, in order of first citation."""
    refs = dog["references"]
    if set(refs) != {"lead", *dog["sections"]}:
        raise ValueError(f"Missing or outdated citations for {dog['name']}")
    cited = dict.fromkeys(key for section in ("lead", *dog["sections"]) for key in refs[section])
    missing = cited.keys() - stories.keys() - comic_sources(stories).keys()
    if (not cited and not has_album(dog)) or missing:
        raise ValueError(f"Check sources for {dog['name']}: {missing}")
    return list(cited)


ARCHIVE = "The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive"
WORDMARK = ("The Dynamic Read-Writable Free", "Encyclopedic Repository",
            "of the Modern State of Human Knowledge")
# Share list IDs with the homepage so live edits move cards on both pages.
DIRECTORY = {
    "core": ("biographies", "The Russell Dynasty"),
    "otherDogs": ("dog-biographies", "Other Dogs"),
    "humans": ("human-biographies", "The Humancyclopedia"),
    "otherAnimals": ("animal-biographies", "Live Stock Photos"),
    "places": ("place-biographies", "Places"),
}


def section_id(title):
    return "section-" + re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")


def page(title, body, family, *, slug=None, printing=False):
    """One standalone page with ordinary links for the archive and local mirrors."""
    wordmark = " ".join(f"<span>{part}</span>" for part in WORDMARK)
    names = "" if printing else "".join(f'<a href="{key}.html">{escape(dog["name"])}</a>'
                                      for key, dog in family.items())
    index = "The Encyclopedia" if printing else "Family index"
    identification = ""
    notice = ""
    if slug:
        subject = family[slug] if slug != "entry" else {"kind": "animal", "sections": {}}
        actions = (f'<button type="button" data-article="{slug}" hidden>Edit</button> '
                   '<button type="button" class="history" hidden>History</button>')
        if subject.get("kind") == "unidentified":
            actions = ""
            body = '<div id="upload-photos"></div>\n    ' + body
            identification = '\n<script type="module" src="../identify.js"></script>'
        elif slug != "entry":
            # Count recorded details, ignoring the default species and photograph labels.
            prose = [subject.get("summary", ""), subject["lead"], *subject["sections"].values()]
            details = [*prose, *(v for k, v in subject["facts"].items() if k != "Species")]
            already_invited = any("physical book" in text and "history.dog" in text for text in prose)
            if sum(bool(v.strip()) for v in details) < 3 and not already_invited:
                text = CONTRIBUTION_NOTE.replace("[[Name]]", subject["name"])
                notice = f'<aside class="biography-notice" role="note"><span>{escape(text, quote=False)}</span></aside>'
        sections = "".join(f'<a href="#{section_id(label)}">{escape(label)}</a>'
                           for label in subject["sections"])
        tab = "Article"
        if subject.get("kind") == "unidentified":
            companion = '<a href="#upload-photos">Add photos</a>'
        elif has_album(subject):
            label = "Photographs" if subject.get("gallery") else "Photograph"
            companion = f'<a href="#photograph">{label}</a>'
        else:
            companion = '<a href="#references">References</a>'
        sections += companion
    else:
        actions = ""
        sections = "".join(('<a href="#supplementary-materials">Supplementary Materials</a>' if key == "humans" else "")
                           + f'<a href="#{section_id(label)}">{label}</a>' for key, (_, label) in DIRECTORY.items())
        body = f'<nav class="directory-jumps" aria-label="Sections">{sections}</nav>\n    {body}'
        tab, companion = "Family index", '<a href="../index.html#album">Six sittings</a>'
    # Share the local fonts, styles and plates, but never load the web roster
    # or the live wiki in the press browser.
    base = '<base href="../../site/wiki/">\n' if printing else ""
    scripts = "" if printing else f'''
<script src="../family.js" defer></script>
<script src="../stories.js" defer></script>
<script src="../wiki-read.js" defer></script>
<script type="module" src="../wiki-edit.js"></script>
<script src="../wiki.js" defer></script>{identification}'''
    return f'''<!doctype html>
<!-- Generated from book/family.json by book/encyclopedia.py -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)} — {" ".join(WORDMARK)}</title>
{base}<link rel="icon" href="../terrier.svg" type="image/svg+xml">
<link rel="stylesheet" href="../archive.css">
<link rel="stylesheet" href="../wiki.css">
<link rel="stylesheet" href="../wiki-edit.css">{scripts}
</head>
<body id="top">
<a class="skip" href="#article">Jump to content</a>
<header class="wiki-head">
  <details class="wiki-menu">
    <summary aria-label="Main menu"><span></span></summary>
    <nav aria-label="Main menu">
      <strong>The Russell Dynasty</strong>
      <a href="index.html">{index}</a>{names}
      <hr><a href="../index.html">History.dog</a>
      <a href="../index.html#album">Six sittings</a>
      <a href="../index.html#comics">Archie Comics</a>
    </nav>
  </details>
  <a class="wordmark" href="index.html">
    <img src="../globe.svg" alt="">
    <span>{wordmark}</span>
  </a>
  <form role="search" class="article-search" action="../index.html#find">
    <input type="search" name="q" placeholder="Search articles" aria-label="Search articles" autocomplete="off">
    <button type="submit">Search</button>
    <div class="matches" aria-live="polite" hidden></div>
  </form>
  <nav class="wiki-links"><a href="../index.html">History.dog</a><a href="index.html">{index}</a></nav>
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
      <nav><span>Read</span>{actions}
        <details class="tools"><summary>Tools</summary>
          <nav><a href="index.html">{index}</a><a href="../index.html#find">Search the archive</a>
          <a href="../history-dog.pdf">Download book (PDF)</a>
          <button type="button" id="print">Print this page</button></nav>
        </details>
      </nav>
    </div>
    <p class="byline">From <a href="../index.html">{ARCHIVE}</a></p>{notice}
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
<footer class="wiki-footer">The Russell Dynasty · <a href="../index.html">History.dog</a> · <a href="index.html">{index}</a> · <a href="#top">Back to top</a></footer>
</body>
</html>
'''


def article_links(family, current, comics=()):
    """Link the first mention of each relative or work. Leave the breed name alone."""
    links = {"The Russell Dynasty": "index.html", "Operation Retriever": "../index.html#story/call",
             "Archie Comics": "../index.html#comics", "Silent Generation": "../index.html#story/silent",
             "Greatest Generation": "../index.html#story/greatest"}
    for key, dog in family.items():
        name = dog["name"]
        if name == current:
            continue
        aliases = [name]
        if not name.startswith("Unidentified "):
            aliases.append(name.removeprefix("Captain ").split()[0])
        aliases.extend(re.findall("“([^”]+)”", name))
        aliases.extend(dog["facts"].get("Also known as", "").split(", "))
        for alias in filter(None, aliases):
            links[escape(alias, quote=False)] = key + ".html"
    for comic in comics:
        links[escape(comic["title"], quote=False)] = comic["href"]
    options = "|".join(map(re.escape, sorted(links, key=len, reverse=True)))
    pattern = re.compile(r"\b(?:Jack Russells?|" + options + r")(?!\w)")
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


def photographs(dog, family, portrait_html=None):
    pictures = []
    if portrait_html:
        first = {"file": dog["portrait"][0] + ".webp", "caption": dog["role"]}
        photos = [first, *dog.get("gallery", [])]
    else:
        photos = dog.get("gallery", [])
    for i, photo in enumerate(photos):
        filename = photo["file"]
        if not re.fullmatch(r"[a-z0-9-]+\.webp", filename) or not (ROOT / "site/plates" / filename).is_file():
            raise ValueError(f"Check photograph {filename}")
        url = "../plates/" + filename
        primary = i == 0 and portrait_html
        attrs = 'id="photograph"' if primary else f'data-photo="{filename}"'
        if photo.get('repeated') or (primary and dog.get('portraitRepeated')):
            attrs += ' data-repeated'
        image = portrait_html if primary else f'<img src="{url}" alt="{escape(photo["caption"])}">'
        caption = article_links(family, dog["name"])(photo["caption"])
        pictures.append(f'<figure {attrs}><a href="{url}">{image}</a>'
                        f'<figcaption>{caption}</figcaption></figure>')
    layout = "snapshot-album" if portrait_html else "personal-gallery"
    return f'<div class="{layout}">' + "\n".join(pictures) + '</div>'


def print_references(subject, family):
    names = subject.get("printPhotoReferences", [])
    if not names:
        return ""
    link = article_links(family, subject["name"])
    return "<p>Also pictured in the album under " + link(", ".join(names)) + ".</p>"


def web_article(dog, image, stories, following, family):
    name = escape(dog["name"], quote=False)
    comics = comic_sources(stories)
    sources = {**stories, **comics}
    link = article_links(family, dog["name"], comics.values())
    references = dog.get("references", {})
    numbers = {key: i for i, key in enumerate(dog["sources"], 1)}
    onward = f'<nav class="onward"><a href="index.html">The Russell Dynasty</a>{following}</nav>'

    def paragraphs(label, text):
        chunks = []
        for paragraph in text.split("\n\n"):
            html = link(paragraph).replace("[citation needed]", '<sup class="citation">[citation needed]</sup>')
            if label == "lead" and not chunks:
                html = html.replace(name, f"<b>{name}</b>", 1)
            chunks.append(space_sentences(html))
        for key in references.get(label, []):
            number = numbers[key]
            title = escape(sources[key]["title"])
            chunks[-1] += f'<sup><a href="#cite-{number}" title="{title}">[{number}]</a></sup>'
        return "\n\n".join(f"<p>{chunk}</p>" for chunk in chunks)

    def source(key):
        story = sources[key]
        route = ("story/" if "caption" in story else "") + key
        href = story.get("href", "../index.html#" + route)
        return (f'<li id="cite-{numbers[key]}"><a href="{href}">'
                f'{escape(story["title"])}</a>, <i>{escape(story["section"])}</i>.</li>')

    lead = "" if dog.get("kind") == "human" or not dog["lead"] else paragraphs("lead", dog["lead"])
    if dog.get("kind") == "unidentified":
        # identify.js can recover a particular archive card via ?photo=.
        # The ordinary landing shows only the upload form and live arrivals.
        return f'<article>{lead}<div class="snapshot-album"></div></article>\n    {onward}'
    sections = []
    for title, body in dog["sections"].items():
        section = f'<h2 id="{section_id(title)}">{escape(title)}</h2>{paragraphs(title, body)}'
        if title == "Personal Life" and dog.get("gallery") and not has_album(dog):
            section += photographs(dog, family)
        sections.append(section)
    sections = "\n".join(sections)
    if key := dog.get("quotations"):
        sections += "".join(quote_html(*quote) for quote in stories[key]["quotations"])
    facts = "".join(f"<dt>{escape(k)}</dt><dd>{escape(str(v))}</dd>" for k, v in dog["facts"].items())
    linked_photos = ""
    if dog.get("linkedPhotos"):
        linked_photos = ('<h2>From the family album</h2>' +
                         photographs(dict(dog, gallery=dog["linkedPhotos"]), family))
    if has_album(dog):
        details = f'<dl class="snapshot-facts">{facts}</dl>' if dog.get("kind") == "animal" else ""
        return f'''<article>{lead}{details}{sections}
    {photographs(dog, family, image if dog.get("portrait") else None)}{linked_photos}{print_references(dog, family)}</article>
    {onward}'''
    return f'''<aside class="infobox" aria-label="{name}">
      <strong>{name}</strong>{image}<div>{escape(dog["role"])}</div>
      <dl>{facts}</dl>
    </aside>
    <article>{lead}
    {sections}{linked_photos}{print_references(dog, family)}</article>
    <h2 id="references">References</h2>
    <ol class="references">{"".join(source(key) for key in dog["sources"])}</ol>
    {onward}'''


def web_directory(directory):
    introduction = space_sentences(bookends()["surnames"])
    parts = [f'<p>{introduction}</p>',
             '<p><a href="unidentified.html">Unidentified Animals</a> · Add photos</p>']
    for key, (list_id, label) in DIRECTORY.items():
        heading = section_id(label)
        cards = "\n".join(directory[key])
        if key == "humans":
            parts.append('<section aria-labelledby="supplementary-materials"><h2 id="supplementary-materials">'
                         'Supplementary Materials</h2><p class="directory-subtitle">Pictures without dogs</p>')
        level = "h2" if key in ("core", "otherDogs") else "h3"
        parts.append(f'<section aria-labelledby="{heading}"><{level} id="{heading}">{label}</{level}>\n'
                     f'<div class="directory" id="{list_id}">{cards}</div></section>')
    parts.append("</section>")
    parts.append('<section><h2>Group photographs</h2><p><a href="unidentified.html">Browse group photographs and unidentified subjects</a></p></section>')
    return "\n    ".join(parts)


def write_article_leaves(wiki, slug, subject):
    """Set a reviewed long biography on separate leaves at a fixed type size."""
    name = escape(subject["name"])

    def paragraphs(text):
        return "".join(f"<p>{escape(p)}</p>" for p in text.split("\n\n"))

    def photograph(filename, caption):
        if not re.fullmatch(r"[a-z0-9-]+\.webp", filename) or not (ROOT / "site/plates" / filename).is_file():
            raise ValueError(f"Missing photograph for {name}: {filename}")
        return (f'<figure><img src="../../site/plates/{filename}" alt="">'
                f'<figcaption>{escape(caption)}</figcaption></figure>')

    facts = "".join(f'<div class="fact"><dt>{escape(k)}</dt> <dd>{escape(v)}</dd></div>'
                    for k, v in subject["facts"].items())
    blocks = {"Introduction": paragraphs(subject["lead"]),
              "Portrait and facts": '<div class="profile">' +
              photograph(subject["portrait"][0] + ".webp", subject["role"]) + f"<dl>{facts}</dl></div>"}
    blocks.update({title: f"<h2>{escape(title)}</h2>{paragraphs(body)}"
                   for title, body in subject["sections"].items()})
    blocks.update({p["file"]: photograph(p["file"], p["caption"]) for p in subject["gallery"]})
    order = [key for leaf in subject["printLeaves"] for key in leaf]
    if "Contribution note" in order:
        invite = CONTRIBUTION_NOTE.replace("[[Name]]", subject["name"])
        blocks["Contribution note"] = f'<aside class="contribution-note">{escape(invite)}</aside>'
    if len(order) != len(blocks) or set(order) != blocks.keys():
        raise ValueError(f"Assign every passage and photograph to exactly one print leaf for {name}")
    sheets = []
    for number, leaf in enumerate(subject["printLeaves"], 1):
        head = (f'<header><img src="../../site/globe.svg" alt="">The Encyclopedia</header>'
                f'<h1>{name}</h1><p class="byline">From {ARCHIVE}</p>') if number == 1 else (
                f'<header>The Encyclopedia · {name}</header>')
        layout = "leaf group-feature" if subject.get("groupPhoto") else "leaf"
        sheets.append(f'<section class="{layout}">' + head + "".join(blocks[k] for k in leaf) + '</section>')
    write(wiki / f"{slug}.leaves.html", '<!doctype html><html lang="en"><meta charset="utf-8">'
          f'<title>{name}</title><link rel="stylesheet" href="../../book/article-leaves.css">'
          '<body>' + "".join(sheets) + '</body></html>')


def write_print_articles(stories):
    """Build one set of approved screenshots shared by all editions."""
    wiki = ROOT / "build/wiki"
    wiki.mkdir(exist_ok=True)
    family = read_print_family()
    # Remove only our obsolete captures when an article leaves the book.
    for metadata in wiki.glob("*.print.json"):
        slug = metadata.name.removesuffix(".print.json")
        if slug not in family and re.fullmatch("[a-z-]+", slug):
            for suffix in (".html", ".png", ".tex", ".txt", ".print.json"):
                (wiki / (slug + suffix)).unlink(missing_ok=True)
    ids = selected_ids(family, {})
    next_in_book = dict(zip(ids, ids[1:] + ids[:1]))
    articles = [rf"\Encyclopedia{{{ids[0]}}}"]
    previous_section = None
    for slug in family:
        next_id = next_in_book.get(slug, ids[0])
        if not re.fullmatch("[a-z-]+", slug):
            raise ValueError(f"Check print article ID for {slug}")
        dog = family[slug]
        dog["sources"] = source_ids(dog, stories)
        photo = portrait(dog, stories)
        # A shared screenshot may only link to entries guaranteed to accompany
        # this one. The custom compositor replaces the full book's onward bar.
        groups = {"core", group(slug, dog)}
        linked = {key: article for key, article in family.items() if group(key, article) in groups}
        following = f'<a href="{next_id}.html">{escape(family[next_id]["name"])} →</a>'
        body = web_article(dog, photo, stories, following, linked)
        html = page(dog["name"], body, family, slug=slug, printing=True)
        write(wiki / (slug + ".html"), html)
        if dog.get("printLeaves"):
            write_article_leaves(wiki, slug, dog)
        if slug in next_in_book:
            section = group(slug, dog)
            if section in SECTIONS and section != previous_section:
                if previous_section not in SECTIONS:
                    articles.append(rf"\SupplementTitle{{{SUPPLEMENT}}}{{{SUBTITLE}}}")
                articles.append(rf"\SupplementSection{{{section}}}{{{SECTIONS[section]}}}")
            previous_section = section
            command = r"\Article"
            count = ""
            if leaves := dog.get("printLeaves"):
                command, count = r"\LongArticle", "{" + str(len(leaves)) + "}"
            articles.append(rf"{command}{{{slug}}}{{{tex(dog['name'])}}}{count}")
    write(ROOT / "build/encyclopedia.tex", "\n".join(articles) + "\n")


def main():
    stories = read_stories()
    templates = read_family(templates=True)
    family = resolve_family(templates)
    wiki = ROOT / "site/wiki"
    wiki.mkdir(exist_ok=True)
    (ROOT / "build").mkdir(exist_ok=True)
    copyfile(ROOT / ("include/" + stories["album"]["image"] + ".jpg"), ROOT / "site/plates/album.jpg")
    # SVGs used as images cannot fetch external artwork. Embed the site's terrier.
    globe = (ROOT / "book/globe.svg").read_text()
    terrier = b64encode((ROOT / "site/terrier.svg").read_bytes()).decode("ascii")
    write(ROOT / "site/globe.svg", globe.replace("../site/terrier.svg", "data:image/svg+xml;base64," + terrier))
    directory = {key: [] for key in DIRECTORY}
    # Keep manuscript order within each section and in the next-article links.
    ids = [slug for slug, dog in family.items() if dog.get("kind") != "unidentified"]
    following_ids = dict(zip(ids, ids[1:] + ids[:1]))
    for slug, dog in family.items():
        if not re.fullmatch("[a-z-]+", slug):
            raise ValueError(f"Check article ID and sources for {slug}")
        dog["sources"] = source_ids(dog, stories)
        photo = portrait(dog, stories)
        # Both directories use the article's exact crop, relative to their own page.
        dog["thumbnail"] = photo.replace('src="../plates/', 'src="plates/')
        # Keep the editable copy intact. Only the rendered image and the
        # derived sitting date come from the static presentation.
        raw = templates[slug]
        raw.update(thumbnail=dog["thumbnail"], sources=dog["sources"])
        if "Sitting" in dog["facts"] and "Sitting" not in raw["facts"]:
            raw["facts"] = {"Sitting": dog["facts"]["Sitting"], **raw["facts"]}
        following = ""
        if slug in following_ids:
            next_id = following_ids[slug]
            following = f'<a href="{next_id}.html">{escape(family[next_id]["name"])} →</a>'
            directory[group(slug, dog)].append(
                f'<a class="result" href="{slug}.html" data-wiki-key="{slug}">{photo}'
                f'<span><strong>{escape(dog["name"])}</strong><small>{escape(dog.get("summary", ""))}</small></span></a>')
        body = web_article(dog, photo, stories, following, family)
        write(wiki / (slug + ".html"), page(dog["name"], body, family, slug=slug))
    write(wiki / "index.html", page("The Encyclopedia", web_directory(directory), family))
    # Reader-created articles live in the public wiki, outside the printed manuscript.
    shell = ('<article><p role="status">Loading article…</p><dl class="snapshot-facts"></dl>'
             '<div class="snapshot-album"></div></article>'
             '<nav class="onward"><a href="index.html">Family index</a>'
             '<a href="unidentified.html">Unidentified Animals</a></nav>')
    write(wiki / "entry.html", page("The Encyclopedia", shell, family, slug="entry"))
    # The Worker gets the same sitting dates, without presentation HTML.
    seed = {slug: {k: v for k, v in dog.items() if k not in ("thumbnail", "sources", "gallery")}
            for slug, dog in templates.items()}
    for slug, subject in templates.items():
        if photos := subject.get("gallery"):
            seed[slug]["captions"] = {photo["file"]: photo["caption"] for photo in photos}
    write(ROOT / "build/wiki-seed.json", json.dumps(seed, ensure_ascii=False))
    data = json.dumps(templates, indent=2, ensure_ascii=False)
    write(ROOT / "site/family.js", "// Generated from the encyclopedia manuscript.\n"
          f"const contributionNote = {json.dumps(CONTRIBUTION_NOTE)};\nconst family = {data};\n")
    write_print_articles(stories)


if __name__ == "__main__":
    main()
