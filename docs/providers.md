# Ordering a printed copy

A personalized proof needs no Lulu or Stripe account. Download it, inspect the
interior and wraparound cover, and approve the layout before enabling sales.
The default Worker uses sandbox mode. Checkouts stay closed while either
provider is missing or the administrator has paused orders.

## Connect the test accounts

1. Use [Lulu's separate sandbox](https://developers.sandbox.lulu.com/user-profile/api-keys).
   Obtain its client key and secret and choose an email for the printer's
   notices. Keep the existing We The Nameless publications untouched.
2. Open the [Stripe test dashboard](https://dashboard.stripe.com/test/apikeys).
   Use a test secret key with permission to create Checkout Sessions and refunds.
   In Workbench create a test [webhook destination](https://docs.stripe.com/webhooks)
   at `https://history.dog/api/order/stripe` for `checkout.session.completed`
   and `checkout.session.async_payment_succeeded`. Choose snapshot events.
   Copy the endpoint signing secret for this destination.
3. On the signed-in deployment computer run `make order-sandbox`. Enter the
   secrets at the private prompts. This writes Cloudflare Worker secrets
   `LULU_CLIENT_KEY`, `LULU_CLIENT_SECRET`, `LULU_CONTACT_EMAIL`,
   `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Keep credentials, private
   order URLs, webhook payloads and file links out of source and tickets.
4. Run `node --test tests/commerce.mjs` for local fixture tests. To exercise the
   providers themselves, verify that `make orders` says **sandbox**, then open [/order](https://history.dog/order). Generate a complete
   proof. With just the Lulu sandbox connected, validate its files using
   `python3 -I orders/admin.py validate HD-12345678` with the number from
   your receipt. This sends the PDFs to Lulu for inspection without a job.
   Once both test services are connected, use `python3 -I orders/admin.py resume`.
   Try an incomplete address, then a valid test address. Review the
   delivery estimates, book charge, shipping and tax. In Stripe's hosted
   Checkout use its [test payment details](https://docs.stripe.com/testing)
   for both a decline and a success. Confirm that the decline creates no job.
5. Redeliver the success event from Stripe. Match the single Checkout Session
   and single sandbox job by order ID. Confirm the Lulu files and page count,
   verify status refresh, then exercise cancellation and refund on a separate
   test case. Use `python3 -I orders/admin.py pause` when finished. Sandbox shipping may stop short of
   a real tracking number. The automated tests also exercise shipment data.

To set up a fresh Stripe test destination automatically, run `make stripe-test`
with a test key that can also manage Webhook Endpoints. It checks for an
existing destination, creates only the two test event subscriptions above
and stores the signing secret and key in Cloudflare. It never creates a
payment. To reuse an existing webhook, use `make order-sandbox` instead.

## Stage production credentials

On the signed-in deployment computer, run `make order-live` in a private
terminal. Use Lulu's production API client key and secret, the email for
printer notices and a live Stripe key with checkout and refund permissions.
Enter the values at the hidden prompts. Keep them out of chat and Git.

For an existing **live** Stripe webhook, press Enter and supply its signing
secret. Use the same URL and two snapshot events listed above. To create a
new live endpoint, type `CREATE` at the prompt. This option also requires
permission to read and create Stripe webhook endpoints. If Stripe already
has a matching destination, check it and rerun with its signing secret.

The command stores `LIVE_LULU_CLIENT_KEY`, `LIVE_LULU_CLIENT_SECRET`,
`LIVE_LULU_CONTACT_EMAIL`, `LIVE_STRIPE_SECRET_KEY` and
`LIVE_STRIPE_WEBHOOK_SECRET` as Worker secrets. The sandbox credentials,
checkout mode, approval and pause settings stay unchanged. Stage these
before switching modes. For an already live shop, this replaces the active
credentials, so coordinate any rotation with existing orders.

## Switching an active cloud press

The cloud configuration uses `DEFAULT_ORDER_MODE=sandbox` on first deploy.
In the history-dog Worker, add `ORDER_MODE=live` and `LIVE_ORDERS=approved`
as **secrets** only after the production account is activated, the provider
credentials are staged, and pricing and sales are approved. Deploy them together.
Subsequent cloud releases preserve these settings. The public catalog should
report `generating: true` and `mode: live`. With checkout paused, confirm
the mode and selected pricing in the order admin before resuming. Check for
`ordering: true` after resuming. Keep the same account selected while any
real payment, refund or print job is outstanding. Use `pause` to stop new
orders while allowing existing payments to finish.

## Paper and costs

The [Lulu catalog](https://assets.lulu.com/media/specs/lulu-print-api-spec-sheet.xlsx)
supports the default 6 × 9 inch US Trade hardcover in premium color with
a matte finish. The archive uses full color on 80 lb coated white stock. Each row supports standard or
premium color and matte or glossy lamination.

| Binding | Interior pages | Estimated USD base per copy |
| --- | --- | --- |
| Perfect-bound paperback | 32–800 | $1.99 |
| Casewrap hardcover | 24–800 | $10.68 |

Estimates add 5.05 cents per standard page or 13.89 cents per premium page.
These amounts are for comparison. Check the catalog before adjusting the
product definitions in `orders/commerce.js`. Quotes use the
[Lulu Print API](https://api.lulu.com/docs/). The Worker checks the exact
even page count, compares Lulu's cover dimensions in points with the proof,
and waits for the interior and cover validation reports. It asks Lulu for
shipping levels and reprices the job in USD for each one. A proposed address
correction needs the buyer's review. Destinations requiring tax IDs (Brazil,
Chile and Mexico) need manual assistance.

Save this policy as JSON and apply it with
`python3 -I orders/admin.py pricing policy.json`. All cents and basis points
are integers. One hundred basis points equal one percent.

```json
{"mode":"cost","fixedCents":0,"markupBps":0,"feeBps":290,"feeCents":30,"extraCents":0}
```

- `cost` recovers costs. `fixed` adds `fixedCents` once per order.
  `percentage` applies `markupBps` to the pretax subtotal excluding shipping.
- Lulu's inclusive total already includes fulfillment, discounts, shipping and
  supplier tax. Add the markup and any `extraCents` once per order.
- Add `feeCents`, divide by `1 − feeBps / 10000` and round up to a cent. The
  default uses [Stripe's US domestic card rate](https://stripe.com/pricing).
  Review actual account terms and any international fees before choosing rates.
  The book line includes processing. Shipping and Lulu tax appear separately.

The server repeats the calculation before checkout and rejects changes.
Lulu tax represents the printer's tax on fulfillment. Review the archive's
own retail tax obligations and permitted destinations before live sales.
Stripe Tax is disabled. Obtain explicit approval for pricing and live
payments before configuring production. Live operation requires Lulu's
production account, matching live Stripe and webhook credentials,
`ORDER_MODE=live` and `LIVE_ORDERS=approved` in addition to unpausing.
Drain sandbox jobs first so order polling uses the correct provider account.

## Payment and recovery

Only a signed paid event matching the stored session, mode, order, amount
and currency can authorize the print job. A browser redirect cannot trigger
printing. The Worker uses separate Stripe [idempotency keys](https://docs.stripe.com/api/idempotent_requests)
for Checkout and refunds. Keep the same key during a retry. Reconcile an
unknown result in Stripe before the 24-hour retention window expires.

The order is marked submitted **before** the Lulu request. If the connection
fails, reconcile using the exact external order ID in the admin view. Inspect
Lulu's portal if the result is ambiguous. Never blindly resubmit a job.
The private print links last seven days from submission. Check failed file
retrievals and unpaid jobs promptly. The printer's payment is separate from
the customer's payment to Stripe. If Lulu shows `UNPAID`, review the job in
the appropriate Lulu portal. No payment settings are changed by this service.
The requested production delay is 120 minutes.

For a paid order that cannot be printed, check whether Lulu received it.
Cancel any active job in Lulu before issuing a full refund through the
admin view. Confirm the order number and check the refund result in Stripe.
If a job has already entered production, contact the printer before deciding
on further action. Keep the customer informed through the support channel.
