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

for key in ("petie", "charles", "piper", "mick", "greatest", "sea", "rescue"):
    paper = stories[key]
    text = unescape(re.sub("<[^>]+>", " ", paper["html"]))
    start = labels[key] - 1
    spread = "".join(pages[start:start+2])
    if "owner" in paper:
        assert paper["owner"] == "mickey" and paper["section"] == "The Silent Generation"
        spread = re.sub("The Silent Generation.*?Wilkes", "", spread)
    # Exclude the facing-page title and running heads between Charles's portrait and note.
    for block in re.findall(r"<p[^>]*>(.*?)</p>", paper["html"]):
        expected = unescape(re.sub("<[^>]+>", " ", block))
        assert compact(expected) in compact(spread), (key, expected)
    if key == "petie":
        assert "Union County" in text and "contributing to a cookbook" not in text
    if key == "charles":
        assert "Frankfurter" in text and text.strip().endswith("The note ends here.")
    if key == "sea":
        assert "Campbell's Corporation" in text and "source material." in text
    if key == "rescue":
        assert "Dammit man, he's been dry for hours! His hair is always like that." in text
    if key == "mick":
        assert "Piper was believed to be his fiancée." in text

album = stories["album"]
spread = "".join(pages[labels["album"]-1:labels["comics"]-1])
blocks = re.findall(r'<section class="sitting">(.*?)</section>', album["html"])
assert len(blocks) == len(album["sitters"])
for name, block in zip(album["sitters"], blocks):
    assert unescape(re.search(r"<h3>(.*?)</h3>", block)[1]) == name
    text = unescape(re.sub("<[^>]+>", " ", block))
    assert compact(text) in compact(spread), name
    assert not re.search(r"\b\d{4}\b", text), name
assert not re.search(r"\b\d{4}\b", spread)

comics = stories["comics"]["pages"]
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
    for source in dog["sources"]:
        assert f"p.{labels[source]}" in compact(pages[page-1])
        assert re.search(fr'index.html#(?:story/)?{source}"', html), (slug, source)

print(f"Verified {len(gallery)} plates, {len(stories)} papers and {len(family)} encyclopedia articles.")
