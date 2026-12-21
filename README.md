# [history.dog](https://history.dog/)

The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive follows
**The Russell Dynasty** through two world wars and a rescue off the Scottish
coast. Dogs often change their names to the name of a human for “professional
reasons.”

[Read the illustrated book (PDF)](https://github.com/notarealdeveloper/history.dog/releases/latest/download/history-dog.pdf)
or browse the [family encyclopedia](https://history.dog/wiki/) and
[Archie’s comics](https://history.dog/#comics).

## Build the book

Run `make book` to typeset *The Russell Dynasty* and open `build/history-dog.pdf`
in your default viewer. Use `make book-pdf` to build without opening it.
Use Python 3.9 or newer and a full TeX Live installation with LuaLaTeX,
latexmk, EB Garamond, TeX Gyre Heros and TeX Gyre Chorus. The pictures are already in [include/](include/).

The reading order is at the end of [master.tex](master.tex). The macros
above it set the type, page layout, contents and links. Edit the prose in
[book/](book/). For a new spread, follow [the war diaries](book/diary.tex).

- `\Book{title}` groups spreads in the contents and sets the running title.
- `\Plate{web-id}{image-stem}{title}{caption}` places the picture on the
  left and links it to the matching gallery entry. Use `\Plate*` for a
  full-size clipping with a caption. Its title still appears in the contents.
- `\Chapter{dateline}{heading}` opens the facing page. Write ordinary
  paragraphs below it. Use `\Entry` for a dated item and `\Annotation`
  for a note at the foot of the page.
- The [letter from Pipes to Mick](book/piper.tex) uses the `Letter` environment.
  Preserve stanza breaks, use `\TurnSheet` to turn the page and add
  `\LetterNote` for an attribution outside the letter. In the reading order,
  `PersonalPapers` groups Mickey’s diary and the two letters after Charles.
- `\TrenchPortrait{left}` places one photograph and its original nameplate
  on the restored mount. Use `right` for Mickey. The crop centers
  in [book/web.py](book/web.py) drive both the page and the web reader.
- `\DiaryLeaf{text}` sets a handwritten entry on lined paper.
- `\Snapshots{file}{description}{file}{description}` pairs two prints from
  `include/`. Use PNG file stems, as in [Sunday drives](book/postwar.tex).
  The web edition uses the descriptions for alternate text and search.
- `\Quotation{words}{attribution}` sets a quotation. In an encyclopedia article,
  set `quotations` to the story ID to reuse its quotations in order.
- `\Sitting{name}{caption}` takes the next square from the family panorama.
  The caption prints in rust italics, whether it gives an era or a longer description.

Click a running title to return to the contents.

## Edit a biography or story

[book/family.json](book/family.json) supplies one article per dog for both
editions. Each article’s key gives its web address. For example, [Mickey](https://history.dog/wiki/mickey)
has a short lead, facts and sections, then a list of sources. Each source is
the ID of a photograph, diary entry, letter or album in the manuscript. The
book looks up its page number. The website links directly to the story.

For a portrait use the plate ID and the left edge, top edge and side of a
square as fractions of the image width. For a sitting use the album and its
caption name, as in `["album", "Jack"]`. The sitting order determines the
portrait and the original panorama year in the encyclopedia. Piper’s letter supplies her signature.

Use `make archive` to refresh the website and the book’s encyclopedia.
[book/web.py](book/web.py) reads the manuscript in order and translates
the formatting macros. [book/encyclopedia.py](book/encyclopedia.py) builds
the printed articles and the HTML pages. The generated website is checked
in so readers can open it directly. Run `make test` with Node.js and Poppler
to check the PDF text and destinations, article links and JavaScript.

## Add a comic

Put a full-page PNG in [site/comics/](site/comics/). Add a `\Comic` in
[book/comics.tex](book/comics.tex) with the filename stem, title, short
description and dialogue. Separate turns with `\par`. The same order
sets the printed pages, thumbnails and web reader. Each filename gives
the comic its own link, such as [The Long Way Home](https://history.dog/#comics/the-long-way).

## Preview the website

Run `make preview` with Python 3, then open [the album](http://127.0.0.1:8080/).
Run `make archive` again after editing the manuscript, then refresh the page.

## Add a photograph

Start with the [family history](BACKGROUND.md), the [working brief](PROMPT.md)
and the [original prompts](ORIGINAL-PROMPTS.md). Keep source pictures in
[include/](include/). Put the web version in [site/plates/](site/plates/).

Add an entry to `items` in [site/archive.js](site/archive.js). The image
filename is the entry’s `id` followed by `.webp`. The same ID gives the
picture its address, as in [#rescue](https://history.dog/#rescue).
Give the corresponding `\Plate` in the manuscript the same ID. Include it in
the relevant dogs’ sources in `book/family.json`.

## Publish

Cloudflare Workers serves [site/](site/) directly. With Node.js, npm and
Wrangler access to the domain, run `make deploy`. Supply account selection
and authentication through Wrangler outside the checkout. Run `make check`
to compare the live HTTPS files with the local edition.

For a new edition, attach the rebuilt `build/history-dog.pdf` to the latest
GitHub release for the same commit. The book link uses the stable filename
`history-dog.pdf`. Only the web files in `site/` go to Cloudflare.
