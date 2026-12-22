# LD print editions

[Order a book](https://ld0.org/#order) belongs to the LD hub. This press
runs its own named Orders instance, `ld-books`. Each shop has independent
receipts, prices, pause and live settings. Both use the same provider
credentials within a mode. The shared Stripe webhook uses the `ld-` prefix
to choose a queue and the queue verifies the original signature and payment.
LD never renders a customer manuscript. Only the two approved PDFs for the
selected revision go to Lulu.

## Inspect or replace a book

Edit the title, draft flag, format and Lulu print code in
`orders/editions.json`. Put the finished `interior.pdf` and `cover.pdf`
together outside the checkout. The publisher uses Python 3.11 or later,
Poppler and the Wrangler profile with R2 access. Run the first command
without `--upload` to inspect the manifest locally.

```sh
python3 -I orders/edition.py samuel /path/to/samuel --upload
git diff -- orders/editions.json
make test-worker
```

The command checks the trim and wrap, reads the page count and records
file digests and sizes. A new release uses new private R2 keys. Keep
previous objects while any receipt or printer could still need them.
Only publish the manifest to Git. Keep print files, links and customer
details private. Update the shelf, artwork and tests in the hub when
adding a title.

Deploy the cloud bundle as in [cloud.md](cloud.md). Then use the signed-in
publisher to check the new edition against Lulu. This creates a temporary
file link and waits for validation without placing a job. Approval is
specific to the edition and provider mode. Checkout opens when all editions
are validated and the shop is unpaused.

```sh
ORDER_SHOP=ld python3 -I orders/admin.py approve samuel
ORDER_SHOP=ld make orders
curl -fsS https://ld0.org/api/books/catalog
```

Use the same environment setting with the [operator commands](orders.md)
for pause, resume, pricing, detail, reconcile and refund. Omitting it
selects the family archive. Only a matching paid Stripe event authorizes
a job. Check for unpaid printer invoices and resolve them with Lulu.

## Check the production printer before launch

Run `ORDER_SHOP=ld python3 -I orders/admin.py preflight genesis` with
any of the three book IDs. This uses the same production Lulu client
as the archive, even while both shops are in the sandbox. The temporary
file links expire when the check finishes. It neither starts a print job
nor approves sales. Stripe is only needed at checkout.

## Switch modes independently

The first deployment runs in the sandbox with the archive's existing test
connections. Use the sample address and a Stripe test card. Check the
private return link, the order number and the single corresponding sandbox
job. Drain test checkouts and jobs before switching. For an unpaid sandbox
job that you created, use `ORDER_SHOP=ld python3 -I orders/admin.py canceltest LD-XXXXXXXX`,
then `ORDER_SHOP=ld python3 -I orders/admin.py refund LD-XXXXXXXX`. Substitute
the receipt number both times. The cancellation command checks the order
reference at Lulu and refuses real jobs.


For a live launch, confirm proof, pricing and live sales with the owner.
Check [Lulu API billing](https://help.api.lulu.com/en/support/solutions/articles/64000293838).
Stripe collects the reader’s payment. The printer bills the publisher
separately. Enable automatic payments for hands-off fulfillment.
Stage production credentials with `make order-live` as described in
[providers.md](providers.md) if they are not already installed. Keep
the shared provider connection in place for active archive orders.
Pause LD and set only the two LD switches. Leave the archive switches alone.

```sh
ORDER_SHOP=ld python3 -I orders/admin.py pause
printf '%s' '{"LD_ORDER_MODE":"live","LD_LIVE_ORDERS":"approved"}' |
  npx --yes wrangler@4.176.0 secret bulk --name history-dog
for book in genesis samuel sudocode; do
  ORDER_SHOP=ld python3 -I orders/admin.py approve "$book" || exit 1
done
ORDER_SHOP=ld make orders
```

Check the mode, prices and approvals. Run
`ORDER_SHOP=ld python3 -I orders/admin.py resume` and verify the public
catalog reports `live` and `ordering: true`. Pause to stop new orders
while letting paid jobs finish. Keep the current mode until all related
payments, printing and refunds are settled.

Run `ORDER_SHOP=ld python3 -I orders/admin.py webhook` to check the
Stripe account used by LD. Expect one enabled destination and
`subscribed: true` for both checkout events. The read-only check needs
webhook read access. For a restricted key without that permission, check
the same destination in Stripe Workbench. A paid event is still needed
to verify delivery and the signing secret.
