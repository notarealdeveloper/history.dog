# history.dog

The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive is the home
of The Russell Dynasty. Preserve the names on the photographs.

Build and open the illustrated book with `make book`. Use `make book-pdf`
for a headless build. Keep the reading order and
formatting macros in master.tex and the manuscript in book/. Use the
photographs in include/ directly. Keep the seven plates in gallery order
with a story on each facing page. The six album portraits are consecutive
squares in a single strip. In “Six sittings” use only the optional era
labels written in book/album.tex. The order selects the portrait.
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
group the two letters under Mickey’s correspondence. Preserve the different
names on the portrait and letter. Describe Piper as believed to be his fiancée.

Run make archive to refresh the generated site/stories.js, site/family.js,
site/plates/album.jpg and site/wiki/ files. Commit those with their sources.
Run make test to check the PDF and site before publishing. Use make preview
for local testing, make deploy for Cloudflare and make check for comparisons
over public HTTPS. Attach history-dog.pdf to the matching GitHub release.
