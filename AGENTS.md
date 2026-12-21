# history.dog

The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive is the home
of The Russell Dynasty. Preserve the names on the photographs.

Build and open the illustrated book with `make book`. Use `make book-pdf`
for a headless build. Keep the reading order and
formatting macros in master.tex and the manuscript in book/. Use the
photographs in include/ directly. Keep the seven plates in gallery order
with a story on each facing page. The six album portraits are consecutive
squares in a single strip, beginning in 1898 and advancing 25 years.
Keep the generated PDF and TeX intermediates under build/.

Read PROMPT.md and BACKGROUND.md before extending the family archive.
ORIGINAL-PROMPTS.md preserves Jason’s revisions. Petie is the final spelling.
Keep selected images in include/ and the web edition in site/.

Serve history.dog independently using the history-dog Worker in wrangler.jsonc.
Publish only site/. Keep the terrier mark, favicon, local fonts and licenses.
Keep credentials, account selection and local authorization profiles outside Git.

Edit site/archive.js for the gallery, stories, search and family index.
Use make preview for local testing, make deploy for releases and make check
to compare public HTTPS responses with the files in site/.
