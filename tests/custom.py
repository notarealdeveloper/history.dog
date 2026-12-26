"""Run python3 -B tests/custom.py [--render] after make book-pdf."""
from collections import Counter
from io import BytesIO
from itertools import product
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"book"))
sys.path.insert(0, str(ROOT))

import custom
import lulu
import print_layout as layout
import pymupdf as pdf
from orders.renderer import Press

RENDER = "--render" in sys.argv
if RENDER:
    sys.argv.remove("--render")
CORE = ["petie", "charles", "mickey", "piper", "whiskers", "yogi", "buddy", "jack", "archie"]
CORE_ONLY = dict(humans=False, otherAnimals=False, otherDogs=False, places=False)


def combinations():
    for switches in product((True, False), repeat=len(CORE_ONLY)):
        yield dict(zip(CORE_ONLY, switches))


class Editions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.family = custom.read_print_family()
        cls.covers = custom.load(custom.COVERS)
        cls.labels = custom.press_labels((custom.BUILD/"history-dog.aux").read_text())
        with pdf.open(custom.MASTER) as source:
            cls.toc = source.get_toc()

    def pages(self, raw, family=None):
        if family is None:
            family = self.family
        cfg = custom.validate(raw, family, self.covers)
        return custom.plan(cfg, family, self.labels, self.toc)

    def test_press_file_retry(self):
        with tempfile.TemporaryDirectory() as folder:
            request = Mock(path="/file/edition/cover")
            request.server.job = "edition"
            request.server.last.name = folder
            (Path(folder)/"cover.pdf").write_bytes(b"cover data")
            for _ in range(2):
                request.wfile = BytesIO()
                Press.do_GET(request)
                self.assertEqual(request.wfile.getvalue(), b"cover data")
            request.server.job = "next-edition"
            Press.do_GET(request)
            request.send_error.assert_called_once_with(404)

    def test_examples(self):
        for file in (ROOT/"examples").glob("*.json"):
            with self.subTest(file=file.name):
                pages = self.pages(custom.load(file))
                self.assertEqual(len(pages)%2, 0)
                self.assertTrue(all(p["kind"] for p in pages))

    def test_every_combination_and_facing_pages(self):
        # Exercise every group even if the current archive has no named
        # additions of one species. Preserve the approved manuscript order.
        family = {slug:self.family[slug] for slug in CORE}
        family.update(pony=dict(kind="animal", name="Fawn", facts={"Species":"Horse"}),
                      farm=dict(kind="place", name="The Family Farm"),
                      blank=dict(kind="human", name="  "),
                      aunt=dict(kind="human", name="Mary"),
                      retriever=dict(kind="animal", name="Rex", facts={"Species":"Dog"}),
                      numbered=dict(kind="animal", name="Unidentified Dog #3", facts={"Species":"Dog"}),
                      pig=dict(kind="animal", name="Penny", facts={"Species":"Pig"}),
                      withheld=dict(kind="animal", name="Jasper", print=False))
        additions = {"pony":"otherAnimals", "farm":"places", "aunt":"humans", "retriever":"otherDogs", "pig":"otherAnimals"}
        for cfg in combinations():
            with self.subTest(**cfg):
                pages = self.pages(cfg, family)
                self.assertEqual(len(pages)%2, 0)
                self.assertEqual(pages[1]["kind"], "frontispiece")
                self.assertEqual(pages[2]["kind"], "contents")
                self.assertEqual([p["src"] for p in pages if p["kind"] == "paper"],
                                 list(range(self.labels["paper:album"], self.labels["paper:encyclopedia"])))
                self.assertEqual([p["key"] for p in pages if p.get("key","").startswith("paper:")],
                                 [key for key in self.labels if key.startswith("paper:")])
                for i, page in enumerate(pages, 1):
                    if page.get("letter") and "key" in page:
                        self.assertEqual(i%2, 0)
                        self.assertEqual(pages[i]["slug"], page["slug"])
                    if page.get("key") == "paper:petie":
                        self.assertEqual(i%2, 0)
                        self.assertEqual(pages[i]["src"], page["src"]+1)
                selected = CORE + [slug for slug, group in additions.items() if cfg[group]]
                self.assertEqual([k for p in pages if p["kind"] == "index" for k in p["ids"]], selected)
                articles = [p for p in pages if p["kind"] == "article"]
                self.assertEqual([p["slug"] for p in articles], selected)
                self.assertEqual([p["next"] for p in articles], selected[1:] + [None])

    def test_legacy_content_options_cannot_change_the_book(self):
        legacy = dict(narrative=False, photographs=False, diaries=False, comics=False,
                      dedication="For Luna", binding="paperback", cover="garden")
        for ids in ([], ["petie"], ["unidentified", "helen", "../petie"]):
            for groups in ({}, CORE_ONLY):
                with self.subTest(ids=ids, groups=groups):
                    cfg = custom.validate(dict(legacy, encyclopedia=ids, **groups), self.family, self.covers)
                    expected = dict(dedication="For Luna", binding="paperback", cover="garden", **groups)
                    self.assertEqual(cfg, custom.validate(expected, self.family, self.covers))
                    self.assertEqual(cfg["encyclopedia"], CORE if groups else custom.selected_ids(self.family, {}))

    def test_contents_follow_the_reader(self):
        pages = self.pages({})
        chapters = [part.get("title") for part in pages if not part.get("child")]
        self.assertEqual(chapters.count("Operation Retriever"), 1)
        self.assertIn("The Post War Years", chapters)
        self.assertNotIn("Sunday drives", chapters)
        spread = [p for p in pages if p.get("slug") == "postwar"]
        self.assertEqual([p["running"] for p in spread], ["The Greatest Generation", "The Post War Years"])
        self.assertTrue({"paper:call","paper:sea","paper:rescue"} <= {part.get("key") for part in pages})

    def test_article_destinations(self):
        # Each screenshot rectangle must lead to its own source, including
        # individual strips, even when a dedication shifts the page numbers.
        planned = {p["key"]: p["src"] for p in self.pages({"dedication":"For Luna"})
                   if p["kind"] == "paper" and "key" in p}
        with pdf.open(custom.MASTER) as doc:
            for slug in custom.selected_ids(self.family, {}):
                if self.family[slug].get("printLeaves"):
                    continue  # Native PDF leaves link through the folio and website footer.
                links = (custom.BUILD/"wiki"/f"{slug}.tex").read_text()
                targets = re.findall(r"\{((?:paper|comic|dog):[^}]+)\}", links)
                page = doc[self.labels["dog:"+slug]-1]
                actual = Counter(link.get("page") for link in page.get_links())
                expected = Counter(self.labels[key]-1 for key in targets)
                self.assertFalse(expected - actual, slug)
                for key in targets:
                    if key.startswith("comic:"):
                        self.assertEqual(planned[key], self.labels[key])

    def test_default_matches_approved_named_articles(self):
        catalog = custom.load(custom.BUILD/"approved.json")
        config = custom.validate({}, self.family, self.covers)
        for key in CORE_ONLY:
            self.assertIs(config[key], True)
        expected = [(s["id"], s["name"]) for s in catalog["subjects"]]
        articles = [(p["slug"], p["title"]) for p in self.pages({}) if p["kind"] == "article"]
        self.assertEqual(articles, expected)
        self.assertEqual([slug for slug, _ in articles], custom.selected_ids(self.family, {}))
        self.assertEqual([p["slug"] for p in self.pages(CORE_ONLY) if p["kind"] == "article"], CORE)
        for slug, name in articles:
            self.assertNotEqual(slug, "unidentified")
            self.assertTrue(name.strip())
            self.assertNotRegex(name, r"(?i)^\s*(unknown|unnamed|unidentified)\b")

    def test_oscar_and_both_photos_follow_other_dogs(self):
        slug = "oscar-clegg-wilkes"
        for cfg in combinations():
            ids = [p["slug"] for p in self.pages(cfg) if p["kind"] == "article"]
            self.assertEqual(ids.count(slug), int(cfg["otherDogs"]))
        html = (custom.BUILD/"wiki"/(slug+".html")).read_text()
        for photo in ("oscar-in-the-woods.webp", "oscar-at-christmas.webp"):
            self.assertEqual(html.count('src="../plates/'+photo+'"'), 1)

    def test_simba_leaves_stay_with_his_article(self):
        slug = "entry-simba-kottapalli"
        for enabled in (True, False):
            pages = self.pages({"otherDogs": enabled})
            leaves = [p for p in pages if p.get("slug") == slug]
            self.assertEqual([p["leaf"] for p in leaves], [1, 2, 3, 4] if enabled else [])
            self.assertEqual(sum("title" in p for p in leaves), int(enabled))

    def test_web_estimates(self):
        # The mobile contents group consecutive spreads within one story.
        # Every displayed starting page must land on a printed heading.
        cases = []
        for groups in ({}, *combinations()):
            for text in ("", "For Luna"):
                raw = dict(groups, dedication=text)
                pages = self.pages(raw)
                cases.append(dict(config=raw, pages=len(pages),
                                  headings=[i for i,p in enumerate(pages,1) if "title" in p],
                                  articles=[[p["title"],i] for i,p in enumerate(pages,1)
                                            if p["kind"] in ("article","divider")]))
        verify = """
            import {readFileSync} from 'node:fs';
            import assert from 'node:assert/strict';
            import {configuration, publicCatalog} from './orders/config.js';
            import {plan} from './site/order-plan.js';
            const catalog = publicCatalog({});
            const js = readFileSync('site/stories.js','utf8');
            const stories = JSON.parse(js.split('const stories = ')[1].trim().slice(0,-1));
            for (const sample of JSON.parse(readFileSync(0,'utf8'))) {
                const estimate = plan(configuration(sample.config), catalog, stories);
                assert.equal(estimate.pages, sample.pages);
                assert.ok(estimate.toc.every(row=>sample.headings.includes(row.page)));
                assert.deepEqual(estimate.toc.slice(-sample.articles.length).map(row=>[row.title,row.page]),
                                 sample.articles);
            }
        """
        subprocess.run(["node", "--input-type=module", "-e", verify], cwd=ROOT,
                       input=json.dumps(cases), check=True, text=True)

    def test_long_index_and_limits(self):
        # Grow an in-memory fixture until the printer's maximum is reached.
        baseline = next(i for i,p in enumerate(self.pages({})) if p["kind"] == "index")
        family = {slug:self.family[slug] for slug in CORE}
        while baseline + 2 + len(family) + (len(family)+custom.PER_INDEX-1)//custom.PER_INDEX < lulu.MAX_PAGES-1:
            key = "subject-"+str(len(family))
            family[key] = {"kind":"human", "name":key}
        pages = self.pages({}, family)
        self.assertEqual(len(pages), lulu.MAX_PAGES)
        self.assertEqual([key for p in pages if p["kind"] == "index" for key in p["ids"]], list(family))
        for binding, minimum in lulu.MIN_PAGES.items():
            self.assertFalse(lulu.page_issues(minimum, binding))
            self.assertFalse(lulu.page_issues(lulu.MAX_PAGES, binding))
            for invalid in [minimum-2, minimum+1, lulu.MAX_PAGES+2]:
                self.assertTrue(lulu.page_issues(invalid, binding))

    def test_cover_geometry_and_products(self):
        for binding, color, finish in product(*custom.OPTIONS.values()):
            chosen = dict(binding=binding,color=color,finish=finish)
            cfg = custom.validate(chosen, self.family, self.covers)
            for key, value in chosen.items():
                self.assertEqual(cfg[key], value)
            n = len(self.pages(chosen))
            geo = lulu.geometry(n, binding)
            self.assertAlmostEqual(geo["width"], 2*(geo["wrap"]+geo["panelWidth"])+geo["spine"])
            self.assertAlmostEqual(geo["height"]/72, 10.75 if binding == "hardcover" else 9.25)
            override = lulu.geometry(n, binding, (geo["width"]+.1, geo["height"]))
            self.assertAlmostEqual(override["spine"], geo["spine"]+.1)
            with self.assertRaises(ValueError):
                lulu.geometry(n, binding, (850, 1000))
        self.assertEqual((lulu.WIDTH, lulu.HEIGHT), (432, 648))
        self.assertEqual(lulu.geometry(lulu.MIN_PAGES["hardcover"], "hardcover")["width"], 14*72)
        self.assertEqual(lulu.spine(444, "paperback"), 1.06)
        for n, width in [(24,.25),(84,.25),(85,.5),(141,.625),(444,1.25),(800,2.125)]:
            self.assertEqual(lulu.spine(n, "hardcover"), width)

    def test_reject_unsafe_or_ambiguous_input(self):
        for raw in ({"dedication":"x"*481}, {"subtitle":7}, {"title":"Hi"}, {"recipient":"x\0"},
                    {"quantity":False}, {"quantity":26}, {"cover":"../../include/x.png"},
                    {"humans":1}, {"otherAnimals":"yes"}, {"otherDogs":None}, {"places":0}):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                self.pages(raw)

    def test_plain_text(self):
        note = r"\input{secret} <b> & 100% $(echo test)"
        cfg = custom.validate({"dedication":note}, self.family, self.covers)
        with pdf.open() as proof:
            page = proof.new_page(width=lulu.WIDTH, height=lulu.HEIGHT)
            layout.front(page, pdf.Rect(50,36,380,560), cfg, "dedication", "2026-12-21")
            self.assertEqual(" ".join(page.get_text().split()), note)
            self.assertFalse(page.get_links())

    @unittest.skipUnless(RENDER, "pass --render to exercise the full PDF compositor")
    def test_print_files(self):
        cases = {p.stem:custom.load(p) for p in (ROOT/"examples").glob("*.json")}
        for binding, minimum in lulu.MIN_PAGES.items():
            # The shortest book now includes the complete manuscript and nine articles.
            cases["core-"+binding] = dict(CORE_ONLY, binding=binding)
            self.assertGreaterEqual(len(self.pages(CORE_ONLY)), minimum)
        for name, raw in cases.items():
            with self.subTest(name=name), tempfile.TemporaryDirectory() as folder:
                out = Path(folder)
                manifest = custom.compile_book(raw, out, "2026-12-21", None)
                pages = self.pages(raw)
                print(name, manifest["pages"], "pages", flush=True)
                self.assertEqual(manifest["pages"], len(pages))
                self.assertEqual(manifest["trimInches"], [6, 9])
                issues = lulu.page_issues(len(pages), raw.get("binding", "hardcover"))
                self.assertEqual(manifest["printable"], not issues)
                with pdf.open(out/"reading.pdf") as doc:
                    self.assertEqual(len(doc), len(pages)+2)
                    self.assertEqual(manifest["readingPages"], len(doc))
                    self.assertEqual(doc[0].get_label(), "Front cover")
                    self.assertEqual(doc[-1].get_label(), "Back cover")
                    self.assertIn("The Russell Dynasty", doc[0].get_text())
                    self.assertEqual(len(doc[0].get_image_info()), 1)
                    self.assertIn("It ain’t over ’til it’s over.", doc[-1].get_text())
                    self.assertIn("-Yogi", doc[-1].get_text())
                    self.assertEqual(doc[-1].get_links()[0]["uri"], "https://history.dog/")
                    for n, part in enumerate(pages, 1):
                        p = doc[n]
                        self.assertEqual(p.get_label(), str(n))
                        if part.get("slug") == "album":
                            portraits = p.get_image_info()
                            self.assertEqual(len(portraits), 3)
                            self.assertTrue(all(im["height"] >= 400 for im in portraits))
                        if part["kind"] in ("article", "article-continuation"):
                            self.assertIn("history.dog/wiki/"+part["slug"], p.get_text())
                            if "leaf" not in part:
                                self.assertEqual(len(p.get_image_info()), 1)
                        pixels = p.get_pixmap(matrix=pdf.Matrix(.18,.18),colorspace=pdf.csGRAY)
                        self.assertGreater(max(pixels.samples) - min(pixels.samples), 15)
                    if raw.get("dedication"):
                        note = " ".join(raw["dedication"].split())
                        self.assertIn(note, " ".join(doc[3].get_text().split()))
                with pdf.open(out/"interior.pdf") as doc:
                    self.assertEqual(len(doc), len(pages))
                    self.assertTrue(all(not p.get_fonts() and not p.get_links() for p in doc))


if __name__ == "__main__":
    unittest.main()
