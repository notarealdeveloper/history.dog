# [history.dog](https://history.dog/)

From The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive

Follow **The Russell Dynasty** through two world wars and a rescue off the Scottish
coast. Differences in surname are due to the common practice among the
Russells of adopting a human’s name for “professional reasons.”

[Read the illustrated book (PDF)](history-dog.pdf)
or browse the [family encyclopedia](https://history.dog/wiki/) and
[Archie’s comics](https://history.dog/#comics).

## Build the book

Run `make book` to typeset *The Russell Dynasty* and open `build/history-dog.pdf`
in your default viewer. Use `make book-pdf` to build without opening it.
Use Python 3.10 or newer, Node.js 18 or newer, Chrome or Chromium and
a full TeX Live installation with LuaLaTeX,
latexmk, EB Garamond, TeX Gyre Heros and TeX Gyre Chorus. The pictures are already in [include/](include/).

The reading order is at the end of [master.tex](master.tex). The macros
above it set the type, page layout, contents and links. Edit the prose in
[book/](book/). For a new spread, follow [the war diaries](book/diary.tex).

- `\Era{title}` opens a numbered era in both editions. The order gives
  the number. The first story supplies both the thumbnail in *The
  Generations* and the link in the green heading under *The family papers*.
- `\Book{title}` groups spreads in the contents and sets the running title.
- `\Photograph{web-id}{image-stem}{title}{caption}` places the picture on
  the left and links it to the matching gallery entry.
- `\Chapter{dateline}{heading}` opens the facing page. Write ordinary
  paragraphs below it. Use `\Entry` for a dated item and `\Annotation`
  for a note at the foot of the page.
- The [letter from Pipes to Mick](book/piper.tex) uses the `Letter` environment.
  An optional heading in square brackets after the title appears above
  the poppy in print and becomes the main heading in the web reader.
  Preserve stanza breaks, use `\TurnSheet` to turn the page and add
  `\LetterNote` for an attribution outside the letter. In the reading order,
  `PersonalPapers` keeps Mickey’s diary and the two letters together after Charles’s diary.
- `\Diarist{name}{side}` opens a section with a heading and a mounted
  portrait. Use `right` for Mickey and `left` for Charles. The crop centers
  in [book/web.py](book/web.py) drive both the page and the web reader.
- `\DiaryLeaf{text}` sets a handwritten entry on lined paper.
- `\Signed{name}{place}` leaves space for a two-line sign-off.
- `\Snapshots{file}{description}{file}{description}` pairs two prints from
  `include/`. Use PNG file stems, as in [Sunday drives](book/postwar.tex).
  The web edition uses the descriptions for alternate text and search.
- `\Quotation{words}{attribution}` sets a quotation. Use `\Quotation*` for the
  smaller quotations that follow the featured one. In an encyclopedia article,
  set `quotations` to the story ID to reuse its quotations in order.
- `\Sitting{name}{caption}` takes the next square from the family panorama.
  Use `\Sitting[image-stem]{name}{caption}` to substitute an individual
  square PNG in that position, as in [Charlie’s sitting](book/album.tex).
  Later sitters keep their original squares.

Click a running title to return to the contents.

## Edit a biography or story

[book/family.json](book/family.json) supplies one article per dog for both
editions. Each article’s key gives its web address. For example, [Mickey](https://history.dog/wiki/mickey)
has a short lead, facts and sections. In `references`, give the lead and
each section a list of manuscript IDs. Their first appearance determines
the citation numbers. Two newlines in a section start a new paragraph.

For a portrait use the picture ID and the left edge, top edge and side of a
square as fractions of the image width. For a solo sitting use `["album"]`.
The article name selects its matching heading in *Six sittings*. For a
shared portrait, add the joint heading as a second value. The sitting order determines the
portrait and the original panorama year in the encyclopedia. Piper’s
[charcoal portrait](include/piper-charcoal.png) uses the whole square.

Use `make archive` to refresh the HTML articles, search and reader.
[book/web.py](book/web.py) reads the manuscript in order and translates
the formatting macros. [About the archive](https://history.dog/#about)
uses Mickey’s frontispiece and surname note from [book/front.tex](book/front.tex) and the
back-cover quotation in [master.tex](master.tex).
[book/encyclopedia.py](book/encyclopedia.py) builds
the directory and a separate page for each dog under [site/wiki/](site/wiki/).

Run `make screenshots` to preview the printable articles in `build/wiki/`.
[The capture script](book/screenshots.mjs) uses a temporary local Chrome
profile and reads those same HTML files at twice the display resolution.
Set `CHROME` to the browser executable if it is outside the usual paths.
The book and preview targets capture the articles automatically.
The printed globe links to the first article in `book/family.json`, Petie’s.
The family index lives on the website. Run `make test` with
Poppler installed to check the PDF text, screenshot alignment, links and JavaScript.

Edit [the puzzle globe](book/globe.svg) to change its silhouette, seams
or lettering. `make archive` embeds [the terrier](site/terrier.svg) in
[the standalone logo](site/globe.svg). The book captures that same mark
on transparent paper in `build/wiki/globe.png`.

## Add a comic

The first line in `book/comics.tex` sets the chapter title and introduction
with `\Comics{title}{introduction}`. They appear on the opening page,
on the website’s shelf and in the comics reader.

Put a full-page PNG in [site/comics/](site/comics/). Add a `\Comic` in
[book/comics.tex](book/comics.tex) with the filename stem, title, short
description and dialogue. Separate turns with `\par`. To show the first
row of a longer strip, give `\Comic[height/width]` the visible height
from the top and the full image width in pixels. The same order
sets the printed pages, thumbnails and web reader. Each filename gives
the comic its own link, such as [The Long Way Home](https://history.dog/#comics/the-long-way).

[The Long Way Home](book/the-long-way.html) combines the original top
row with a close-up of Piper, a redaction and an editorial footnote.
Its final three transcript lines supply the lettering. The bubble uses
[Balsamiq Sans Bold Italic](book/fonts/) to match the round hand lettering.
Run `make screenshots`
to render the [complete page](site/comics/the-long-way.png) for print and web.

## Preview the website

Run `make preview` with Python 3, then open [the album](http://127.0.0.1:8080/).
Run `make archive` again after editing the manuscript, then refresh the page.

## Add a photograph

Start with the [family history](BACKGROUND.md), the [working brief](PROMPT.md)
and the [original prompts](ORIGINAL-PROMPTS.md). Keep source pictures in
[include/](include/). Put the web version in [site/plates/](site/plates/).

Add an entry to `plates` in [site/archive.js](site/archive.js). The image
filename is the entry’s `id` followed by `.webp`. The same ID gives the
picture its address, as in [#rescue](https://history.dog/#rescue).
Give the corresponding `\Photograph` in the manuscript the same ID. Include it in
the relevant dogs’ references in `book/family.json`. Supporting pictures
open with their story. Only the first story of each era enters the
homepage rotation. A pair of `\Snapshots` can open an era too, as in
[Jack and Archie’s story](book/millenials.tex).

## Reader corrections

Readers can edit a passage, cite a source and review the proposed wording.
The editors receive a public [GitHub issue](https://github.com/notarealdeveloper/history.dog/issues)
with a link, the source path, the original passage and the proposed change.
Treat the JSON as reader-supplied text. Compare it with the current source
before accepting a correction. A suggestion never changes the live site.

[The catalog](book/edit_catalog.py) is rebuilt by `make archive`.
On a static preview, visitors finish submitting a prefilled issue on GitHub.
For direct submission, configure the history-dog Worker with a fine-grained
GitHub token restricted to this repository and **Issues → Read and write**.
Enter it at the private prompt of `npx wrangler secret put GITHUB_ISSUES_TOKEN`
after deploying. Never put it in site/, wrangler.jsonc or a commit.
On history.dog, `GET /api/edits` reports whether direct posting is configured.
The Worker checks the original against the published catalog and accepts
up to four submissions per minute per Cloudflare location.

## Prepare an edition

Run `make edition` with PyMuPDF 1.26 or later installed. It runs the tests and writes
[history-dog.pdf](history-dog.pdf), the linked reading copy, in the repository
root. Commit this file together with the manuscript and generated web files.
The full-resolution press original stays in `build/history-dog.pdf`.

For the copy shop, run `make print` with PyMuPDF installed. Print
`build/history-dog-letter.pdf` in color at 100% on US Letter, double-sided,
flipping on the long edge. Trim to 6 × 8 inches along the crop marks before
binding at the left. The book has extra space on the binding side.

## Publish on push

Each push to `master` runs [Publish history.dog](https://github.com/notarealdeveloper/history.dog/actions/workflows/deploy.yml).
The job rebuilds the web reader, tests the editor and deploys the Worker, site
and committed `history-dog.pdf`. It then compares the public files with the
build. The job has read-only access to the repository. Keep running `make edition`
for changes to the printed book and commit the PDF alongside them.

**Connect once** on a laptop with [GitHub CLI](https://cli.github.com/).
Follow [Cloudflare’s setup instructions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
to get the account ID and a dedicated Edit Cloudflare Workers token. Limit
the token to the account that owns the Worker and the history.dog zone.
Run `make connect` in a private terminal. It prompts for missing settings
through GitHub CLI, leaves existing secrets alone and checks the first deployment.
Do not share token values in chat, files or command arguments.

Alternatively, set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in
[Actions secrets](https://github.com/notarealdeveloper/history.dog/settings/secrets/actions).
Then run `make connect` or use **Run workflow** on `master`. Until both
settings exist, the job only builds and tests. The workflow never posts issues
and never publishes a GitHub release. Keep the optional reader-submission
credential in the Worker, separate from these deployment settings.

## Manual publishing

From the checked-out edition, run `make deploy` with Node.js, npm and
Wrangler access to history.dog. This publishes the Worker, committed site
and root reading copy. Keep authentication and account selection outside
the checkout. Run `make check` to compare the live files with this edition.

Use `gh release create TAG history-dog.pdf --target "$(git rev-parse HEAD)" --title "The Russell Dynasty" --notes "From The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive"`
with an unused book tag from the published commit. Attach the same copy
that readers get at [history.dog/history-dog.pdf](https://history.dog/history-dog.pdf).
