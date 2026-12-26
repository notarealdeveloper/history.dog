# Print a family edition

Use the [book build tools](../README.md#build-the-book). Make creates a
private Python environment under `build/pdf-env/` with PyMuPDF 1.26.7 on
the first run. To reuse an environment, set `PDF_PYTHON=/path/to/python3`.

```sh
make book CONFIG=examples/luna.json
make preview-book CONFIG=examples/luna-complete.json OUTPUT=build/complete
make validate-book CONFIG=examples/luna.json
make lulu CONFIG=examples/album.json OUTPUT=build/garden
```

`make book` without a configuration still opens the original LuaLaTeX book.
With a configuration it opens the personalized reading copy. The other
commands run headlessly. They create files locally and never submit an
order or collect payment.

## Choose the contents

Every book includes the frontispiece, Six sittings, all four generations,
the stories, photographs, diaries, letters, Archie Comics and The Encyclopedia.
The core family profiles always appear together in The Encyclopedia.
Only identified subjects with approved names get an article in print.

Each configuration is one UTF-8 JSON object. All fields are optional.
The [standard edition](../examples/default.json) includes every approved named subject and the Hanson photographs.
It includes Bucky and Caroline. Roxy’s article stays in the online archive.
[Luna’s selection](../examples/luna.json) adds humans to the core articles.
[Her complete edition](../examples/luna-complete.json) includes all groups.
[The album](../examples/album.json) adds other animals and uses the garden
cover. [The dogs of the family](../examples/encyclopedia.json) includes
every named, approved dog.

To keep just the core encyclopedia articles, use
[`examples/petie.json`](../examples/petie.json) or set all four groups to false.

```json
{
  "humans": false,
  "otherAnimals": false,
  "otherDogs": false,
  "places": false
}
```

| Field | Accepted values | Default |
| --- | --- | --- |
| `humans` | Include articles about people | `true` |
| `otherAnimals` | Include articles about animals other than dogs | `true` |
| `otherDogs` | Include articles about dogs outside the Russell Dynasty | `true` |
| `places` | Include articles about places | `true` |
| `recipient` | Plain text up to 80 characters, such as “For Luna,” | Empty |
| `dedication` | Plain text up to 480 characters, with `\n` for line breaks | Empty |
| `inscription` | Plain text up to 200 characters | Empty |
| `subtitle` | Plain text up to 100 characters on the front cover and title page | Empty |
| `cover` | An ID from [covers.json](covers.json) | `original` |
| `binding` | `hardcover` or `paperback` | `hardcover` |
| `color` | `standard` or `premium` | `premium` |
| `finish` | `matte` or `glossy` | `matte` |
| `quantity` | Integer from 1 to 25. Each PDF represents a single copy | `1` |
| `revision` | Optional exact snapshot ID from `build/approved.json` | Current snapshot |

Articles appear once in archive order. Older section switches and individual
article lists are ignored when creating a new book. Images within an article
or a comic stay with it.
The dedication leaf appears when any of the recipient, dedication or
inscription fields has text. Line breaks count against the limits. The
compositor fits the text to its frame and rejects excessive lines. Personal
text is drawn directly into the PDF. TeX and the browser handle the
reviewed manuscript before the customer text reaches the compositor.

## Inspect the files

The default destination is `build/custom/`. Use a separate `OUTPUT` for
each proof you want to keep. Keep this directory outside `site/` and Git.

| File | Purpose |
| --- | --- |
| `reading.pdf` | 6 × 9 inch reading copy with cloth covers, bookmarks, contents, selectable manuscript text and links |
| `interior.pdf` | Single pages for the printer with bleed and no interactive objects |
| `cover.pdf` | One wraparound sheet with back, spine and front |
| `manifest.json` | Snapshot, date, page count, one-based contents, geometry in points, SHA-256 digests and local preflight results |

Both `make book CONFIG=...` and `make preview-book` allow a short proof.
`make validate-book` and `make lulu` fail for lengths outside the product
limits. All four check paper sizes, image resolution and navigation. Local
preflight covers file geometry. Lulu's own validation and a physical proof
are still needed before production.

The reading PDF opens with the front cover and closes with the back cover.
Its page labels, bookmarks and links keep the printed folios intact.
The manifest records the PDF length in `readingPages`. Its `pages` and
contents use interior page numbers, as do the web preview and print quote.

The original pages keep their proportions within US Trade (6 × 9 inches).
The default is a matte hardcover in premium color.
The press files use a single flattened RGB image at 360 ppi per page.
Each interior page includes 0.125 inches of bleed on every edge. The
reading copy keeps the original type and lighter images. The selected
80 lb white coated stock supports 24–800 pages for casewrap and
32–800 for paperback. Where a final verso
is needed, the archive mark and edition date close the volume.

See the [Lulu Book Creation Guide](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
and [hardcover casewrap instructions](https://help.lulu.com/en/support/solutions/articles/64000308572-creating-your-hardcover-casewrap-cover).
For authoritative Lulu sizing, pass both `--cover-width` and
`--cover-height` in points to `book/custom.py`. A result inconsistent
with the selected paper, binding and page count stops the build.

## Update the archive

`make wiki-export` saves a working snapshot. `make print-review` refreshes it
and displays changes since the last approval. A new reader article appears
as a proposed addition with its permanent `entry-…` ID. Review the text,
the named photographs and whether the information is suitable for print.
Use `make approve-article SLUG=entry-fawn REVISION=123` with the exact slug
and revision ID shown in the diff. This prepares the reviewed version in
[family.json](family.json). Inspect `git diff` before publishing.

Reader-created animal albums must have a photograph already present in
Unidentified Animals. The first identified photograph becomes the portrait.
Additional photographs retain their archive captions. Entries with missing
artwork or unknown sources stay out of print. The subject’s kind, species
and breed determine its group. Sitters known only by a number stay
web-only. [publication.json](publication.json) records approved names for
print under `printNames`. Names in `captionNames` identify people or animals
in photographs without adding an article. Use `"print": false` on an
article or list its ID under `exclude` to withhold it.

Run `make book-pdf` after changing the source or the artwork. Its TeX
labels define the chapter boundaries. The same Chromium captures used by
the original book provide the approved articles. The compositor replaces
the onward link with navigation for the selected entries, rebuilds the
index, running titles and folios, and keeps navigation within the selected
edition. Inspect `build/approved.json` to find subject IDs,
available covers and the current snapshot.

To compose many selections from one unchanged press master, use the
prepared command after the first Make build. It accepts an explicit
edition date and writes into the specified directory.

```sh
build/pdf-env/bin/python3 -B book/custom.py preview --prepared \
  --config examples/luna.json --output build/luna --date 2026-12-21
build/pdf-env/bin/python3 -B tests/custom.py
build/pdf-env/bin/python3 -B tests/custom.py --render
```

The short tests check every combination of encyclopedia groups, page order,
eligibility, personalization and product geometry. The render run also
checks generated PDFs, including mixed-species albums. Neither test
uses Lulu or Stripe credentials.
