# Pull the family's website edits

Save on history.dog publishes immediately. The [Pull public edits
workflow](https://github.com/notarealdeveloper/history.dog/actions/workflows/edits.yml)
copies public edits and uploaded JPEGs every 15 minutes into
[live/ on the live-edits branch](https://github.com/notarealdeveloper/history.dog/tree/live-edits/live).
Choose **Run workflow** on `master` to update Git sooner. It commits only changed data.
This branch never deploys the website or rewrites the manuscript.

An hourly review compares it to `live/` on master. When edits look like
family contributions, the reviewer copies only that directory into master
with the mirror commit ID. Suspected spam stays in the raw history.
[Restore by date](recovery.md) uses the raw snapshots, including any
taken between reviews. Review the chosen snapshot before restoring it.

Read the latest copy from any checkout without switching branches.

```sh
git fetch origin live-edits:refs/remotes/origin/live-edits
git log -5 --oneline origin/live-edits
git show origin/live-edits:live/family.json
git show origin/live-edits:live/history/wiki/petie.json
git show origin/live-edits:live/papers.json
```

For an immediate local copy, run `make pull-edits`. This reads the public
site into `build/live/`. To omit JPEGs in a separate local copy, run
`python3 -I deploy/pull_edits.py --output build/live-text`.
Keep each output directory dedicated to this command.

## What gets copied

- `family.json` holds the current articles and their own captions. `paths.json`
  maps permanent article IDs to the current public names in URLs.
- `papers.json` holds the current passages and manuscript references for stories,
  introductions, the album, letters, comic transcripts and About.
- `uploads.json`, `identifications.json`, `spots.json`, `rotations.json`,
  `groups.json` and `galleryOnly.json` record upload names, links to subjects,
  numbered positions, shared captions, orientation and gallery membership.
- `photos/` holds the public uploaded JPEGs in their original orientation.
  Apply `rotations.json` for the public view. The command only downloads new
  uploads. Artwork tracked on `master` stays there.
- `history/wiki/` and `history/papers/` contain the public revisions for each
  active page in chronological order. `manifest.json` lists their latest versions.
  A save followed by a restore between pulls still appears in the page history.
- `history/spots/` contains the revisions of tags and shared captions for
  each public photo. Until the deployed Worker supports photo history,
  the mirror captures their state at each pull in `spots.json`.

The command uses public reads only. If a page changes during a pull or a
revision is missing, the previous copy stays in place. Retry the job or wait
for its next run. The [private wiki export](../README.md#export-encyclopedia-revisions)
remains separate.

Treat all reader contributions as untrusted text. To include a correction in
print, [review the article](orders.md#what-gets-printed) or edit the matching
passage in `book/` by hand, then build the edition on `master`.
