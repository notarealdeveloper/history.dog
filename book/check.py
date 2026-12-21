"""Check the edited manuscript, published pages and actual PDF destinations."""

import json
import re
from html import unescape
from subprocess import check_output
from unicodedata import normalize

from web import ROOT, read_stories


def compact(text):
    text = normalize("NFKC", text).replace("’", "'")
    return re.sub(r"\s+|-\s*\n", "", text)


def pdf_output(*args):
    return check_output([*args, "build/history-dog.pdf"], text=True)


stories = read_stories()
site = ROOT / "site"
pages = check_output(["pdftotext", "build/history-dog.pdf", "-"], text=True).split("\f")
destinations = {name: int(n) for n, name in re.findall(
    r'(\d+)\s+\[.*?\]\s+"(.+)"', pdf_output("pdfinfo", "-dests"))}
urls = pdf_output("pdfinfo", "-url")
log = (ROOT / "build/history-dog.log").read_text()
assert not re.search(r"Overfull|Missing character|Warning:", log)
labels = {}
aux = (ROOT / "build/history-dog.aux").read_text()
for key, number, target in re.findall(r"\\newlabel\{paper:(.*?)\}\{\{\}\{(\d+)\}\{\}\{(.*?)\}", aux):
    assert destinations[target] == int(number), (key, target)
    labels[key] = int(number)

gallery = re.findall(r"\{id:'(\w+)'", (site / "archive.js").read_text())
assert gallery == [key for key, paper in stories.items() if "caption" in paper]
for key in gallery:
    assert labels[key] % 2 == 0 and (site / f"plates/{key}.webp").is_file(), key
    assert f"https://history.dog/#{key}" in urls
    assert compact(stories[key]["caption"]) in compact(pages[labels[key]-1]), key

eras = {}
for key, paper in stories.items():
    if "era" in paper:
        eras.setdefault(paper["era"], key)
assert list(eras) == ["The Founding Patriarch", "The Silent Generation", "The Greatest Generation", "The Millenials"]
for number, (title, key) in zip(("I", "II", "III", "IV"), eras.items()):
    assert compact("ERA " + number + title) in compact(pages[labels[key]-1]), title
assert not any("PLATE" in compact(page) for page in pages)
assert "sentence-gap" in stories["charles"]["html"]

personal = [key for key, paper in stories.items() if paper.get("owner") == "mickey"]
assert personal == ["mickey", "mick", "piper"]
previous = "charles"
for key in personal:
    assert labels[key] == labels[previous] + 2, key
    previous = key

postwar = stories["postwar"]
assert labels["rescue"] + 2 == labels["postwar"] == labels["millenials"] - 2 == labels["comics"] - 4
assert "quotations" not in stories["greatest"]
camper, garden = postwar["snapshots"]
assert camper["alt"].startswith("Yogi & Unknown female, post-war era.") and "Whiskers" not in camper["alt"]
assert garden["alt"].startswith("Yogi & Whiskers")
assert "Wood Stock Full" in postwar["html"] and "The Woodstock Fetch" in postwar["html"]
for photo in postwar["snapshots"] + stories["millenials"]["snapshots"]:
    assert (ROOT / "include" / photo["file"]).read_bytes() == (site / "plates" / photo["file"]).read_bytes()
for words, credit in postwar["quotations"]:
    assert compact(words + credit) in compact(pages[labels["postwar"]]), words
    assert words + credit in unescape(re.sub("<[^>]+>", "", postwar["html"]))

for key in (*gallery, "charles", *personal, "postwar", "millenials"):
    paper = stories[key]
    text = " ".join(unescape(re.sub("<[^>]+>", " ", paper["html"])).split())
    start = labels[key] - 1
    spread = "".join(pages[start:start+2])
    if "owner" in paper:
        assert paper["owner"] == "mickey" and paper["section"] == "The Silent Generation"
        spread = re.sub("The Silent Generation.*?Wilkes", "", spread)
    # Check each paragraph independently of the portrait and running heads.
    for block in re.findall(r"<p[^>]*>(.*?)</p>", paper["html"]):
        expected = unescape(re.sub("<[^>]+>", " ", block))
        assert compact(expected) in compact(spread), (key, expected)
    if key == "petie":
        assert "Union County" in text and "contributing to a cookbook" not in text
        assert "chasing tail" in paper["caption"] and "big stick diplomacy" in paper["caption"]
    if key == "biography":
        assert "PLATE" not in compact(pages[start]) and "The encyclopedia entry" not in pages[start]
        assert "raised in New York City" in text and "“bitches” [sic?]" in text
    if key == "charles":
        assert "Frankfurter" in text and text.strip().endswith("The note ends here.")
    if key == "sea":
        assert "Campbell's Corporation" in text and "source material." in text
    if key == "rescue":
        assert "Dammit man, he's been dry for hours! His hair is always like that." in text
    if key == "mickey":
        excerpt = re.search(r'<div class="diary-leaf"><p>(.*?)</p>', paper["html"])[1]
        assert excerpt in stories["mick"]["html"] and "Piper" in text
        assert "card" not in paper and "in his pocket" in text and "when they first met" in text
        assert text.index("Dearest Pipes") < text.index("Oh, Mickey")
    if key == "piper":
        assert "Oh, Mickey, you're so fine." in text and "Always," in text
    if key == "mick":
        assert "Piper was believed to be his fiancée." in text

album = stories["album"]
assert next(iter(stories)) == "album" and labels["album"] + 2 == labels[gallery[0]]
spread = "".join(pages[labels["album"]-1:labels[gallery[0]]-1])
blocks = re.findall(r'<section class="sitting">(.*?)</section>', album["html"])
assert len(blocks) == len(album["sitters"])
for name, block in zip(album["sitters"], blocks):
    heading, caption = re.search(r'<h3>(.*?)</h3><p class="sitting-caption">(.*?)</p>$', block).groups()
    assert unescape(heading) == name and caption.strip() and block.count("<p") == 1
    text = unescape(re.sub("<[^>]+>", " ", block))
    assert compact(text) in compact(spread), name
    assert not re.search(r"\b\d{4}\b", text), name
assert not re.search(r"\b\d{4}\b", spread)

comics = stories["comics"]["pages"]
assert next(p for p in comics if p["id"] == "the-long-way")["aspectRatio"] == "1086 / 808"
dialogue = unescape(re.sub("<[^>]+>", "", stories["comics"]["html"]))
assert "Let’s take the long way." in dialogue and "Campbell’s soup!" in dialogue
assert "Guys stop it this joke isn't funny." in dialogue and "What took you so long?" not in dialogue
assert len(comics) == labels["encyclopedia"] - labels["comics"]
for index, comic in enumerate(comics):
    key = comic["id"]
    assert destinations[f"comic.{key}.2"] == labels["comics"] + index
    assert f"https://history.dog/#comics/{key}" in urls
    assert (site / "comics" / f"{key}.png").is_file()

family = json.loads((ROOT / "book/family.json").read_text())
for index, (slug, dog) in enumerate(family.items()):
    page = labels["encyclopedia"] + 1 + index
    assert compact(dog["name"]) in compact(pages[labels["encyclopedia"]-1])
    assert destinations[f"wiki.{slug}.2"] == page, slug
    assert f"https://history.dog/wiki/{slug}" in urls
    html = unescape((site / "wiki" / (slug + ".html")).read_text())
    for paragraph in [dog["lead"], *dog["sections"].values()]:
        assert compact(paragraph) in compact(pages[page-1]), slug
        assert paragraph in re.sub("<[^>]+>", "", html), slug
    if key := dog.get("quotations"):
        for words, credit in stories[key]["quotations"]:
            assert words in html and credit in html
            for pdf_page in (pages[page-1], pages[labels[key]]):
                assert compact(words + credit) in compact(pdf_page), words
    for source in dog["sources"]:
        assert f"p.{labels[source]}" in compact(pages[page-1]), (slug, source)
        assert re.search(fr'index.html#(?:story/)?{source}"', html), (slug, source)

assert compact("“It ain’t over ’til it’s over.” -Yogi") in compact(pages[-2])
assert compact("During the stock market bubble of the late 1990s before the crash, he was known simply as Mickey.") in compact(pages[1])

print(f"Verified {len(gallery)} plates, {len(stories)} papers and {len(family)} encyclopedia articles.")
