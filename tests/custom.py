"""Run python3 -B tests/custom.py [--render] after make book-pdf."""
from io import BytesIO
from itertools import product
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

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
ONLY_ARTICLES = dict.fromkeys(custom.PARTS, False)


class Editions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.family = custom.eligible(custom.load(custom.FAMILY))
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
        for switches in product([True, False], repeat=len(custom.PARTS)):
            cfg = dict(zip(custom.PARTS, switches))
            with self.subTest(**cfg):
                pages = self.pages(cfg)
                self.assertEqual(len(pages)%2, 0)
                self.assertEqual(pages[2]["kind"], "contents")
                keys = {p.get("key") for p in pages}
                for key, switch in (("petie", cfg["narrative"] or cfg["photographs"]),
                                    ("album", cfg["photographs"]), ("comics", cfg["comics"]),
                                    ("charles", cfg["diaries"]), ("piper", cfg["diaries"])):
                    self.assertEqual("paper:"+key in keys, switch)
                for i, page in enumerate(pages, 1):
                    if page.get("letter") and "key" in page:
                        self.assertEqual(i%2, 0)
                        self.assertEqual(pages[i]["slug"], page["slug"])
                    if page.get("key") == "paper:petie" and cfg["narrative"] and cfg["photographs"]:
                        self.assertEqual(i%2, 0)
                        self.assertEqual(pages[i]["src"], page["src"]+1)
                articles = [p for p in pages if p["kind"] == "article"]
                self.assertEqual([p["slug"] for p in articles], list(self.family))
                self.assertEqual([p["next"] for p in articles], list(self.family)[1:] + [None])

    def test_contents_follow_the_reader(self):
        pages = self.pages({})
        chapters = [part.get("title") for part in pages if not part.get("child")]
        self.assertEqual(chapters.count("Operation Retriever"), 1)
        self.assertIn("The Post War Years", chapters)
        self.assertNotIn("Sunday drives", chapters)
        self.assertTrue({"paper:call","paper:sea","paper:rescue"} <= {part.get("key") for part in pages})

    def test_approval_and_new_species(self):
        family = {**self.family, "pony":{"kind":"horse","name":"Test Horse"},
                  "pig":{"kind":"pig","name":"Test Pig"}, "hidden":{"print":False},
                  "pending":{"name":"Held for approval"}}
        with patch.object(custom, "load", return_value={"exclude":["pending"]}):
            eligible = custom.eligible(family)
        for slug in ("hidden","pending"):
            with self.assertRaises(ValueError):
                custom.validate({"encyclopedia":[slug]}, eligible, self.covers)
        chosen = ["pig","pony","petie","helen","petie"]
        pages = self.pages({**ONLY_ARTICLES,"encyclopedia":chosen}, eligible)
        articles = [p["slug"] for p in pages if p["kind"] == "article"]
        self.assertEqual(articles, [k for k in eligible if k in chosen])

    def test_web_estimates(self):
        # The mobile contents group consecutive spreads within one story.
        # Every displayed starting page must land on a printed heading.
        cases = []
        for switches in product((True, False), repeat=len(custom.PARTS)):
            for end in (0, 1, 3, len(self.family)):
                if not end and not any(switches):
                    continue
                for text in ("", "For Luna"):
                    raw = dict(zip(custom.PARTS, switches), dedication=text,
                               encyclopedia=list(self.family)[:end])
                    pages = self.pages(raw)
                    cases.append(dict(config=custom.validate(raw, self.family, self.covers),
                                      pages=len(pages),
                                      headings=[i for i,p in enumerate(pages,1) if "title" in p]))
        verify = """
            import {readFileSync} from 'node:fs';
            import assert from 'node:assert/strict';
            import {publicCatalog} from './orders/config.js';
            import {plan} from './site/order-plan.js';
            const catalog = publicCatalog({});
            const js = readFileSync('site/stories.js','utf8');
            const stories = JSON.parse(js.split('const stories = ')[1].trim().slice(0,-1));
            for (const sample of JSON.parse(readFileSync(0,'utf8'))) {
                const estimate = plan(sample.config, catalog, stories);
                assert.equal(estimate.pages, sample.pages);
                assert.ok(estimate.toc.every(row=>sample.headings.includes(row.page)));
            }
        """
        subprocess.run(["node", "--input-type=module", "-e", verify], cwd=ROOT,
                       input=json.dumps(cases), check=True, text=True)

    def test_long_index_and_limits(self):
        # Grow an in-memory fixture until the printer's maximum is reached.
        family = {}
        while 3 + len(family) + (len(family)+custom.PER_INDEX-1)//custom.PER_INDEX < lulu.MAX_PAGES:
            key = "subject-"+str(len(family))
            family[key] = {"name":key}
        pages = self.pages(ONLY_ARTICLES, family)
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
                    {"encyclopedia":["../petie"]}, {"encyclopedia":"petie"}, {"comics":1},
                    {**ONLY_ARTICLES, "encyclopedia":[]}):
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

    def test_mixed_species_proof(self):
        # Use the same approved category map as the order page. The albums
        # for Bucky and Caroline both use the underlying wiki kind "animal".
        catalog = custom.load(custom.BUILD/"approved.json")
        categories = ("The Russell Dynasty", "Humans", "Pigs", "Horses", "Other Animals")
        by_category = {}
        for subject in catalog["subjects"]:
            by_category.setdefault(subject["category"], subject["id"])
        selected = [by_category[k] for k in categories if k in by_category]
        raw = {**ONLY_ARTICLES, "encyclopedia":selected}
        config = custom.validate(raw, self.family, self.covers)
        pages = self.pages(raw)
        articles = [p["slug"] for p in pages if p["kind"] == "article"]
        self.assertCountEqual(articles, selected)
        if not RENDER:
            return
        with tempfile.TemporaryDirectory() as folder:
            proof = Path(folder)/"interior.pdf"
            with pdf.open(custom.MASTER) as source, layout.render(
                    source, pages, self.family, config, "2026-12-21", custom.BUILD) as doc:
                for page, item in zip(doc, pages):
                    if item["kind"] == "article":
                        self.assertIn("history.dog/wiki/"+item["slug"], page.get_text())
                        self.assertEqual(len(page.get_image_info()), 1)
                lulu.flatten(doc, proof, lulu.BLEED)
                lulu.preflight(proof, len(pages), lulu.WIDTH+2*lulu.BLEED, lulu.HEIGHT+2*lulu.BLEED)

    @unittest.skipUnless(RENDER, "pass --render to exercise the full PDF compositor")
    def test_print_files(self):
        entries = list(self.family)
        dogs = [s for s in entries if self.family[s].get("kind", "russell") in ("russell","dog")
                or self.family[s].get("facts",{}).get("Species") == "Dog"]
        people = [s for s in entries if self.family[s].get("kind") == "human"]
        cases = {p.stem:custom.load(p) for p in (ROOT/"examples").glob("*.json")}
        cases["dogs"] = {**ONLY_ARTICLES, "encyclopedia":dogs}
        cases["people"] = {**ONLY_ARTICLES, "encyclopedia":people}
        cases["histories"] = {**ONLY_ARTICLES, "narrative":True, "encyclopedia":[]}
        for binding, minimum in lulu.MIN_PAGES.items():
            # Find a minimum-length edition from available combinations.
            for switches in product((True, False), repeat=len(custom.PARTS)):
                base = dict(zip(custom.PARTS, switches), binding=binding)
                candidates = [dict(base, encyclopedia=entries[:end]) for end in range(len(entries)+1)
                              if end or any(switches)]
                valid = next((c for c in candidates if len(self.pages(c)) == minimum), None)
                if valid:
                    cases["minimum-"+binding] = valid
                    break
            self.assertIn("minimum-"+binding, cases)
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
                        if part["kind"] == "article":
                            self.assertIn("history.dog/wiki/"+part["slug"], p.get_text())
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
