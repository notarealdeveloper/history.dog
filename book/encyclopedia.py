"""Typeset and publish the family encyclopedia from book/family.json."""

import json
import re
from html import escape
from shutil import copyfile

from web import ROOT, mounted_portrait, quote_html, read_stories, write


def tex(text):
    return re.sub(r"([&%#$\{\}_])", r"\\\1", text)


def portrait(dog, stories):
    """Return the same portrait on the printed page and the web."""
    if "portrait" not in dog:
        name = dog["name"]
        return rf"\Autograph{{{tex(name)}}}", f'<span class="signature">Always,<br>-{escape(name)}</span>'
    key, *window = dog["portrait"]
    if key == "silent" and len(window) == 1:
        side, = window
        return rf"\input{{build/portrait-{side}.tex}}", mounted_portrait(side)
    filename = key + ".webp"
    if key == "album":
        name, = window
        sitters = stories[key]["sitters"]
        index = sitters.index(name)
        # The encyclopedia keeps the original panorama’s 25-year chronology.
        dog["facts"] = {"Sitting": str(1898 + 25 * index), **dog["facts"]}
        size = 1 / len(sitters)
        x, y = index * size, 0
        filename = "album.jpg"
    else:
        x, y, size = window
    picture = (r"\Portrait{" + stories[key]["image"] + "}"
               + "".join(f"{{{n:.7f}}}" for n in (x, y, size)))
    style = f"width:{100/size:.4f}%;left:{-100*x/size:.4f}%;top:{-100*y/size:.4f}%"
    photo = f'<span class="crop"><img src="../plates/{filename}" alt="" style="{style}"></span>'
    return picture, photo


def article(slug, dog, picture, stories):
    fields = [slug, dog["name"], dog["role"]]
    facts = "".join(rf"\Fact{{{tex(k)}}}{{{tex(v)}}}" for k, v in dog["facts"].items())
    yield r"\begin{Article}" + "".join("{" + tex(s) + "}" for s in fields)
    yield "    {" + picture + "}"
    yield "    {" + facts + "}"
    yield "    {" + tex(dog["lead"]) + "}"
    for title, text in dog["sections"].items():
        yield rf"\Topic{{{tex(title)}}}{{{tex(text)}}}"
    if key := dog.get("quotations"):
        for words, credit in stories[key]["quotations"]:
            yield rf"\smallskip\textit{{{tex(words)}}}\hfill\mbox{{{tex(credit)}}}\par"
    links = [rf"\PaperLink{{{key}}}{{{tex(stories[key]['title'])}}}" for key in dog["sources"]]
    yield r"\Sources{" + r" \enspace·\enspace ".join(links) + "}"
    yield r"\end{Article}"


def page(title, body):
    return f'''<!doctype html>
<!-- Generated from book/family.json by book/encyclopedia.py -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)} — History.dog</title>
<link rel="icon" href="../terrier.svg" type="image/svg+xml">
<link rel="stylesheet" href="../archive.css">
<link rel="stylesheet" href="../wiki.css">
</head>
<body>
<header class="mast wrap">
  <a class="brand" href="../index.html"><img src="../terrier.svg" alt="">history<span>.</span>dog</a>
  <nav><a href="index.html">Family index</a><a href="../index.html#find">Search</a></nav>
</header>
<main class="wrap">
  <div class="eyebrow">The Russell Dynasty</div>
  <h1>{escape(title)}</h1>
  {body}
</main>
<footer class="wrap">The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive</footer>
</body>
</html>
'''


def web_article(dog, image, stories, following):
    def source(key):
        story = stories[key]
        route = ("story/" if "caption" in story else "") + key
        return f'<li><a href="../index.html#{route}">{escape(story["title"])}</a></li>'

    facts = "".join(f"<dt>{escape(k)}</dt><dd>{escape(v)}</dd>" for k, v in dog["facts"].items())
    sections = "\n  ".join(f"<h2>{escape(k)}</h2><p>{escape(v)}</p>" for k, v in dog["sections"].items())
    if key := dog.get("quotations"):
        sections += "".join(quote_html(*quote) for quote in stories[key]["quotations"])
    sections = sections.replace("[citation needed]", '<sup class="citation">[citation needed]</sup>')
    return f'''<p class="byline">From <a href="index.html">the family encyclopedia</a></p>
  <aside>{image}<strong>{escape(dog["role"])}</strong><dl>{facts}</dl></aside>
  <p class="lead">{escape(dog["lead"])}</p>
  {sections}
  <h2 class="sources">Family papers</h2>
  <ol>{"".join(source(k) for k in dog["sources"])}</ol>
  <nav class="onward"><a href="index.html">All articles</a>{following}</nav>'''


def main():
    stories = read_stories()
    family = json.loads((ROOT / "book/family.json").read_text(encoding="utf-8"))
    wiki = ROOT / "site/wiki"
    wiki.mkdir(exist_ok=True)
    (ROOT / "build").mkdir(exist_ok=True)
    copyfile(ROOT / ("include/" + stories["album"]["image"] + ".jpg"), ROOT / "site/plates/album.jpg")
    articles, directory = [], []
    ids = list(family)
    for index, (slug, dog) in enumerate(family.items()):
        if not re.fullmatch("[a-z-]+", slug) or not dog["sources"]:
            raise ValueError(f"Check article ID and sources for {slug}")
        picture, photo = portrait(dog, stories)
        articles.extend(article(slug, dog, picture, stories))
        next_id = ids[(index+1) % len(ids)]
        following = f'<a href="{next_id}.html">{escape(family[next_id]["name"])} →</a>'
        body = web_article(dog, photo, stories, following)
        write(wiki / (slug + ".html"), page(dog["name"], body))
        directory.append(f'<a class="result" href="{slug}.html">{photo}<span><strong>{escape(dog["name"])}</strong>'
                         f'<small>{escape(dog["role"])}</small></span></a>')
    body = '<p class="byline">The family index &amp; biographical articles</p>\n  ' + "\n  ".join(directory)
    write(wiki / "index.html", page("The family encyclopedia", body))
    index = "\n".join(rf"    \IndexDog{{{slug}}}{{{tex(dog['name'])}}}" for slug, dog in family.items())
    write(ROOT / "build/encyclopedia.tex", "\\FamilyIndex{\n" + index + "\n}\n" + "\n".join(articles) + "\n")
    data = json.dumps(family, indent=2, ensure_ascii=False)
    write(ROOT / "site/family.js", f"// Generated from book/family.json.\nconst family = {data};\n")


if __name__ == "__main__":
    main()
