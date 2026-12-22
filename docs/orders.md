# Run the family press

Use [the ordering page](https://history.dog/order) to choose a cover, add
a dedication, see the estimated length and compare bindings. Every book
includes the complete family papers and the Encyclopedia. All three
optional groups start selected. Tap a highlighted group to leave out
profiles of humans, other animals or dogs outside the Russell Dynasty. A share
link copies the group and printing choices without anyone’s inscription,
destination or private order link.

[Generate a custom PDF](../book/CUSTOM.md) locally with an ordinary JSON file.
After configuring [Cloudflare](cloud.md), the website builds with the same
compiler. For a test purchase follow [the Lulu and Stripe guide](providers.md).

## What gets printed

The author edits the manuscript and approved articles in Git. Public edits
stay in the wiki until reviewed. Run `make print-review` to export the latest
history and see changes against the approved articles. Review the text and
captions for a subject and mark the exact revision for the next edition.

```sh
make approve-article SLUG=petie REVISION=123
git diff -- book/family.json book/publication.json
make test-orders
```

Use the revision ID from the review. No change goes live until publication.
Keep artwork paths, citations and the shared notice for human subjects in
the manuscript. Add a new approved article in `book/family.json` using an
existing entry as a model. Give a new Jack Russell the kind `russell`.
For other animals set `kind` to `animal` and record the species in
`facts.Species`. For a person use `human`.

The complete PDF and the custom press share the selection rules in
`book/subjects.py`. Blank and numbered sitters and the upload desk stay
on the web. In `book/publication.json`, `printNames` records confirmed
identifications for the press independently of the editable web copy.
`captionNames` preserves names on photographs without adding profiles.
The `printOnly` map holds approved copies of reader albums, such as
[Oscar’s two photographs](https://history.dog/wiki/oscar-clegg-wilkes).
Use the public article path for each key and store the photographs in
`site/plates` in their approved orientation. The wiki keeps its original
upload IDs and edit history. Use `exclude` or `"print": false` to withhold an article. Run `make edition`
to refresh the downloadable book whenever printed content changes.

For an additional cover, put the print in `include/`, put its thumbnail in
`site/plates/`, and add its name and both paths to `book/covers.json`.
Keep the `original` ID for Petie. Run `make archive` and inspect
`build/approved.json`. Its revision includes the reviewed text, artwork and
rendering code. A release of the website and the press image must use the
same revision. Repeated requests from one tab reuse its private proof.
The press never compiles customer text as TeX. Each customized proof keeps
its original files across publications, including during checkout.

## Private operator commands

On a trusted deployment machine run `make order-provision` once to provision
separate, randomly generated administrator and proof publisher credentials.
The private copies are in `~/.config/history.dog/`, the Worker copies in
Cloudflare secrets. The public wiki password has no access to orders.

```sh
make orders
python3 -I orders/admin.py detail HD-12345678
python3 -I orders/admin.py download HD-12345678
python3 -I orders/admin.py validate HD-12345678
python3 -I orders/admin.py pause
python3 -I orders/admin.py pricing build/prices.json
python3 -I orders/admin.py resume
```

Use an order number from the list. The list shows the active renderer, file
store, payment mode, pause state, pricing and approximate storage. Details
include the support message and contact if supplied. Use a private terminal.
Downloads go into `build/orders/`. Validation sends the temporary file URLs
to the Lulu **sandbox** for a printability check, even before Stripe setup.
Pausing closes new checkouts. Paid orders continue through production.
The [pricing example](providers.md#paper-and-costs) uses integer cents and
basis points. Check actual usage under Workers, Containers, R2 and Billing in
the [Cloudflare dashboard](https://dash.cloudflare.com/).

```sh
python3 -I orders/admin.py reconcile HD-12345678
python3 -I orders/admin.py refund HD-12345678
```

Reconciliation looks up a submitted job by its reference or ID. A verified
paid order awaiting its first submission will proceed to the printer.
Check Lulu and cancel any active job before refunding. A refund prompts for
the order number. Review provider receipts after any uncertain outcome.

A private proof link acts as a key. Keep it out of analytics, logs, Git,
support tickets and public pages. Unpaid proofs expire after 48 hours,
failed builds after one hour and started checkouts after three days.
The service removes the shipping address after shipment or refund. Shipped
receipts and files expire after 60 days and refunded ones after 30 days.
Investigate paid or unresolved orders promptly, as they remain available
until resolved. No card number reaches the archive.

## Checks

`make test-orders` runs local planning, Worker, payment fixture and browser
tests. `make test-lulu` renders the longer matrix. Run `make cloud-preview`
and, in another shell, `node tests/order-local.mjs 8080` to exercise a real
build through local Wrangler and Docker, including the private URLs and
viewer. Use test data. While the public press is disabled, an editor can
use `make sample-proof CONFIG=examples/luna-complete.json` to produce a
specific private demonstration on the website. The proof link is saved
locally under `build/`. It only processes the editor's named file.
