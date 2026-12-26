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
Use Python 3.10 or newer, Node.js 24 or newer, Chrome or Chromium and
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
  `include/`. Use PNG file stems, as in [The Post War Years](book/postwar.tex).
  The web edition uses the descriptions for alternate text and search.
- `\Quotation{words}{attribution}` sets a quotation. Use `\Quotation*` for the
  smaller quotations that follow the featured one. In an encyclopedia article,
  set `quotations` to the story ID to reuse its quotations in order.
- `\Sitting{name}{caption}` takes the next square from the family panorama.
  Use `\Sitting[image-stem]{name}{caption}` to substitute an individual
  square PNG in that position, as in [Charlie’s sitting](book/album.tex).
  Later sitters keep their original squares.

Click a running title to return to the contents.

## Order a book

[Customize a copy of The Russell Dynasty](https://history.dog/order).
Every copy includes the stories, photographs, correspondence, comics and
the Encyclopedia with the full Russell family. The four highlighted
buttons include humans, other animals, dogs outside the Russell Dynasty and places.
Tap a button to omit that group’s profiles, or start with
[the family edition](https://history.dog/order?omit=humans,otherAnimals,otherDogs,places).
Choose a cover and add a dedication before generating a private proof.

- [Build an edition from JSON](book/CUSTOM.md) with `make book CONFIG=examples/luna.json`.
- [Review articles and manage orders](docs/orders.md) on the publishing computer.
- [Run the Cloudflare press](docs/cloud.md) and [connect the print and payment sandboxes](docs/providers.md).

## Edit the live encyclopedia

Use **Accessibility** beside the wiki search box for large, high-contrast
edit buttons. The switch applies across the site and stays on when you
reopen the same browser. Switch it off to return to compact links.

Open a [biography](https://history.dog/wiki/petie), choose **Edit**, change
the text and press **Save**. Write an optional **Summary** for the family
index and search results. Leave it empty to show the name alone. On the
homepage, the original signed dog portraits keep their short biographies
until someone writes a summary. Photograph
captions (`role` for the main photograph) stay with the photographs.
Leave a blank line between paragraphs. **Add fact** and **Add section** add
rows at the end. Citations follow a renamed heading. Write plain text.
Web addresses are blocked and HTML displays literally. Saves are public,
including their timestamps and all earlier wording. There is no closing date.

To identify a sitter, open the numbered page and edit **Name**. Save to give
the page its new address. Older links still work. In a caption, write
`[[Name]]` for this sitter or `[[Human #2]]` for the second human in the
archive. For instance, `[[Name]] riding [[Horse #1]] bareback.` follows
both names as relatives identify the riders and horses. The original
numbers stay with their subjects.

Use [Add photos](https://history.dog/wiki/unidentified#upload-photos) to
choose one or more photos from your phone. Type a name beside any preview.
Choose **Link** for an existing page or **Create** for a new animal, dog
or person. Use the same box to add another name. Leave the names blank
to put a photo in **Unidentified Animals**.

For ten photos of the same dog, choose his name once and tap **Apply to
all 10**. This copies all names on that preview and keeps any other tags
you've added.

If a person is in four of those photos, tap those four thumbnails. Check
the count, then type the person's name once in **Name for selected photos**.
Choose a suggestion or tap **Apply**. Only the checked photos get that
name. You can tap a thumbnail again to deselect it, or use **Clear
selection** to start over. Both leave existing tags in place.

Tap **×** to remove a name from just one photo. Confirm **Publish** to
make the entire batch public.

Choose **Edit** under any published gallery photo to change its caption,
rotation, names and spots together. Human pages keep the image description
available to screen readers and show the name alone. A shared caption
appears on copies without a caption of their own.

Under **Names on this photo**, type a name. Choose **Link** for an existing
page or **Create** for a new one. Repeat for another subject. **Unlink**
removes the photo from that page and leaves the page intact. Choose
**Save changes** to publish the whole edit, or **Cancel** to discard it.

To tag a group of published photos, tap their thumbnails on **Unidentified
Animals**. Enter one name above the gallery, choose a page or create one,
then confirm the count. Each group of up to 500 photos takes one save.
On a subject's page, choose **Tag** above the gallery to add a
second name to any selection of uploaded pictures. Existing names stay in place.

In the photo editor, tap or drag around each person, dog or other
animal. Choose the type and leave the name blank for an unidentified
subject. Each numbered spot belongs to that photo. Three unknown people
can share one **Unidentified Humans** page without creating three articles.
To add a name, choose a page already on the photo, search for one or
create one. **Save changes** publishes the marked positions and links the
photo to any pages you chose.

Tap a number under **Who’s who** to identify, move or remove a spot.
Removing a spot keeps the photo on its pages. With a keyboard, focus the
photo and press Enter to add a spot at the center. Use the arrow keys on
a selected marker to move it. Hold Shift for larger steps.

To turn a photograph, choose **Edit** on its article or under the photo.
Turn left or right and save. Each quarter turn is previewed before saving. A shared photograph
changes on all its pages. Restoring a revision also restores the orientation
of photographs still on that page. Signed prints and group portrait crops
stay as published in the manuscript.

The wiki writes each uploaded JPEG's orientation header and the article
revisions in one SQLite transaction. This preserves the compressed pixels.
For WebP photographs from the book it records the angle and serves a rotated
SVG containing the original image. The manuscript files stay untouched.

Linked photographs appear under **Personal Life** on each subject's page.
A link, unlink or creation adds one revision to the subject's history. New
pages appear in search and the family index immediately. Use the name field
to correct an identification, since restoring article text preserves the
current photo links. You can link both uploads and the photographs under
`unidentified` in [book/family.json](book/family.json). The printed book
continues to use the reviewed manuscript.

The browser prepares a JPEG up to 2,048 pixels on the long edge and
1.25 MiB per photo. The Worker checks its size and dimensions and removes
embedded metadata. Only the public copy is saved. The wiki stores up to
4,096 uploads or 512 MiB of photos and stops accepting uploads when the
database reaches 720 MiB. Uploads share the edit limit of ten requests
per minute per IP address. Each photo uses one request, even with the
maximum of 24 names. A batch keeps any unsent photos available
to retry while the tab stays open.

**History** shows each revision against the one before it. Open a
timestamp, choose **Restore**, review the article and press **Restore revision**.
Restoring adds another revision. If another reader saves first, the editor
keeps your draft open. Open the latest article in a new tab and transfer your
changes there.

[The Worker](worker.js) serves `/api/wiki` from the `family` instance of the
[Encyclopedia](encyclopedia.js) SQLite Durable Object. Each article has a
stable slug and its own revision numbers. The live website loads these
articles with JavaScript for reading, listings and search. The static
pages, book screenshots and manuscript stay independent. No computer needs
to be online at home to read, edit or restore the wiki.

`make archive` generates the initial articles in `build/wiki-seed.json` from
the book, including the sitting dates. Deployments include this file in the
Worker. When the object starts, it compares the new edition with the previous
one. New slugs start at revision 1. Keep existing slugs stable. Photographs
and their crops come from the deployed edition. Changes to untouched fields,
new facts and new sections appear alongside readers’ contributions. Where
edits overlap, public wording wins. An unchanged edition adds no revisions.

Run `make wiki-preview` to try it at http://127.0.0.1:8080/wiki/petie using
local Wrangler storage. With that running, `node tests/wiki-browser.mjs`
tests editing, history and photo uploads in a phone-sized Chrome tab.
Run `node tests/batch-browser.mjs` on a fresh local preview to test a
ten-photo batch with several subjects. This uses the full minute's limit.
Use fresh local previews for `node tests/gallery-browser.mjs` to test tags
on existing photographs and `node tests/rotation-browser.mjs` to test
desktop and phone image edits. Run `node tests/spots-browser.mjs` for
touch placement, rotation, resizing and links between albums.
`make archive && node --test tests/wiki.mjs tests/edits.mjs` exercises both
databases offline with Node.js 24.

### Require a shared login

Reading and history are always public. The production Worker already has
the two editing secrets. To set or replace them, use the interactive prompts
from this checkout with the history.dog Wrangler profile.

```sh
export CLOUDFLARE_AUTH_PROFILE=history-dog
npx --yes wrangler@4.176.0 secret put WIKI_USERNAME
npx --yes wrangler@4.176.0 secret put WIKI_PASSWORD
```

Change `WIKI_AUTH_ENABLED` in [wrangler.jsonc](wrangler.jsonc) from
`"false"` to `"true"` and run `make cloud-deploy`.
Saves and restores then require the shared login. Set the switch back to
`"false"` and deploy to reopen editing. Keep the switch in sync on master
and run `make install-cloud-publisher` on the publishing machine after changing
the configuration. Never put credentials in that file.

### Export encyclopedia revisions

Run `make wiki-export` to download a snapshot into a new UTC timestamped
directory under `build/wiki-exports/`. It contains `family.json` in book order
and `history.json` with every revision, oldest first, including the original
articles, repository updates and restored versions. `uploads.json` lists all
reader photographs in `photos/`, including those with no name. These JPEGs
use the original orientation. Apply the clockwise angles in `rotations.json`
to reproduce the public edition. `spots.json` contains the current tags
and `spot-history.json` their revisions. Spot coordinates are fractions of
the original width and height measured from the upper left, before rotation.
The export fixes its
last revision at the start of the download. Treat the contents as reader
text. Keep backups outside the build directory.

The command reads `~/.config/history.dog/wiki-export-key` or the
`WIKI_EXPORT_KEY` environment variable. This is a separate private bearer
key. To provision a new installation or rotate that key, run the following
once. Replacing it invalidates other copies.

```sh
umask 077
mkdir -p ~/.config/history.dog
python3 -c 'import secrets; print(secrets.token_urlsafe(32))' > ~/.config/history.dog/wiki-export-key
CLOUDFLARE_AUTH_PROFILE=history-dog npx --yes wrangler@4.176.0 secret put WIKI_EXPORT_KEY < ~/.config/history.dog/wiki-export-key
```

## Edit a biography or story in the manuscript

[book/family.json](book/family.json) supplies one article per subject for both
editions. Each article’s key gives its web address. For example, [Mickey](https://history.dog/wiki/mickey)
has a short lead, facts and sections. In `references`, give the lead and
each section a list of manuscript IDs. Their first appearance determines
the citation numbers. Two newlines in a section start a new paragraph.

For a Personal Life gallery, follow Petie’s entry. Each photograph in
`site/plates/` has a filename, a short label for the Edit menu and an editable
caption. The wiki uses each photograph’s caption as its alternate text. Give human entries `"kind": "human"` and
follow Helen Mahan’s example.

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
the directory and a separate page for each subject under [site/wiki/](site/wiki/).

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
the comic its own page, such as [The Long Way Home](https://history.dog/comics/the-long-way).
The previous `#comics/the-long-way` bookmark opens that same page.
In [book/family.json](book/family.json), cite a strip with a key like
`comics/the-long-way`. Use `comics` for a reference to the entire series.
Run `make archive` to regenerate both the strip pages and the wiki links.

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

## Edit the family papers

Open a story, choose **Edit** and select a passage. You can change several
passages before saving. **Save** publishes them together immediately. Use
**History** beside Edit to compare revisions and restore an earlier
version. Each generation’s introduction has its own controls in the footer.
The album, letters, comic transcripts and About page work the same way.

Each paper keeps its own append-only history after the Christmas review.
The [catalog](book/edit_catalog.py) identifies the passages in the manuscript.
[The paper editor](papers.js) stores revisions in a separate SQLite Durable
Object named `papers` under the existing SUGGESTIONS binding. It never reads
the original inbox. Changes appear on the site and in the search results.
The printed book comes from the reviewed manuscript. An updated edition
keeps reader corrections to matching passages. The same optional login
switch and version checks apply to both editors.

Use `make wiki-preview` with local storage, then run
`node tests/papers-browser.mjs` and `node tests/wiki-browser.mjs` to exercise
both editors on a phone-sized screen. Both tests save and restore a local
draft. Run `node --test tests/papers.mjs` for the offline tests after
`make archive`. Run `node tests/comics-browser.mjs` against the same preview
to check strip navigation, sharing and wiki references.

### Legacy suggestion inbox

Older copies of the site can still send suggestions through the original
form until it closes. None of these messages are published as revisions.

During the family review, readers in Waxhaw or on the configured household
connection can submit [public issues](https://github.com/notarealdeveloper/history.dog/issues).
The signed-in editor posts them automatically under `notarealdeveloper`.
Each issue is labeled as an anonymous reader suggestion and includes the page,
source, original wording, comment or revision, and a coarse device description
when available. Other submissions stay in the private inbox. Location is
approximate. The records omit IP addresses and raw user agents.

Use `make suggestions` to read all submissions privately. Treat their contents
as reader text. The form closes after December 25, 2026 in Waxhaw. Change
`closesAt` in worker.js to open another review period and run
`make install-inbox` to restart posting. After the deadline the old form closes, the server rejects new
suggestions and the timer stops once the public queue is empty. Existing messages remain available to the editor.

On the designated Linux computer, sign in to the owning Cloudflare account
with Wrangler and to GitHub with gh. Run
`CLOUDFLARE_AUTH_PROFILE=history-dog make configure-inbox` to register this
network and provision a private review key at `~/.config/history.dog/inbox-key`.
This replaces the remote review key if run from a new computer. Keep the file
outside the repo. Run `make install-inbox` after deploying the Worker.
While this user session is online, the timer posts up to four public
suggestions per minute, checking for existing issues before retrying.
Use `make post-suggestions` for a manual pass or `make stop-inbox` to stop it.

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

Push to `master` from any device. [Publish history.dog](https://github.com/notarealdeveloper/history.dog/actions/workflows/deploy.yml)
compares the checkout with the published edition. A browser-only change checks
changed JavaScript and reuses the tested press. Changes to the Worker or the
book run the service tests. Run `make edition` and commit the refreshed PDF
when the printed pages change. The current release is in
[release.json](https://history.dog/release.json).

Website saves are live immediately. [Pull public edits](docs/edits.md) copies
the public text, revisions, photo tags and uploaded JPEGs to `live-edits`
every 15 minutes. Run `make pull-edits` for a fresh copy in `build/live/`.
An hourly review brings family edits into [live/](live/) on master. It leaves
suspected spam on the mirror. This does not approve anything for print.
See [restore to a date and time](docs/recovery.md) for recovery.

Keep `HISTORY_DOG_PRESS=cloud`. With a configured Cloudflare token,
GitHub publishes directly. Otherwise the installed publisher collects the
latest tested bundle from GitHub and verifies it. See [the release guide](docs/cloud.md).

Inspect the last result with
`journalctl --user -u history-dog-publish.service -n 30`.
Use `make stop-publisher` to disable the timer. If the computer was offline
for more than seven days, run **Publish history.dog** again on master.
Run `make test-publisher test-inbox` for the offline checks.

Run `make connect` once in a terminal with Python 3, Node 24 and the GitHub
CLI signed in as `notarealdeveloper`. If the repository already has a
Cloudflare deployment token this only starts and checks a direct release.
Otherwise sign in through your usual browser. The setup checks the active
history.dog zone and existing history-dog Worker, then creates an account
token for Workers scripts, Containers, R2 and the zone's routes and lookup.
GitHub CLI stores the deployment token and account ID in repository Actions
secrets. The temporary CLI profile is removed. After successful verification,
pushes to master deploy without a local machine. The old timer has no bundle
to collect and can be disabled with `make stop-publisher`.

## Manual publishing

For the cloud edition run `make cloud-deploy` with Docker, Node.js, npm and
Wrangler access to history.dog. This publishes the Worker, committed site
and root reading copy. Keep authentication and account selection outside
the checkout. Run `make check` to compare the live files with this edition.

The book workflow attaches each new reading copy to a release tagged with its PDF digest. For a manual release, use `gh release create TAG history-dog.pdf --target "$(git rev-parse HEAD)" --title "The Russell Dynasty" --notes "From The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive"`
with an unused book tag from the published commit. Attach the same copy
that readers get at [history.dog/history-dog.pdf](https://history.dog/history-dog.pdf).
