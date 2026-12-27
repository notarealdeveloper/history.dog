# history.dog

Credit The Russell Dynasty in both editions with this exact line,
including the capital T in “The”.

From The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive

Preserve the names on the photographs.

Build and open the illustrated book with `make book`. Use `make book-pdf`
for a headless build. Keep the reading order and
formatting macros in master.tex and the manuscript in book/. Use the
photographs in include/ directly. Keep the illustrated spreads in order
with a story on each facing page. Use the short-margin signed Petie
print (sepia-portrait-of-petie-mahan-clegg-1) on the cover. Preserve the
four explicit lines under Mickey’s frontispiece in book/front.tex.
The website’s About panel takes that portrait, caption and \Surnames
from book/front.tex and Yogi’s closing words from \BackCover in master.tex.
Keep the family’s voice throughout. Leave out commentary explaining
the premise or comparing Petie with historical figures.
Keep them out of the four generation thumbnails.

Number the four eras in the order of the \Era calls in master.tex. Give
each a green and gold title above its opening picture. Use “The Founding
Patriarch”, “The Silent Generation”, “The Greatest Generation” and “The
Millennials”. Preserve the original millenials URLs as aliases. Keep the operation and the post-war years
in the third era. Open the fourth with Jack Hancock Mahan and Archie
Hancock Mahan. Keep the signed prints and Archie’s byline in their
familiar short forms. Use blank lines
for paragraph breaks and keep the ruling of the letters intact.

Put “Six sittings” immediately after the contents to introduce the family.
Each sitting has a name and one rust-colored italic caption. Petie’s reads
“Founding Patriarch of the Russell Dynasty, and advocate of Big Stick Diplomacy.”
Use the era alone for the next three and full descriptions for Jack and Archie.
Use the sitting order for the original strip. A replacement such as
\Sitting[charlie-before-the-war] takes its own square and advances the
strip. Charles’s portraits are reconstructions. Historians don’t believe
he and Mickey ever met.
Keep the original panorama chronology in the individual biographies.
Keep the press original and TeX intermediates under build/. Commit the
reading copy at history-dog.pdf in the repository root.

Read PROMPT.md and BACKGROUND.md before extending the family archive.
ORIGINAL-PROMPTS.md preserves Jason’s revisions. Petie is the final spelling.
Keep selected images in include/ and the web edition in site/.

Serve history.dog independently using the history-dog Worker in wrangler.jsonc.
Publish worker.js and the assets in site/. Keep the terrier mark, favicon, local fonts and licenses.
Keep credentials, account selection and local authorization profiles outside Git.
Push releases to master. The GitHub workflow prepares the site and committed
PDF for the signed-in publisher or deploys directly when configured. Keep
local publishing and inbox services independent of the working tree. Reinstall
a service from reviewed source after changing its code or binding configuration.
Keep HISTORY_DOG_PRESS=cloud on GitHub. Use make cloud-deploy for manual
releases and make install-cloud-publisher for the signed-in publisher.
The Worker-only targets would drop the press and R2 bindings. GitHub builds
the book. The publisher uses only its installed Dockerfile to package files.
Verify the cloud book by generating an actual proof after the first deployment.
Check the actual deployment and public files after every release.

Website edits are mirrored on `live-edits`. Only pull the data under `live/`
into master after reviewing it for obvious spam. Never execute reader data.
For requests to restore history.dog to a time, use docs/recovery.md, verify
both public catalogs and keep later revisions available for undo.

Keep Petie’s complete signed portrait in his article and its printed screenshot.
Article Edit and History use the Encyclopedia SQLite Durable Object.
Keep revisions append-only. Check the current version before saving or
restoring. Preserve public edits when the bundled book changes and keep
all reader text out of HTML markup and the printed book. The caption
is role. Use the caption as the image description for each wiki portrait
and gallery photograph. Start human articles with the name.
Use make wiki-preview and node tests/wiki-browser.mjs to edit
a disposable local copy. Use make wiki-export for production backups.
Keep WIKI_AUTH_ENABLED false by default and credentials in Worker secrets.

Edit the article, generation or family paper in its reading layout. Keep
the title, pictures, facts and passages in place. Use the shared inline
editor for Save, Cancel, version checks and unsaved changes. Keep revision
history separate. Keep the small wiki Edit links by default. The Accessibility
switch in the wiki masthead enlarges edit controls across the archive and
remembers the preference in this browser. Each editable photograph has one
Edit link for its text, linked names, rotation and numbered spots. Save
these together. A tap or drag around a subject stores a pin at its center.
The gallery's Tag button enables dragging across several photos. Uploads
and the identification queue allow selection immediately. Keep the normal
full-size photo links when the gallery selection is closed.

The family papers, generation introductions and About page use the same
direct editing and history controls. Store their public revisions separately
from the legacy inbox. Keep the old suggestion endpoint until its closesAt
deadline so existing forms can still finish. Only
local submissions reviewed with a public notice may become GitHub issues.
Identify reader suggestions as such and omit IPs and raw user agents.
Never apply submissions automatically. Keep the review key outside Git.

Place “The Generations” between the main photograph and “The family
papers”. Show only the four era openings there. Use the manuscript
order for the thumbnails, arrow controls,
full-screen viewer and green headings under “The family papers”. Put
the links immediately beneath their heading. Pair Jack and Archie in
the fourth thumbnail. Keep the three rescue photographs
in the reader with working links from the book and older bookmarks.

On the homepage put The Encyclopedia between The family papers and
Archie Comics. Use the family.json article order, names, roles and
article portraits. Keep wide readers arranged like illustrated spreads
and let narrow screens follow the same content in one column.

On mobile, keep “The Encyclopedia” directly beside Search in the header.
Use the generation thumbnails and “About the archive” in the footer
instead of a mobile menu. Keep the full navigation on desktop.

Edit site/archive.js for gallery summaries and navigation. Keep all
story text in book/*.tex and the biographical articles in book/family.json.
Cite the manuscript IDs under each section in references. Number citations
in order of first mention. Title the section “The Encyclopedia”.
On the homepage, follow The Encyclopedia with The Humancyclopedia (Non-dogs).
Route people there by `kind: human`. Keep dogs in The Encyclopedia. Put the
other animals in Live Stock Photos, immediately
before Archie Comics. Show humans by name alone on the website. Omit human
summaries and photo captions from listings, articles, search and edit fields.
Preserve image descriptions, revision history, tagging, rotation and the
printed manuscript. Keep summaries and captions for dogs and other animals.

An empty name in book/family.json is intentional. Number the human sitters and
each other species independently in manuscript order, counting named entries too.
Append new sitters after earlier ones so existing references stay valid. Resolve
[[Name]] against the current article and [[Human #2]] against the same sitter
even after identification. Leave tokens editable. Keep the original database
IDs for history, print review and book configurations. Use the current public
name for human and animal URLs and keep old links working after each rename.
Put linked photographs in every identified subject's Personal Life section
exactly once. Keep the homepage and encyclopedia directory subject-only;
never list separate photo cards there. The group photograph gallery at the
original Unidentified Animals URL is web-only and includes all group photos
and unassigned photos. Preserve original photo IDs and focused links for
editing and identification. All galleries open in reading mode; Tag opts in
to multiple selection. Display and edit one canonical caption per photo,
including across profiles. Use a group title only as a fallback caption;
keep tags and group navigation separate from the caption. In the approved book, repeat each group photo on
all pictured subjects' pages, using compact mounts on secondary copies.
Keep wiki edits separate from print approval. Test against a disposable local
wiki with node tests/wiki-browser.mjs PORT before pushing reader changes.

Keep the full masthead on each article, using WORDMARK
in book/encyclopedia.py. Each dog has a real page at `/wiki/<slug>`. The
book opens this section with the masthead’s globe. Go straight to the
articles in family.json order, starting with Petie. The family index is
for web navigation only. Use full browser
screenshots with clickable citations. Align their
top edges at four percent of the page height. Leave extra room below
shorter entries. Use the charcoal study of Piper for her portrait in
the article and index. Run
`make screenshots` to inspect them under build/wiki/.
Edit the puzzle globe in book/globe.svg. Clip the seams and highlights
to the same outline. The archive build embeds site/terrier.svg into the
standalone site/globe.svg used for every masthead and the printed opener.

In The Silent Generation, lead with Charles Hancock Mahan’s portrait and
diary. Follow with Mickey’s mounted portrait and diary, “Dearest Pipes”
and then Piper’s note. Caption each man “Fallen hero” in the encyclopedia.
Both died tragically young in the Great War. Their diaries have inspired
a generation. Use \Diarist for both openings. Keep
the paired trench photograph intact. Piper wrote the note when they
first met. Mickey kept it in his pocket throughout the war. End Charles’s
diary with \Signed for the name and place on separate lines.
Petie grew up in New York City and visited the family farm near Waxhaw.
Keep the founding era to the portrait, the legend and Catherine’s letter.
Direct old biography bookmarks to Petie’s article. The earlier Roosevelt
clipping stays in include/ as source material.
Use Michael “Micky” Clegg Wilkes on the trench nameplate and in all
full-name credits. Preserve “Mickey” in familiar usage, including Piper’s
letter and the comic, and “Mick” in his signature. The diary excerpt’s
attribution uses “Micky” and “Piper”. Keep the existing
mickey links. Introduce Piper’s note as a letter from Mickey’s girlfriend
and possible fiancée. Leave the running title off the stationery. Center
the large two-line heading above the poppy and leave space before the first line.
Keep the photographer’s stick joke in the caption and “speak softly and
carry a big stick” with Big Stick diplomacy in Petie’s encyclopedia lead.

Whiskers Hancock Mahan is Yogi Clegg Wilkes’s brother. In Operation
Retriever, Yogi and Captain Buddy Tillotson rescue Whiskers. Keep a single
encyclopedia entry for him and retain /wiki/brother as a link to it.
Introduce the captain as “Captain Buddy Tillotson of Camp Bell” in his
article. Keep Campbell’s soup in the rescue story and comic.
The St. Christopher medal was Whiskers’s own description. Leave both
his religion and the identity of the figure in doubt.

Follow Operation Retriever with [The Post War Years](book/postwar.tex). Keep
Yogi’s four one-liners there. Set the review of My Dog Skip first and use
\Quotation* for the three smaller lines that follow. The first loose print reads “Yogi & Unknown
female, post-war era.” The garden portrait still reads “Yogi & Whiskers.”
Publish both with the story.

Keep the album headings in the sitters’ full recorded names. The comic
pages belong to Archie’s post-war work. Keep them on their own shelf. Use book/comics.tex for the order, titles, image
descriptions and dialogue. Print and serve the same art from site/comics/.
Give Archie Comics its own chapter opening with “What did you expect
him to do for a living?” under the title. End Jack’s story on his reply.
Keep the two bank strips together. In “Safe Deposit” Petie sneaks away
and eats Charles’s steak in silence. In “Small Change” Buddy deposits a
tennis ball. Keep Petie’s “Ten is balls.” as three words.

Piper is a slender black-and-white Jack Russell with a pink bow and
green dress in “The Long Way Home”. Keep the masthead and opening pair
together. Use the same print in include/ for her close-up. Match the
hand lettering with Balsamiq Sans Bold Italic. The black fourth
panel contains only “[REDACTED]¹”. Keep the magazine footnote below it.
Edit the last three lines in book/comics.tex and the page layout in
book/the-long-way.html. Render the complete PNG with `make screenshots`.
In “Supper Time!” the girl with a brown bowl cut and a black T-shirt
gets the last word about Campbell’s soup. Keep her photographic face
inside the illustrated hair and her hand down.
In “Fluff Dry!” the hours pass on the deck of the wartime rescue launch.
The sun sets in the first panel. Buddy alone speaks through the fading
light of the first three panels. Yogi watches calmly in the first panel
and rolls his eyes when he delivers the last line after dark.
Keep the original family reference photos outside the public checkout.

Run make archive to refresh the generated site/stories.js, site/family.js,
site/plates/album.jpg, site/edit-catalog.json and site/wiki/ files. Commit those with their sources.
Use make edition only for changes to printed pages. Keep web updates independent of print. Use make preview
for local testing, make cloud-deploy for Cloudflare and make check for comparisons
over public HTTPS. Attach history-dog.pdf to the matching GitHub release.

## Custom editions

Keep the archive manuscript and approved book/family.json as the shared
sources. Derive inclusion and order from manuscript labels, web stories and
approved subjects. Keep the browser estimate aligned with book/custom.py.
Never commit customer configuration, private links or generated print files.
Personalization is plain text. Compile only trusted material with LuaLaTeX.

Use make print-review to review public wiki edits and approve selected
revisions before rebuilding. Run make test-orders and make test-lulu.
Use make cloud-preview for a Docker and R2 simulation. Preserve the snapshot
and exact print files used by each preview through fulfillment.
Keep the receipt and its selected revision when the renderer refuses work
before starting. Retire the old process on a revision mismatch so the next
attempt can use the new image. Never replay a build on an ambiguous response.

Default to the 6 × 9 inch US Trade hardcover in premium color with a
matte finish. Keep the reading edition at 6 × 8 inches.
Keep checkout in the sandbox until the owner approves pricing, proof and
live sales. Never place a paid job without verified payment. Deploy the
Cloudflare press only after the owner enables Workers Paid and R2. Follow
docs/cloud.md when switching deployment modes. Keep all credentials out of
the checkout and the container. Only site/ contains public web assets.

## LD print editions

Serve the LD hub through the separate `ld-books` Orders instance. Keep
its pause, mode, approval records and prices independent. Use the shared
verified webhook and provider accounts. Never expose press PDFs through
the hub or customer receipts. Keep the draft flag for Samuel and Sudocode
through checkout. Use `orders/edition.py` to measure the actual files and
`ORDER_SHOP=ld` with the admin commands. See `docs/editions.md` for
publication, validation and the two LD live switches.
