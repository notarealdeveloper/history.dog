# history.dog

The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive is the home
of The Russell Dynasty. Preserve the names on the photographs.

Build and open the illustrated book with `make book`. Use `make book-pdf`
for a headless build. Keep the reading order and
formatting macros in master.tex and the manuscript in book/. Use the
photographs in include/ directly. Keep the seven plates in gallery order
with a story on each facing page.

Put “Six sittings” immediately after the contents to introduce the family.
Each sitting has a name and one rust-colored italic caption. Use the era
alone for the first four and the full descriptions for Jack and Archie.
The sitting order selects consecutive squares from the original strip.
Keep the original panorama chronology in the individual biographies.
Keep the generated PDF and TeX intermediates under build/.

Read PROMPT.md and BACKGROUND.md before extending the family archive.
ORIGINAL-PROMPTS.md preserves Jason’s revisions. Petie is the final spelling.
Keep selected images in include/ and the web edition in site/.

Serve history.dog independently using the history-dog Worker in wrangler.jsonc.
Publish only site/. Keep the terrier mark, favicon, local fonts and licenses.
Keep credentials, account selection and local authorization profiles outside Git.

Edit site/archive.js for gallery summaries and navigation. Keep all
story text in book/*.tex and the biographical articles in book/family.json.
Link articles with manuscript IDs so page numbers, web links and the reverse
links from stories follow the reading order. In The Silent Generation,
follow Charles with Mickey’s diary, “Dearest Pipes” and then Piper’s note.
Keep Mickey’s individual trench portrait in the encyclopedia and omit it
from his diary. Piper wrote the note when they first met. He kept it in
his pocket throughout the war. Keep the paired trench photograph intact.
Petie grew up in New York City and visited the family farm near Waxhaw.
The older clipping and its transcript remain part of the collection.
Preserve the different names on Mickey’s portrait and letter. Describe Piper as believed to be his fiancée.

Whiskers Hancock Mahan is Yogi Clegg Wilkes’s brother. In Operation
Retriever, Yogi and Captain Buddy Tillotson rescue Whiskers. Keep a single
encyclopedia entry for him and retain /wiki/brother as a link to it.

Follow Operation Retriever with [Sunday drives](book/postwar.tex). Keep
Yogi’s four one-liners there. The first loose print reads “Yogi & Unknown
female, post-war era.” The garden portrait still reads “Yogi & Whiskers.”
Publish both with the story and keep the seven gallery plates in order.

Keep the album headings in the sitters’ full recorded names. The comic
pages belong to Archie’s post-war work. Keep them separate from the seven
photographic plates. Use book/comics.tex for the order, titles, image
descriptions and dialogue. Print and serve the same art from site/comics/.
Keep the two bank strips together. In “Safe Deposit” Petie sneaks away
and eats Charles’s steak in silence. In “Small Change” Buddy deposits a
tennis ball. Keep Petie’s “Ten is balls.” as three words.

Run make archive to refresh the generated site/stories.js, site/family.js,
site/plates/album.jpg and site/wiki/ files. Commit those with their sources.
Run make test to check the PDF and site before publishing. Use make preview
for local testing, make deploy for Cloudflare and make check for comparisons
over public HTTPS. Attach history-dog.pdf to the matching GitHub release.
