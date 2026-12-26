"""Run through stdin inside the production renderer, with the Worker revision."""
from hashlib import sha256
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from uuid import uuid4

import pymupdf as pdf
from orders.renderer import render, revision

if sys.argv[1] != revision:
    raise RuntimeError("The Worker and renderer have different archive revisions.")
note = "For the family in Waxhaw."
core = ["petie", "charles", "mickey", "piper", "whiskers", "yogi", "buddy", "jack", "archie"]
job = dict(id=str(uuid4()), date="2026-12-21", config=dict(
    revision=revision, dedication=note, humans=False, otherAnimals=False, otherDogs=False, places=False,
    binding="hardcover", color="premium", finish="matte"))
with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    result = render(job, folder)
    pages = result["pages"]
    index = next(row["page"] for row in result["toc"] if row["title"] == "The Encyclopedia")
    last_article = index + len(core)
    assert pages == last_article + last_article % 2
    assert result["sizes"] == {name:(folder/(name+".pdf" if name!="pages" else "pages.bin")).stat().st_size
                               for name in ("reading","interior","cover","pages")}
    assert result["printable"] and result["trimInches"] == [6, 9]
    for name, count in (("interior.pdf", pages), ("cover.pdf", 1), ("reading.pdf", pages+2)):
        assert sha256((folder/name).read_bytes()).hexdigest() == result["sha256"][name]
        with pdf.open(folder/name) as book:
            assert len(book) == count
            if name == "reading.pdf":
                assert note in book[3].get_text()
                assert "The Russell Dynasty" in book[0].get_text()
                assert "Yogi" in book[-1].get_text()
                assert [row["page"] for row in result["toc"] if row["page"] > index] == list(
                    range(index+1, last_article+1))
                for page, slug in enumerate(core, index+1):
                    assert "history.dog/wiki/"+slug in book[page].get_text()
    with (folder/"pages.bin").open("rb") as stream:
        for key in ["cover", *(str(n) for n in range(1, pages+1))]:
            position, size = result["images"][key]
            stream.seek(position)
            image = stream.read(size)
            assert len(image) == size and image.startswith(b"\xff\xd8")
    print(f"Verified {pages} interior pages, both covers, dedication and all proof images.")
