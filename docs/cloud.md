# Optional Cloudflare press

The website can display the configurator and privately published sample
proofs before the cloud press is active. There is no local customer queue.
The full release runs the renderer in Cloudflare Containers with private R2
storage. Enable it after the owner activates Workers Paid and R2.

## Test without touching the account

Use Node 24, Python 3 and a running Docker engine. From the repository root
run these commands. The dry run builds the Docker image locally and bundles
the Worker. The dev server uses simulated Durable Objects and R2.

```sh
npm install --no-save --package-lock=false --ignore-scripts --no-audit --no-fund @cloudflare/containers@0.3.7
make archive web-book
python3 -B orders/cloud.py
npx --yes wrangler@4.176.0 deploy --dry-run --config wrangler.cloud.jsonc --outdir build/cloud-bundle
npx --yes wrangler@4.176.0 dev --local --config wrangler.cloud.jsonc --ip 127.0.0.1 --port 8916 --infer-origin-from-routes=false
```

From another terminal run `node tests/order-local.mjs 8916` for a Chrome
check of a personalized edition with Petie, Yogi and Helen.
Open [the local configurator](http://127.0.0.1:8916/order), add a sample
dedication and generate the book. Verify the reading PDF, interior, cover,
page viewer and return link. Use synthetic data. Local URLs and request
paths can appear in Wrangler logs.

Use one clean checkout from catalog generation through deployment. If a
source file changes, rebuild the catalog and restart Wrangler. The renderer
rejects jobs with a different manuscript revision.

The generated config keeps the existing custom domain, wiki, rate limits,
order queue and sandbox settings. It adds a private R2 bucket binding called
`BOOKS`, an additional SQLite Durable Object migration at `v4`, and a
`PRESS` binding for `BookPress`. One named instance serves the queue. The
Worker uses `env.PRESS.getByName('archive')` for both `POST /build` and
`GET /file/{job}/{name}`. The HTTP server on port 8080 stays internal.

The multi-stage Dockerfile compiles the trusted manuscript during the image
build. The non-root runtime starts without outbound internet access. Its
temporary files may disappear between jobs. The Worker copies each proof
into private storage before marking it ready. Keep public bucket access off.
The instance sleeps after two idle minutes. The pinned Container helper uses
the default scheduling policy. Review Cloudflare's [scheduling migration
guide](https://developers.cloudflare.com/containers/guides/migrate-to-durable-object-scheduling-policy/)
before changing it. A change requires a replacement class and namespace.

## Estimate and monitor costs

Review the [Containers rates](https://developers.cloudflare.com/containers/platform/pricing/),
[instance limits](https://developers.cloudflare.com/containers/platform/limits/)
and [R2 rates](https://developers.cloudflare.com/r2/pricing/) before activation.
As of December 2026 Workers Paid starts at $5/month including 25 GiB-hours of
container memory, 375 vCPU-minutes and 200 GB-hours of disk per month. One
`standard-1` instance has 4 GiB memory, 0.5 vCPU and 8 GB disk. After the
included amounts, 120 seconds allocated costs about $0.00127 for memory
and disk plus up to $0.00120 for CPU. Add any egress, image storage,
Workers and Durable Object overages. One instance caps concurrency only.

R2 Standard includes 10 GB-months, one million Class A operations and ten
million Class B operations monthly. Storage beyond that is currently $0.015
per GB-month. Cloudflare lists $0.0185 for new subscriptions from January
2027 and existing subscriptions from March 15, 2027. Check Containers usage,
R2 storage, Durable Objects usage and Billing in the dashboard. Set billing
alerts and compare the order administrator's per-proof byte counts against
actual storage. Pausing checkout still allows previews.

## Promote the alternate release

1. Obtain approval for the costs above. Enable [Workers Paid](https://dash.cloudflare.com/?to=/:account/workers/plans)
   and R2 in the intended Cloudflare account. Use the dedicated Wrangler
   profile or a protected deployment secret. The account permissions include
   Workers Scripts Write, Workers Containers Write and Workers R2 Storage
   Write. Allow Zone Read for domain lookup and Workers Routes Write for
   route management on history.dog. Keep billing access separate.
2. Pause checkouts and drain the render queue. Stop the local fallback
   publisher with `make stop-publisher` if installed. Set the GitHub Actions
   repository variable `HISTORY_DOG_PRESS` to `cloud` before switching.
   The workflow then requires a Docker-capable release and deploys the
   full image when GitHub deployment credentials are present. If using
   local Wrangler login alone, publish with `make cloud-deploy` each time.
   Keep these bindings on every subsequent deploy. Running the base
   `make deploy` would remove the paid bindings.
3. Run the local build steps above for the release commit. Check that the
   generated file keeps the intended ordering mode. From a signed-in shell
   run the following, skipping bucket creation if it already exists.

```sh
export CLOUDFLARE_AUTH_PROFILE=history-dog
npx --yes wrangler@4.176.0 r2 bucket create history-dog-private
make cloud-deploy
make check
```

4. Verify the admin view reports Cloudflare rendering and R2. Generate a
   sample proof on the public site. Check an existing private receipt and
   the test order flow in [the provider guide](providers.md). Keep all payment
   settings in sandbox until the owner approves going live.
