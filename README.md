# [history.dog](https://history.dog/)

The Clegg Family Archive follows Petie Mahan Clegg and his descendants
through two world wars and a rescue off the Scottish coast.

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
