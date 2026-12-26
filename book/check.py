"""Check the edited manuscript, published pages and actual PDF destinations."""

import json
import re
import struct
from base64 import b64decode
from html import escape, unescape
from subprocess import check_output
from unicodedata import normalize

from encyclopedia import (ARCHIVE, WORDMARK, has_album, print_subjects, read_family,
                          read_print_family, source_ids, tex)
from supplement import SECTIONS
from subjects import CORE, PLACEHOLDER, group, selected_ids
from web import ROOT, bookends, mounted_portrait, read_stories


def compact(text):
    text = normalize("NFKC", text).replace("’", "'")
    return re.sub(r"\s+|-\s*\n", "", text)


def pdf_output(*args):
    return check_output([*args, "build/history-dog.pdf"], text=True)


stories = read_stories(split_spreads=True)
site = ROOT / "site"
reader = read_stories()
assert [s["title"] for s in reader.values() if s.get("era") == "The Greatest Generation"] == [
    "Air and sea", "Operation Retriever", "The Post War Years"]
operation = reader["call"]
assert list(operation["continuations"]) == ["sea", "rescue"]
for key, spread in [("call", operation), *operation["continuations"].items()]:
    for field in ("image", "caption", "html"):
        assert spread[field] == stories[key][field], (key, field)
pages = check_output(["pdftotext", "build/history-dog.pdf", "-"], text=True).split("\f")
destinations = {name: int(n) for n, name in re.findall(
    r'(\d+)\s+\[.*?\]\s+"(.+)"', pdf_output("pdfinfo", "-dests"))}
urls = pdf_output("pdfinfo", "-url")
log = (ROOT / "build/history-dog.log").read_text()
assert not re.search(r"Overfull|Missing character|Warning:|occurred when .* was incomplete", log)
labels = {}
aux = (ROOT / "build/history-dog.aux").read_text()
for key, number, target in re.findall(r"\\newlabel\{paper:(.*?)\}\{\{\}\{(\d+)\}\{\}\{(.*?)\}", aux):
    assert destinations[target] == int(number), (key, target)
    labels[key] = int(number)

home = (site / "index.html").read_text()
byline = "From " + ARCHIVE
assert f'id="archive-name">{byline}</span>' in home
assert byline in pdf_output("pdfinfo")
assert compact(byline).casefold() in compact(pages[0]).casefold()
assert home.index('id="display"') < home.index('id="collection"') < home.index('id="papers-title"')
assert home.index('id="papers-title"') < home.index('id="encyclopedia"') < home.index('id="comic-shelf"')

gallery = re.findall(r"\{id:'(\w+)'", (site / "archive.js").read_text())
assert gallery == [key for key, paper in stories.items() if "caption" in paper]
for key in gallery:
    assert labels[key] % 2 == 0 and (site / f"plates/{key}.webp").is_file(), key
    assert f"https://history.dog/#{key}" in urls
    assert compact(stories[key]["caption"]) in compact(pages[labels[key]-1]), key
assert "biography" not in stories and labels["silent"] == labels["petie"] + 2

eras = {}
for key, paper in stories.items():
    if "era" in paper:
        eras.setdefault(paper["era"], key)
assert list(eras) == ["The Founding Patriarch", "The Silent Generation", "The Greatest Generation", "The Millennials"]
for number, (title, key) in zip(("I", "II", "III", "IV"), eras.items()):
    assert compact("ERA " + number + title) in compact(pages[labels[key]-1]), title
assert not any("PLATE" in compact(page) for page in pages)
assert "sentence-gap" in stories["charles"]["html"]

personal = [key for key, paper in stories.items() if paper.get("owner") == "mickey"]
assert personal == ["mickey", "mick", "piper"]
previous = "silent"
for key in ("charles", *personal, "greatest"):
    assert labels[key] == labels[previous] + 2, key
    previous = key

postwar = stories["postwar"]
assert labels["rescue"] + 2 == labels["postwar"] == labels["millenials"] - 2 == labels["comics"] - 4
assert "The Post War Years" in pages[labels["postwar"] - 1].splitlines()
assert "Sunday drives" in pages[labels["postwar"]].splitlines()
assert "quotations" not in stories["greatest"]
greatest = re.sub("<[^>]+>", "", stories["greatest"]["html"])
assert greatest.startswith("In those days Yogi had a brother who lived in the country. When the war came, Whiskers Hancock Mahan took to the air. Yogi Clegg Wilkes went to sea.")
assert stories["call"]["caption"] == "The Greatest Generation planning Operation Retriever."
assert stories["sea"]["caption"] == "Yogi C. Wilkes and Captain Buddy Tillotson en route to the retrieval of Whiskers Hancock Mahan."
assert stories["rescue"]["caption"] == "Mission accomplished. Captain Buddy Tillotson was promoted for leading this mission, granting him the prestigious title of “Golden Retriever.”"
camper, garden = postwar["snapshots"]
assert camper["alt"].startswith("Yogi & Unknown female, post-war era.") and "Whiskers" not in camper["alt"]
assert garden["alt"].startswith("Yogi & Whiskers")
assert "Wood Stock Full" in postwar["html"] and "The Woodstock Fetch" in postwar["html"]
for photo in postwar["snapshots"] + stories["millenials"]["snapshots"]:
    assert (ROOT / "include" / photo["file"]).read_bytes() == (site / "plates" / photo["file"]).read_bytes()
assert "Yogi was known for his witty one-liners." in postwar["html"]
assert postwar["quotations"] == [
    ("“My dog? Skip!”", "-Yogi, review of “My Dog Skip (2000)”"),
    ("“Half the lies they tell about me aren’t true.”", "-Yogi"),
    ("“I never said most of the things I said.”", "-Yogi"),
    ("“When you come to a fork in the road take it”", "-Yogi"),
]
for number, (words, credit) in enumerate(postwar["quotations"]):
    block = '<blockquote class="small-quote">' if number else '<blockquote>'
    assert block + "<p>" + words in re.sub(r"</?span[^>]*>", "", postwar["html"])
    assert compact(words + credit) in compact(pages[labels["postwar"]]), words
    assert words + credit in unescape(re.sub("<[^>]+>", "", postwar["html"]))

for key in (*gallery, "charles", *personal, "postwar", "millenials"):
    paper = stories[key]
    html = paper.get("intro", "") + paper["html"]
    text = " ".join(unescape(re.sub("<[^>]+>", " ", html)).split())
    start = labels[key] - 1
    spread = "".join(pages[start:start+2])
    if "owner" in paper:
        assert paper["owner"] == "mickey" and paper["section"] == "The Silent Generation"
        if key != paper["owner"]:
            assert "The Silent Generation" not in spread
    # Check each paragraph independently of the portrait and running heads.
    for block in re.findall(r"<p[^>]*>(.*?)</p>", html):
        expected = unescape(re.sub("<[^>]+>", " ", block))
        assert compact(expected) in compact(spread), (key, expected)
    if key == "petie":
        assert "Kindly strike" not in text and "contributing to a cookbook" not in text
        assert 'Petie “tearing me apart” was entirely metaphorical,' in text
        assert "Union County" in text and "Several of the contributors were surprised it was published uncensored" in text
        assert '<p>-Catherine (“Cat”), Surname Unknown, resident of Union County Cat House.</p>' in html
        assert "as the term is considered derogatory, however accurate it might be in this particular instance." in text
        assert 'P.S. Please refrain from referring to me as “pussy”' in text
        assert paper["caption"].startswith("The first known portrait of Petie Mahan Clegg.")
        assert "Taken some time between the early 1990s and late 2000s." in paper["caption"]
        assert 'P.P.S. Same goes for “stray.” I have a house. Good day.' in text
        assert 'Professionally yours,' in text and '-The Editors.' in text
        assert "chasing tail" in paper["caption"] and "big stick diplomacy" in paper["caption"]
    if key == "charles":
        paragraphs = [re.sub("<[^>]+>", "", p) for p in re.findall(r"<p>(.*?)</p>", paper["html"])]
        index = next(i for i, p in enumerate(paragraphs) if p.endswith("resemblance to a Frankfurter."))
        assert paragraphs[index + 1].startswith("Frankfurters, like Hamburgers and other peoples of the German breed, are often thought by my people as simply different sorts of food.")
        assert paragraphs[index + 1].endswith("I therefore fear I saw you more as food than a man.")
        assert paragraphs[index + 2].startswith("But now, for the first time, I see you are a man like me.")
        assert paper["html"].endswith('<p class="signed">Charles Hancock Mahan<br>Western Front</p>')
        assert [line.strip() for line in pages[start+1].splitlines() if line.strip()][-2:] == [
            "Charles Hancock Mahan", "Western Front"]
    if key == "sea":
        assert "The authors of this collected volume have requested permission to publish the story from the Campbell’s Corporation, but they didn’t seem to be aware of the matter, suggesting the possibility of a typo or misinterpretation in the source material." in text
    if key == "rescue":
        assert "Dammit man, he’s been dry for hours! His hair is always like that." in text
    if key == "mickey":
        assert "Eastern Front" in text
        assert "EASTERNFRONT" in compact(pages[start+1]).upper()
        excerpt = re.search(r'<div class="diary-leaf"><p>(.*?)</p>', paper["html"])[1]
        assert excerpt in stories["mick"]["html"] and "Piper" in text
        assert "card" in paper and "in his pocket" in text and "when they first met" in text
        assert text.index("Dearest Pipes") < text.index("Oh, Mickey")
        assert text.endswith("Excerpt from Micky’s diary, in a letter to Piper.")
    if key == "piper":
        heading = "A letter from Piper, Mickey’s girlfriend and possible fiancée"
        assert paper["heading"] == heading and text.startswith("Oh, Mickey")
        assert compact(spread).startswith(compact(heading + " Oh, Mickey"))
        assert "Oh, Mickey, you're so fine." in text and "Always," in text
    if key == "mick":
        assert "Dearest Pipes," in text and "Always,<br>Mick</p>" in html
        assert "Piper was believed to be his fiancée." in text

album = stories["album"]
assert next(iter(stories)) == "album" and labels["album"] + 2 == labels[gallery[0]]
spread = "".join(pages[labels["album"]-1:labels[gallery[0]]-1])
blocks = re.findall(r'<section class="sitting">(.*?)</section>', album["html"])
assert len(blocks) == len(album["sitters"])
assert album["replacements"]["Petie Mahan Clegg"] == "sepia-portrait-of-petie-mahan-clegg-1.png"
assert album["replacements"]["Charles “Charlie” Hancock Mahan"] == "charlie-before-the-war.png"
album_captions = [
    "Founding Patriarch of the Russell Dynasty, and advocate of Big Stick Diplomacy.",
    "Dot Com Bubble, circa pets.com era before the crash.",
    "Before the war. Date unknown.",
    "Yogi & Whiskers in the Post-war suburban US.",
    "Unlike earlier members of the dynasty, Jack was an absent-minded creative type. He and his mind would often wander on long walks, frequently getting lost and needed some help to get back home.",
    "Active as a creator the post-war years, never serving in the military. He made his name drawing the family’s personal stories in his famous series, Archie Comics.",
]
assert len(blocks) == len(album_captions)
for position, (name, block) in enumerate(zip(album["sitters"], blocks)):
    if name in album["replacements"]:
        filename = album["replacements"][name]
        assert f'plates/{filename}' in block and "album.jpg" not in block
        assert (ROOT / "include" / filename).read_bytes() == (site / "plates" / filename).read_bytes()
    else:
        assert f'width:{100 * len(blocks)}%;left:{-100 * position}%' in block
    heading, caption = re.search(r'<h3>(.*?)</h3><p class="sitting-caption">(.*?)</p>$', block).groups()
    assert unescape(heading) == name and caption.strip() and block.count("<p") == 1
    assert unescape(re.sub("<[^>]+>", "", caption)) == album_captions[position], name
    text = unescape(re.sub("<[^>]+>", " ", block))
    assert compact(text) in compact(spread), name
    assert not re.search(r"\b\d{4}\b", text), name
assert not re.search(r"\b\d{4}\b", spread)

comics = stories["comics"]["pages"]
opener = stories["comics"]
assert opener["introduction"] == "What did you expect him to do for a living?"
assert list(filter(None, pages[labels["comics"]-1].splitlines())) == [opener["title"], opener["introduction"]]
assert "A selection of Archie" not in stories["millenials"]["html"]
assert "aspectRatio" not in next(p for p in comics if p["id"] == "the-long-way")
dialogue = unescape(re.sub("<[^>]+>", "", stories["comics"]["html"]))
assert "Let’s take the long way." in dialogue and "Campbell’s soup!" in dialogue
assert "Guys stop it this joke isn't funny." in dialogue and "What took you so long?" not in dialogue
comic_ids = [page["id"] for page in comics]
assert comic_ids.index("small-change") == comic_ids.index("safe-deposit") + 1
sections = re.findall(r'<section class="comic-page">(.*?)</section>', stories["comics"]["html"])
strips = dict(zip(comic_ids, sections, strict=True))
assert "bowl cut" in strips["supper-time"] and "girl in glasses" not in strips["supper-time"]
assert "rescue launch" in strips["fluff-dry"] and "backyard" not in strips["fluff-dry"]
assert re.findall("“([^”]+)”", re.sub("<[^>]+>", "", strips["fluff-dry"])) == [
    "Hold still Whiskers", "Not done yet", "Be patient",
    "Buddy! He’s been dry for hours! His hair is always like that!",
]
ending = [
    "“I'm so dirty, I was thinking you could... clean my pipes.”",
    "[REDACTED]¹",
    "¹ This comic is from the archive of a short lived publication known as Dirty Bitch Magazine.",
]
long_way = strips["the-long-way"]
transcript = re.search(r"<p>(.*)</p>", long_way)[1]
lines = [unescape(re.sub("<[^>]+>", "", line)).strip() for line in transcript.split("<br>")]
assert lines[-3:] == ending
assert lines[:2] == ["“Walk me home, Mickey?”", "“Sure, Pipes!”"]
assert "Let’s take the long way." in lines[2]
beach = unescape(re.sub("<[^>]+>", "", strips["in-a-fix"]))
assert re.findall("“([^”]+)”", beach) == ["Sorry baby, I’m fixed.", "Can you fix me?", "Fine."]
assert beach.index("Fine.") < beach.index(ending[1]) < beach.index("Three beachgoers")
assert beach.endswith(ending[2])
layout = (ROOT / "build/the-long-way.html").read_text()
for text in ending:
    assert text.strip("“”") in " ".join(unescape(re.sub("<[^>]+>", " ", layout)).replace(" .", ".").split())
source = (ROOT / "include/the-long-way-original.png").read_bytes()
comic = (site / "comics/the-long-way.png").read_bytes()
assert comic[16:20] == source[16:20] and comic[20:24] > source[20:24]
assert "Petie tiptoes away with the steak." in strips["safe-deposit"]
assert re.findall("“([^”]+)”", strips["small-change"]) == ["Just a ten?", "How do you mean?", "Ten is balls."]
assert len(comics) + 1 == labels["encyclopedia"] - labels["comics"]
assert re.findall(r"\\newlabel\{comic:([^}]+)\}", aux) == comic_ids
assert re.findall(r"https://history\.dog/comics/(\S+)", urls) == comic_ids
for index, comic in enumerate(comics, start=1):
    key = comic["id"]
    standalone = (site / "comics" / f"{key}.html").read_text()
    assert f'<link rel="canonical" href="https://history.dog/comics/{key}">' in standalone
    assert f'<h1>{escape(comic["title"])}</h1>' in standalone
    assert f'<img src="{key}.png" alt="{escape(comic["alt"])}"' in standalone
    dialogue = re.search(r"<p>(.*)</p>", strips[key])[1]
    assert f'<p data-index="{index}">{dialogue}</p>' in standalone
    assert f'alt="{escape(comic["alt"])}"' in strips[key], key
    target = re.search(r"\\newlabel\{comic:" + key + r"\}\{\{\}\{\d+\}\{\}\{(.*?)\}", aux)[1]
    assert destinations[target] == destinations[f"comic.{key}.2"] == labels["comics"] + index, key
    image = site / "comics" / f"{key}.png"
    if "aspectRatio" not in comic:
        with image.open("rb") as png:
            width, height = struct.unpack(">II", png.read(24)[16:])
        assert f'width="{width}" height="{height}"' in strips[key], key
    else:
        assert image.is_file()

archive = read_family()
directory = json.loads((site / "family.js").read_text().split("const family = ", 1)[1].strip().removesuffix(";"))
seed = json.loads((ROOT / "build/wiki-seed.json").read_text())
assert list(directory) == list(seed) == list(archive), "Use the archive order on the homepage and wiki"
web_ids = [slug for slug, article in archive.items() if article.get("kind") != "unidentified"]
index = (site / "wiki/index.html").read_text()
sections = re.findall(r'<h[23] id="([^"]+)">([^<]+)</h[23]>\s*<div class="directory"[^>]*>(.*?)</div></section>', index, re.S)
assert [label for _, label, _ in sections] == ["The Russell Dynasty", "Other Dogs", "The Humancyclopedia", "Live Stock Photos", "Places"]
for (anchor, label, cards), category in zip(sections, ("core", "otherDogs", "humans", "otherAnimals", "places")):
    assert f'<a href="#{anchor}">{label}</a>' in index
    assert re.findall(r'<a class="result" href="([a-z-]+)\.html"', cards) == [
        key for key in web_ids if group(key, archive[key]) == category], label
landing = (site / "wiki/unidentified.html").read_text()
assert 'id="upload-photos"' in landing and '<div class="snapshot-album"></div>' in landing
assert '<figure' not in landing and 'href="unidentified.html"' in index
for slug, following in zip(web_ids, web_ids[1:] + web_ids[:1]):
    record = directory[slug]
    article = (site / f"wiki/{slug}.html").read_text()
    assert record["name"] == seed[slug]["name"] == archive[slug]["name"]
    assert f'<h1>{escape(record["name"])}</h1>' in article
    if record.get("kind") == "human":
        assert not seed[slug]["lead"] and '<main id="article">\n    <h1>' in article, slug
    assert f'href="{following}.html">{escape(archive[following]["name"])} →</a>' in article
    assert record["thumbnail"].replace('src="plates/', 'src="../plates/') in article, slug
    for paragraph in [archive[slug]["lead"], *archive[slug]["sections"].values()]:
        assert compact(paragraph) in compact(unescape(re.sub("<[^>]+>", "", article))), slug

reviewed = read_print_family()
ids = selected_ids(reviewed, {})
family = {slug: reviewed[slug] for slug in ids}
# Shared photographs belong to every reviewed sitter, but never twice on one profile.
supplement_plates = []
dog_plates = set()
for slug, subject in family.items():
    portrait = subject.get("portrait", [])
    files = [photo["file"] for key in ("gallery","linkedPhotos") for photo in subject.get(key, ())]
    if len(portrait) == 4:
        files.append(portrait[0] + ".webp")
    assert len(files) == len(set(files)), slug
    if group(slug, subject) in SECTIONS:
        supplement_plates.extend(files)
    else:
        dog_plates.update(files)
def plates(slug):
    subject = family[slug]
    return {p["file"] for f in ("gallery", "linkedPhotos") for p in subject.get(f, [])} | (
        {subject["portrait"][0] + ".webp"} if len(subject.get("portrait", [])) == 4 else set())
assert {"ron-caroline.webp","ron-caroline-chair.webp","caroline-asleep.webp"} <= plates("ron") & plates("caroline")
assert "helen-hats.webp" in plates("helen") & plates("ron")
assert "dan-bucky.webp" in plates("dan") & plates("bucky")
assert "christopher-abbey.webp" in plates("christopher") & plates("abbey")
assert "yogi-and-buddy-sofa.webp" in plates("yogi") & plates("buddy")
assert "baby-hayes-family.webp" in plates("entry-mark-tillotson") & plates("entry-meimei-wilkes") & plates("entry-luna-wilkes")
assert {"pasture-horses.webp","foal.webp"}.isdisjoint(dog_plates | set(supplement_plates))
assert {"horse-by-fence.webp", "mark-and-chicken.webp", "briarwood-farm.webp",
        "family-at-the-lockers.webp", "james-clegg-banjo.webp"} <= set(supplement_plates)
assert {"yogi-and-buddy-sofa.webp","petie-helen.webp","cynthia-clegg-family-wagon.webp"} <= dog_plates
approved = json.loads((ROOT / "build/approved.json").read_text())["subjects"]
assert [s["id"] for s in approved] == list(print_subjects(directory)) == list(reviewed)
assert [s["name"] for s in approved] == [a["name"] for a in reviewed.values()]
assert CORE <= family.keys() and all(not PLACEHOLDER.match(a["name"]) for a in family.values())
assert {key for key in destinations if key.startswith("wiki.")} == {f"wiki.{slug}.2" for slug in ids}
assert re.findall(r"\\newlabel\{dog:([^}]+)\}", aux) == ids
assert re.findall(r"https://history\.dog/wiki/(\S+)", urls) == ids
generated = (ROOT / "build/encyclopedia.tex").read_text().splitlines()[1:]
assert [line for line in generated if line.startswith(r"\Supplement")] == [
    r"\SupplementTitle{Supplementary Materials}{Pictures without dogs}",
    r"\SupplementSection{humans}{The Humancyclopedia}",
    r"\SupplementSection{otherAnimals}{Live Stock Photos}",
    r"\SupplementSection{places}{Places}"]
assert [line for line in generated if not line.startswith(r"\Supplement")] == [
    (rf"\LongArticle{{{slug}}}{{{tex(article['name'])}}}{{{len(article['printLeaves'])}}}"
     if article.get("printLeaves") else rf"\Article{{{slug}}}{{{tex(article['name'])}}}")
    for slug, article in family.items()]
following_ids = dict(zip(ids, ids[1:] + ids[:1]))
assert "Big Stick diplomacy" in family["petie"]["lead"]
assert family["petie"]["portrait"] == ["petie", 0, 0, 1], "Keep Petie’s full signed portrait in the encyclopedia"
petie_html = (site / "wiki/petie.html").read_text()
assert 'id="section-personal-life">Personal Life</h2>' in petie_html
assert f'href="helen.html">{escape(archive["helen"]["name"], quote=False)}</a>' in petie_html.split("<article>")[1]
for item in family["petie"]["gallery"]:
    assert f'src="../plates/{item["file"]}"' in petie_html
assert petie_html.count('<figcaption>Petie. Location unknown.</figcaption>') == 5
assert archive["helen"]["portrait"][0] + ".webp" == family["petie"]["gallery"][-1]["file"]
assert "Helen Mahan" in family["petie"]["sections"]["Personal Life"]
assert "speak softly and carry a big stick" in family["petie"]["lead"]
assert family["buddy"]["lead"].startswith("Captain Buddy Tillotson of Camp Bell commanded Operation Retriever")
assert "stick outside" not in (site / "wiki/petie.html").read_text()
assert "leave the stick outside" in stories["petie"]["caption"]
assert family["charles"]["name"] == "Charles Hancock Mahan"
correspondent = family["mickey"]["name"]
assert correspondent == "Michael “Micky” Clegg Wilkes"
assert family["mickey"]["facts"]["Service"] == "Eastern Front"
assert family["charles"]["facts"]["Service"] == "Western Front"
assert family["piper"]["references"]["Letter from the Eastern Front"] == ["mick"]
assert correspondent in album["sitters"] and correspondent in stories["mick"]["html"]
assert bookends()["caption"][0] == f"{correspondent}, 1923."
assert "Mahan Wilkes" not in " ".join(pages)
for published in [site / "index.html", *site.glob("*.js"), *site.glob("wiki/*.html")]:
    assert "Mahan Wilkes" not in published.read_text(), published
diarists = [key for key, story in stories.items() if "card" in story]
assert diarists == ["charles", "mickey"] == [key for key in family if key in diarists]
for slug in ("jack", "archie"):
    name = family[slug]["name"]
    assert name in album["sitters"] and name in stories["millenials"]["html"]
    assert family[slug]["lead"].startswith(name + " ")
    assert any(photo["alt"].startswith(name) for photo in stories["millenials"]["snapshots"])
for name in diarists:
    assert family[name]["role"] == "Fallen hero"
    lead = family[name]["lead"]
    assert "member of The Russell Dynasty" in lead and "died tragically young in the Great War" in lead
    assert "diary has inspired a generation" in lead
    side = family[name]["portrait"][1]
    assert stories[name]["card"] == mounted_portrait(side)
    assert compact(family[name]["name"]) in compact(pages[labels[name]-1])
    assert f"portrait-{side}.tex" in log
opening = "Famous for their war diaries, this generation endured hardships unknown to future generations."
meeting = "Charles Hancock Mahan was hunting in the trenches around the same time as Michael “Micky” Clegg Wilkes, though historians don’t believe they ever met."
assert opening + r"\n\n" + meeting in (site / "archive.js").read_text()
intro = re.findall(r"<p>(.*?)</p>", stories["silent"]["html"])
assert [re.sub("<[^>]+>", "", p) for p in intro[:2]] == [opening, meeting]
assert "When the family came to put the papers in order, they found that each man had written about the hardships they faced in the trenches in the great war against the German breeds." in intro[2]
assert meeting.replace("Charles Hancock Mahan", "He") in family["charles"]["lead"]
assert "No known pictures of Charles have yet been found. The portrait here is a reconstruction, though the family says they’re pretty sure they have some pictures of him somewhere." in family["charles"]["sections"]["Portraits and depictions"]
assert "that that goddamn puppet was not in any way based on him." in family["mickey"]["sections"]["Portrayals"]
medal = family["whiskers"]["sections"]["St. Christopher medal"]
assert medal in greatest and "not believed to have been Catholic" in medal and "as traditionally understood" in medal
cryonics = family["yogi"]["sections"]["Cryonics rumor"]
assert "Yogi’s family had him cryogenically frozen following his death" in cryonics
assert "have not been substantiated" in cryonics and "no receipt from a licensed veterinarian" in cryonics
dates = "Early 1990s (exact date unknown) – Circa 2010 (date unknown)"
assert family["petie"]["facts"]["Dates"] == dates and dates in petie_html
assert "Early 1990s to late 2000s (date unknown)" in home
assert 'id="expand-photo"' not in home
assert 'href="#album"' in home

# The 2x browser capture is embedded as a single image. Validate what Chrome
# actually displayed and match each PNG to the image in the assembled PDF.
images = {int(p): (int(w), int(h)) for p, w, h in re.findall(
    r"^\s*(\d+)\s+\d+\s+image\s+(\d+)\s+(\d+)", pdf_output("pdfimages", "-list"), re.M)}
encyclopedia = labels["encyclopedia"]
globe = (site / "globe.svg").read_text()
embedded = re.search(r'href="data:image/svg\+xml;base64,([^"]+)"', globe)
assert embedded and b64decode(embedded[1]) == (site / "terrier.svg").read_bytes()
for slug in ("index", *archive):
    assert 'src="../globe.svg"' in (site / f"wiki/{slug}.html").read_text()
assert images[encyclopedia] == struct.unpack(">II", (ROOT / "build/wiki/globe.png").read_bytes()[16:24])
for filename in ("index.html", "piper.html"):
    assert 'src="../plates/piper-charcoal.webp"' in (site / "wiki" / filename).read_text()
assert (site / "plates/piper-charcoal.webp").is_file()
assert "The Encyclopedia" in pages[encyclopedia-1] and "The Encyclopedia" in pages[2]
assert "Encyclopedic Repository" not in pages[encyclopedia-1]
assert all("Family index" not in page for page in pages)
assert "<h1>The Encyclopedia</h1>" in (site / "wiki/index.html").read_text()
assert next(iter(family)) == "petie"
article_tops = {}
page_width, page_height = map(float, re.search(r"Page size:\s+([\d.]+) x ([\d.]+)", pdf_output("pdfinfo")).groups())
next_page = encyclopedia + 1
previous_group = None
for slug, dog in family.items():
    current_group = group(slug, dog)
    if current_group in ("humans","otherAnimals","places") and current_group != previous_group:
        if previous_group not in ("humans","otherAnimals","places"):
            assert "Supplementary Materials" in pages[next_page-1]
            assert "Pictures without dogs" in pages[next_page-1]
            next_page += 1
        next_page += 1
    previous_group = current_group
    page = next_page
    next_page += len(dog.get("printLeaves", [None]))
    assert destinations[f"wiki.{slug}.2"] == page, slug
    target = re.search(r"\\newlabel\{dog:" + slug + r"\}\{\{\}\{\d+\}\{\}\{(.*?)\}", aux)[1]
    assert destinations[target] == page, slug
    assert f"https://history.dog/wiki/{slug}" in urls
    stem = ROOT / "build/wiki" / slug
    if leaves := dog.get("printLeaves"):
        # Check the actual paper leaves, including selectable text and each illustration.
        count = int(re.search(r"Pages:\s+(\d+)", check_output(
            ["pdfinfo", str(stem.with_suffix(".leaves.pdf"))], text=True))[1])
        assert count == len(leaves)
        raw = check_output(["pdftotext", "-f", str(page), "-l", str(page+count-1), "-raw",
                            "build/history-dog.pdf", "-"], text=True)
        written = compact(raw)
        unwrapped = re.sub(r"\s+", "", normalize("NFKC", raw).replace("’", "'"))
        for passage in (dog["lead"], *dog["sections"].values(), dog["role"],
                        *(pic["caption"] for pic in dog.get("gallery", []))):
            for paragraph in passage.split("\n\n"):
                assert compact(paragraph) in written or compact(paragraph) in unwrapped, (slug, paragraph)
        for offset, content in enumerate(leaves):
            if "Portrait and facts" in content or any(key.endswith(".webp") for key in content):
                assert page+offset in images, (slug, offset)
        continue
    assert images[page] == struct.unpack(">II", stem.with_suffix(".png").read_bytes()[16:24])
    # Sample down the middle until the cream paper gives way to the screenshot.
    column = check_output(["pdftoppm", "-singlefile", "-f", str(page), "-r", "72",
                           "-x", str(int(page_width/2)), "-W", "1", "-H", str(int(page_height/8)),
                           "build/history-dog.pdf"]).split(b"\n", 3)[-1]
    article_tops[slug] = next(row for row, pixel in enumerate(struct.iter_unpack("3s", column))
                              if pixel[0] != column[:3])
    text = stem.with_suffix(".txt").read_text()
    html = unescape(stem.with_suffix(".html").read_text())
    assert f'<h1>{dog["name"]}</h1>' in html and dog["name"] in text, slug
    assert "<script" not in html and "Family index" not in text
    checked = html + text
    assert "pasture-horses.webp" not in html and "foal.webp" not in html
    assert not re.search(r"\b(?:unidentified|unnamed|unknown person)\b|\b\w+ #\d+\b|\[\[", checked, re.I), slug
    # The next article belongs to the full edition. Only the body survives
    # in a custom edition, so every link there must work with all other groups off.
    body, onward = html.split('<nav class="onward">')
    following = following_ids[slug]
    assert f'href="{following}.html">{family[following]["name"]} →</a>' in onward, slug
    for target in re.findall(r'href="([a-z-]+)\.html"', body):
        if target != "index":
            assert group(target, family[target]) in ("core", group(slug, dog)), (slug, target)
    printed = compact(text)
    if slug == "petie":
        assert compact(dates) in printed
    assert compact(byline) in printed, slug
    assert compact(" ".join(WORDMARK)) in printed
    for paragraph in [dog["lead"], *dog["sections"].values()]:
        assert compact(paragraph) in printed, (slug, paragraph)
        assert compact(paragraph) in compact(re.sub("<[^>]+>", "", html)), slug
    links = stem.with_suffix(".tex").read_text()
    assert set(re.findall(r"\{dog:([^}]+)\}", links)) <= family.keys(), slug
    assert f"{{dog:{following}}}" in links, slug
    for item in [*dog.get("gallery", []), *dog.get("linkedPhotos", [])]:
        assert compact(item["caption"]) in printed
    if dog.get("kind") == "human":
        assert not dog["lead"] and '<main id="article">\n    <h1>' in html, slug
    if has_album(dog):
        assert html.count("<figure ") == len(dog.get("gallery", [])) + len(dog.get("linkedPhotos", [])) + int("portrait" in dog)
        if "portrait" in dog:
            assert compact(dog["role"]) in printed and 'id="photograph"' in html
        else:
            assert "Also pictured in the album under" in text
        assert 'id="references"' not in html and not source_ids(dog, stories)
        continue
    references = re.search(r'<ol class="references">(.*?)</ol>', html)[1]
    sources = list(dict.fromkeys(source for refs in dog["references"].values() for source in refs))
    assert source_ids(dog, stories) == sources
    hrefs = re.findall(r'href="([^"]+)"', references)
    assert len(hrefs) == len(sources), slug
    article = html.split('<main id="article">', 1)[1].split('</main>', 1)[0]
    for number, (source, href) in enumerate(zip(sources, hrefs), 1):
        if source.startswith("comics/"):
            key = source.removeprefix("comics/")
            assert key in comic_ids and href == f"../comics/{key}.html", (slug, source)
            target = f"comic:{key}"
        else:
            assert source in labels, (slug, source)
            route = ("story/" if "caption" in stories[source] else "") + source
            assert href == f"../index.html#{route}", (slug, source)
            target = f"paper:{source}"
        # Each inline title, reference and superscript gets at least one
        # rectangle. A link that wraps across lines can cover several.
        direct = article.count(f'href="{href}"')
        citations = article.count(f'href="#cite-{number}"')
        assert links.count(f"{{{target}}}") >= direct + citations, (slug, source)
assert next_page - 1 == len(pages)-2
assert len(set(article_tops.values())) == 1 and 0 < article_tops["jack"] < page_height / 16, article_tops
ends = bookends()
assert ends["surnames"] == "Differences in surname are due to the common practice among the Russells of adopting a human’s name for “professional reasons.” This accounts for the six surnames adopted by the various members of the family."
assert ends["surnames"] in re.sub("<[^>]+>", "", (site / "wiki/index.html").read_text())
assert compact(ends["surnames"]) in compact(pages[2])
assert (site / "plates" / ends["portrait"]).read_bytes() == (ROOT / "include" / ends["portrait"]).read_bytes()
assert compact("".join(ends["quote"])) in compact(pages[-2])
assert ends["caption"] == [line.strip() for line in pages[1].splitlines() if line.strip()][-4:]
assert compact("“It ain’t over ’til it’s over.” -Yogi") in compact(pages[-2])
assert [line.strip() for line in pages[1].splitlines() if line.strip()][-4:] == [
    f"{correspondent}, 1923.",
    "During the stock market bubble",
    "of the late 1990s before the crash,",
    "he was known simply as Mickey.",
]

print(f"Verified {len(gallery)} illustrated spreads in {len(eras)} eras, {len(stories)} papers and {len(family)} encyclopedia articles.")
