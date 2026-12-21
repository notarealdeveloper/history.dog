"""Run from the installed directory. Never run a checkout on the publisher."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import re
import shlex
import subprocess
import tempfile
import time
import zipfile

REPO = "notarealdeveloper/history.dog"
LIMIT = 128 * 1024 * 1024
STATE = Path("publication")
CONFIG = Path("wrangler.jsonc")


def github(path):
    return subprocess.check_output(["gh", "api", "--hostname", "github.com", f"repos/{REPO}/{path}"])


def master():
    return json.loads(github("git/ref/heads/master"))["object"]["sha"]


def queued(sha):
    runs = json.loads(github("actions/workflows/deploy.yml/runs"
                             f"?branch=master&head_sha={sha}&per_page=1"))["workflow_runs"]
    if not runs:
        return None
    run = runs[0]
    if (run["event"] not in {"push", "workflow_dispatch"} or run["conclusion"] != "success"
            or run["head_repository"]["full_name"] != REPO or run["head_branch"] != "master"
            or run["head_sha"] != sha or run["status"] != "completed"):
        return None

    # A hosted deployment has no bundle. Never use one from an earlier attempt.
    name = f"history-dog-{run['run_attempt']}"
    path = f"actions/runs/{run['id']}/artifacts?name={name}"
    return next((a for a in json.loads(github(path))["artifacts"]
                 if a["name"] == name and not a["expired"]), None)


def unpack(artifact, stage):
    if artifact["size_in_bytes"] > LIMIT:
        raise ValueError("Oversize release")
    data = github(f"actions/artifacts/{artifact['id']}/zip")
    if len(data) > LIMIT or "sha256:" + hashlib.sha256(data).hexdigest() != artifact["digest"]:
        raise ValueError("Release does not match GitHub's digest")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if sum(f.file_size for f in archive.infolist()) > LIMIT:
            raise ValueError("Oversize release contents")
        for entry in archive.infolist():
            if entry.is_dir():
                continue
            name = entry.filename
            if name not in {"worker.js", CONFIG.name} and not re.fullmatch(
                    r"site/(?:[A-Za-z0-9][\w.-]*/)*[A-Za-z0-9][\w.-]*", name, re.ASCII):
                raise ValueError(f"Unexpected release path {name!r}")
            # Only create new regular files. Never restore modes or links.
            path = stage / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as out:
                out.write(archive.read(entry))
    if (stage / CONFIG).read_bytes() != CONFIG.read_bytes():
        raise ValueError("Review the changed wrangler.jsonc and rerun make install-publisher")
    for name in ("worker.js", "site/index.html", "site/history-dog.pdf"):
        if not (stage / name).stat().st_size:
            raise ValueError(f"Empty file {name}")


def verify(site):
    def matches(path):
        name = path.relative_to(site).as_posix()
        url = "https://history.dog/" + ("" if name == "index.html" else name)
        result = subprocess.run(["curl", "-fsSL", "--proto", "=https", "--max-time", "30",
                                 "--max-filesize", str(LIMIT), url], stdout=subprocess.PIPE)
        return result.returncode == 0 and result.stdout == path.read_bytes()

    files = [p for p in site.rglob("*") if p.is_file()]
    pending = files
    with ThreadPoolExecutor(max_workers=4) as pool:
        for delay in (0, 10, 20, 30):
            time.sleep(delay)
            pending = [p for p, ok in zip(pending, pool.map(matches, pending)) if not ok]
            if not pending:
                print(f"Verified all {len(files)} files at https://history.dog/")
                return
    raise RuntimeError(f"Live files differ, starting with {pending[0].relative_to(site)}")


def main():
    sha = master()
    state = STATE.read_text() if STATE.exists() else ""
    if state == f"verified {sha}":
        return
    artifact = queued(sha)
    if not artifact:
        return
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        unpack(artifact, stage)
        if master() != sha or (queued(sha) or {}).get("id") != artifact["id"]:
            return
        if state != f"deployed {sha}":
            print(f"Publishing {REPO} at {sha}")
            wrangler = shlex.split(Path("wrangler-command").read_text())
            # Keep the standalone module apart from static assets. Otherwise
            # Wrangler's module scan picks up the HTML and fonts a second time.
            (stage / "compiled").mkdir()
            (stage / "worker.js").rename(stage / "compiled/worker.js")
            subprocess.run([*wrangler, "deploy", "compiled/worker.js", "--no-bundle", "--message", f"master {sha}"],
                           cwd=stage, check=True)
            STATE.write_text(f"deployed {sha}")
        verify(stage / "site")
        STATE.write_text(f"verified {sha}")


if __name__ == "__main__":
    main()
