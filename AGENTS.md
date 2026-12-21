# history.dog

Credit The Russell Dynasty in both editions with this exact line,
including the capital T in “The”.

From The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive

Preserve the names on the photographs.

Build and open the illustrated book with `make book`. Use `make book-pdf`
for a headless build. Keep the reading order and
formatting macros in master.tex and the manuscript in book/. Use the
photographs in include/ directly. Keep the seven illustrated spreads in order
with a story on each facing page. Use the short-margin signed Petie
print (sepia-portrait-of-petie-mahan-clegg-1) on the cover. Preserve the
four explicit lines under Mickey’s frontispiece in book/front.tex.
The website’s About panel takes that portrait and its caption from
the frontispiece and Yogi’s closing words from \BackCover in master.tex.
Keep them out of the four generation thumbnails.

Number the four eras in the order of the \Era calls in master.tex. Give
each a green and gold title above its opening picture. Use “The Founding
Patriarch”, “The Silent Generation”, “The Greatest Generation” and “The
Millenials” with that spelling. Keep the operation and the post-war years
in the third era. Open the fourth with Jack Hancock Mahan and Archie
Hancock Mahan. Keep the signed prints and Archie’s byline in their
familiar short forms. Use blank lines
for paragraph breaks and keep the ruling of the letters intact.

Put “Six sittings” immediately after the contents to introduce the family.
Each sitting has a name and one rust-colored italic caption. Use the era
alone for the first four and the full descriptions for Jack and Archie.
Use the sitting order for the original strip. A replacement such as
\Sitting[charlie-before-the-war] takes its own square and advances the
strip. Charles’s portraits are reconstructions. Historians doubt that
he and Mickey ever met.
Keep the original panorama chronology in the individual biographies.
Keep the generated PDF and TeX intermediates under build/.

Read PROMPT.md and BACKGROUND.md before extending the family archive.
ORIGINAL-PROMPTS.md preserves Jason’s revisions. Petie is the final spelling.
Keep selected images in include/ and the web edition in site/.

Serve history.dog independently using the history-dog Worker in wrangler.jsonc.
Publish only site/. Keep the terrier mark, favicon, local fonts and licenses.
Keep credentials, account selection and local authorization profiles outside Git.

Place “The Generations” between the main photograph and “The family
papers”. Show only the four era openings there. Use the manuscript
order for the thumbnails, arrow controls,
full-screen viewer and green headings under “The family papers”. Put
the links immediately beneath their heading. Pair Jack and Archie in
the fourth thumbnail. Keep the biography and three rescue photographs
in the reader with working links from the book and older bookmarks.

Edit site/archive.js for gallery summaries and navigation. Keep all
story text in book/*.tex and the biographical articles in book/family.json.
Cite the manuscript IDs under each section in references. Number citations
in order of first mention. Use the full encyclopedia name from WORDMARK
in book/encyclopedia.py. Each dog has a real page at `/wiki/<slug>`. The
book uses full browser screenshots with clickable citations. Run
`make screenshots` to inspect them under build/wiki/.

In The Silent Generation, lead with Charles Hancock Mahan’s portrait and
diary. Follow with Mickey’s mounted portrait and diary, “Dearest Pipes”
and then Piper’s note. Use \Diarist for both openings. Keep
the paired trench photograph intact. Piper wrote the note when they
first met. Mickey kept it in his pocket throughout the war.
Petie grew up in New York City and visited the family farm near Waxhaw.
Print Petie’s current article in the founding era and point the index back
to it. The earlier Roosevelt clipping stays in include/ as source material.
Use Michael “Micky” Clegg Wilkes on the trench nameplate and in all
full-name credits. Preserve “Mickey” in familiar usage, including Piper’s
letter and the comic, and “Mick” in his signature. Keep the existing
mickey links. Introduce Piper’s note as a letter from Mickey’s girlfriend
and possible fiancée.
Keep the photographer’s stick joke in the caption and “bark softly and
carry a big stick” in Petie’s encyclopedia entry.

Whiskers Hancock Mahan is Yogi Clegg Wilkes’s brother. In Operation
Retriever, Yogi and Captain Buddy Tillotson rescue Whiskers. Keep a single
encyclopedia entry for him and retain /wiki/brother as a link to it.
The St. Christopher medal was Whiskers’s own description. Leave both
his religion and the identity of the figure in doubt.

Follow Operation Retriever with [Sunday drives](book/postwar.tex). Keep
Yogi’s four one-liners there. The first loose print reads “Yogi & Unknown
female, post-war era.” The garden portrait still reads “Yogi & Whiskers.”
Publish both with the story.

Keep the album headings in the sitters’ full recorded names. The comic
pages belong to Archie’s post-war work. Keep them on their own shelf. Use book/comics.tex for the order, titles, image
descriptions and dialogue. Print and serve the same art from site/comics/.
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
light of the first three panels. Yogi shouts the last line after dark.
Keep the original family reference photos outside the public checkout.

Run make archive to refresh the generated site/stories.js, site/family.js,
site/plates/album.jpg and site/wiki/ files. Commit those with their sources.
Run make test to check the PDF and site before publishing. Use make preview
for local testing, make deploy for Cloudflare and make check for comparisons
over public HTTPS. Attach history-dog.pdf to the matching GitHub release.
