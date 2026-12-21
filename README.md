# [history.dog](https://history.dog/)

The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive follows
**The Russell Dynasty** through two world wars and a rescue off the Scottish
coast. Dogs often change their names to the name of a human for “professional
reasons.”

## Build the book

Run `make book` to typeset *The Russell Dynasty* and open `build/history-dog.pdf`
in your default viewer. Use `make book-pdf` to build without opening it.
A full TeX Live installation supplies LuaLaTeX, latexmk, EB Garamond and
TeX Gyre Heros and TeX Gyre Chorus. The pictures are already in [include/](include/).

The reading order is at the end of [master.tex](master.tex). The macros
above it set the type, page layout, contents and links. Edit the prose in
[book/](book/). For a new spread, follow [the field diary](book/diary.tex).

- `\Book{title}` groups spreads in the contents and sets the running title.
- `\Plate{web-id}{image-stem}{title}{caption}` places the picture on the
  left and links it to the matching gallery entry.
- `\Chapter{dateline}{heading}` opens the facing page. Write ordinary
  paragraphs below it. Use `\Entry` for a dated item and `\Annotation`
  for a note at the foot of the page.
- The [letter from Pipes to Mick](book/piper.tex) uses the `Letter` environment.
  Each source line occupies one ruled line. Use `\TurnSheet` to start the facing page.
- `\Sitting{name}{text}` takes the next square from the family panorama.
  The first sitting is in 1898. Each successive one advances 25 years.

Click a running title to return to the contents.

## Preview the website

Run `make preview` with Python 3, then open [the album](http://127.0.0.1:8080/).
The site is static. There’s no build step.

## Add a photograph

Start with the [family history](BACKGROUND.md), the [working brief](PROMPT.md)
and the [original prompts](ORIGINAL-PROMPTS.md). Keep source pictures in
[include/](include/). Put the web version in [site/plates/](site/plates/).

Add an entry to `items` in [site/archive.js](site/archive.js). The image
filename is the entry’s `id` followed by `.webp`. The same ID gives the
picture its address, as in [#rescue](https://history.dog/#rescue).
Update the zero-based picture indexes in `people` for each dog in the picture.

## Publish

Cloudflare Workers serves [site/](site/) directly. With Node.js, npm and
Wrangler access to the domain, run `make deploy`. Supply account selection
and authentication through Wrangler outside the checkout. Run `make check`
to compare the live HTTPS files with the local edition.
