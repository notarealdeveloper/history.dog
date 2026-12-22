# Restore public edits to an earlier time

Use a current checkout with recovery support. Refresh the public mirror first and record its current commit as the undo point. For an exact pre-restore copy, run `make pull-edits` before changing anything and keep that local `build/live` directory separately. Keep customer orders, private suggestions and press configuration out of the restore.

A time means the latest **captured** snapshot at or before that instant. Specify the local UTC offset and report the actual capture time. No snapshot exists before the first mirror commit. If the public site code or book changed too, stage its matching edition while keeping the current recovery code and deployment support.

```sh
git fetch origin refs/heads/live-edits:refs/remotes/origin/live-edits
git rev-parse origin/live-edits
python3 -I deploy/recover.py --at '2026-12-21T18:00:00-05:00'
```

Review the selected commit and counts, then use its full SHA to pin the restore.

```sh
python3 -I deploy/recover.py --commit "$SNAPSHOT" --write
git diff -- recovery.json
node --test tests/recovery.mjs
```

For a reviewed directory from the same mirror, use `--directory build/live` in place of `--commit "$SNAPSHOT"`. Commit the generated `recovery.json` with the matching public edition and release through the normal deployment. The plan contains revision numbers, upload names and angles. The original records and JPEGs must still be in their public Durable Objects.

After release, read **both** catalogs to trigger and verify their independent transactions. A missing receipt indicates an incomplete recovery. Check the edition, stored revisions and deployment before retrying. If only one object applied, the same plan ID safely skips that object on a retry.

```sh
id=$(python3 -c 'import json; print(json.load(open("recovery.json"))["id"])')
for path in wiki wiki/papers; do
  curl -fsS "https://history.dog/api/$path?versions=1" | jq -e --arg id "$id" '.recovery == $id' || exit 1
done
```

Verify the changed pages, photos and tags. New revisions and retained originals preserve history. Later uploads and profiles are hidden, still count toward storage and can be restored from the undo snapshot. Clear the plan to `{}` with the next routine commit. Redeploying the same ID cannot overwrite subsequent edits. To undo or deliberately repeat the restore, generate a fresh plan for the desired snapshot.
