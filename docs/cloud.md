# Cloudflare press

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
check of a personalized edition with all three optional groups off.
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
2. Pause sandbox checkout and wait for any queued or building proofs to finish.
   Set the repository variable `HISTORY_DOG_PRESS=cloud` and stop the earlier
   local publisher with `make stop-publisher` before the first cloud deployment.
   Keep the variable set on future releases. An ordinary Worker-only deployment
   would drop the R2 and printer bindings.
3. In a clean checkout, use a Wrangler profile with the permissions above.
   Check the bucket before creating it. Keep it private.

```sh
npx --yes wrangler@4.176.0 r2 bucket info history-dog-private
# Only if the bucket is absent
# npx --yes wrangler@4.176.0 r2 bucket create history-dog-private
make cloud-deploy
make check
make orders
```

4. Confirm the admin view reports Cloudflare rendering and R2. A Worker
   upload can finish before its container. Wait for Wrangler to finish,
   generate a proof at [history.dog/order](https://history.dog/order) and
   check a previous receipt before resuming sandbox checkout. Follow the
   [provider guide](providers.md) before any change to live payments.

## Automatic publishing

The **Publish history.dog** workflow uses the repository's Actions secret
`CLOUDFLARE_API_TOKEN` (or `CF_API_TOKEN`) for direct deployment. It accepts
`CLOUDFLARE_ACCOUNT_ID` or `CF_ACCOUNT_ID` as a secret or variable. Without an ID,
Wrangler must resolve one account and find the existing history-dog deployments.
Without a token, GitHub queues the bundle for the signed-in publisher.
Only the contents of `site/` are served as public files.

GitHub reuses the proof-tested print package for the same print inputs.
A changed print key requires a new proof. Small browser changes get syntax
checks on changed scripts. The installed publisher still needs the full bundle.
The direct path uses Wrangler's asset sync and verifies changed files.
A successful queue step confirms a build only. Check the live
[release](https://history.dog/release.json) before reporting deployment.

On the signed-in Linux publishing computer with Docker and Wrangler, run
`make install-cloud-publisher` after reviewing the checkout. This builds
the trusted runtime base once. The default Wrangler profile needs access to
Containers and R2. To use another profile set `CLOUDFLARE_AUTH_PROFILE` when
installing. The timer checks for a successful build of the latest master
commit every minute. The publisher checks GitHub's artifact digest, compares
the release config to its installed copy, and uses the local
`deploy/press.Dockerfile` to copy the new book files. It executes no
downloaded build scripts on the publishing computer. Customer jobs always
run on Cloudflare, even with the publishing computer offline.

For site-only changes the publisher skips container rollout when its last
verified print revision matches both the incoming book and the live catalog.
A new manuscript or renderer triggers a full image publication. If an upload
fails, the timer retries. Inspect the log with
`journalctl --user -u history-dog-publish.service -n 40`. Reinstall after
reviewing changes to the publisher, runtime base or cloud configuration.
Run `make test-publisher` to check the publication rules without deploying.
