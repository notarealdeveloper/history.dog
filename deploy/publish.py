"""Run from the installed directory. Never run a checkout on the publisher."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import shlex
import shutil
import stat
import subprocess
import tempfile
import time
from urllib.parse import quote
import zipfile

REPO = "notarealdeveloper/history.dog"
LIMIT = 128 * 1024 * 1024
CLOUD_LIMIT = 420 * 1024 * 1024
STATE = Path("publication")
CONFIG = Path("wrangler.jsonc")
PRESS = Path("press-revision")


def github(path, output=None):
    command = ["gh", "api", "--hostname", "github.com", f"repos/{REPO}/{path}"]
    if output is None:
        return subprocess.check_output(command)
    subprocess.run(command, stdout=output, check=True)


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


def release_path(entry, cloud):
    # Validate the original spelling before pathlib can normalize it.
    name = entry.orig_filename.removesuffix("/")
    parts = name.split("/")
    roots = {"site", "press"} if cloud else {"site"}
    top_file = name in {"worker.js", CONFIG.name} and not entry.is_dir()
    kind = stat.S_IFMT(entry.external_attr >> 16)
    if (kind not in (0, stat.S_IFDIR if entry.is_dir() else stat.S_IFREG)
            or any(not part or not part.isprintable() or part.startswith(".")
                   or part != part.strip() or "\\" in part or ":" in part for part in parts)
            or not (top_file or (parts[0] in roots and (len(parts) > 1 or entry.is_dir())))):
        raise ValueError(f"Unexpected release path {name!r}")
    return name


def unpack(artifact, stage):
    # The installed config determines which release is acceptable. A downloaded
    # archive cannot enable Docker or supply a Dockerfile on this computer.
    config = CONFIG.read_bytes()
    cloud = bool(json.loads(config).get("containers"))
    limit = CLOUD_LIMIT if cloud else LIMIT
    if artifact["size_in_bytes"] > limit:
        raise ValueError("Oversize release")
    with tempfile.TemporaryFile() as data:
        github(f"actions/artifacts/{artifact['id']}/zip", output=data)
        if data.tell() > limit:
            raise ValueError("Oversize release download")
        data.seek(0)
        digest = hashlib.sha256()
        while chunk := data.read(1024 * 1024):
            digest.update(chunk)
        if "sha256:" + digest.hexdigest() != artifact["digest"]:
            raise ValueError("Release does not match GitHub's digest")
        with zipfile.ZipFile(data) as archive:
            if sum(f.file_size for f in archive.infolist()) > limit:
                raise ValueError("Oversize release contents")
            seen = set()
            for entry in archive.infolist():
                name = release_path(entry, cloud)
                if name in seen:
                    raise ValueError(f"Duplicate release path {name!r}")
                seen.add(name)
                if entry.is_dir():
                    continue
                # Only create new regular files. Never restore modes or links.
                path = stage / name
                path.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(entry) as source, path.open("xb") as out:
                    shutil.copyfileobj(source, out)

    if not (stage / CONFIG).is_file() or (stage / CONFIG).stat().st_size != len(config) or (stage / CONFIG).read_bytes() != config:
        raise ValueError("Review the changed wrangler.jsonc and reinstall the publisher")
    required = ["worker.js", "site/index.html", "site/history-dog.pdf"]
    if cloud:
        required.extend(["press/build/approved.json", "press/build/history-dog.pdf",
                         "press/orders/renderer.py", "press/book/custom.py"])
    for name in required:
        if not (stage / name).is_file() or not (stage / name).stat().st_size:
            raise ValueError(f"Missing or empty file {name}")
    if cloud:
        approved = stage / "press/build/approved.json"
        if approved.stat().st_size > LIMIT:
            raise ValueError("Oversize approved catalog")
        revision = json.loads(approved.read_bytes()).get("revision")
        if not isinstance(revision, str) or not re.fullmatch(r"[0-9a-f]{64}", revision):
            raise ValueError("Invalid approved revision")
        shutil.copyfile("Dockerfile", stage / "Dockerfile")
        return revision


def press_matches(revision):
    result = subprocess.run(["curl", "-fsS", "--max-time", "30", "--max-filesize", str(LIMIT),
                             "https://history.dog/api/order/catalog"], stdout=subprocess.PIPE)
    if result.returncode:
        return False
    try:
        catalog = json.loads(result.stdout)
    except ValueError:
        return False
    return isinstance(catalog, dict) and catalog.get("generating") is True and catalog.get("revision") == revision


def verify(site, revision=None, files=None):
    def matches(path):
        name = path.relative_to(site).as_posix()
        url = "https://history.dog/" + ("" if name == "index.html" else quote(name))
        result = subprocess.run(["curl", "-fsSL", "--proto", "=https", "--max-time", "30",
                                 "--max-filesize", str(LIMIT), url], stdout=subprocess.PIPE)
        return result.returncode == 0 and result.stdout == path.read_bytes()

    if files is None:
        files = [p for p in site.rglob("*") if p.is_file()]
    pending = files
    with ThreadPoolExecutor(max_workers=4) as pool:
        for delay in (0, 1, 2, 4, 8, 15, 30):
            time.sleep(delay)
            pending = [p for p, ok in zip(pending, pool.map(matches, pending)) if not ok]
            if not pending and (not revision or press_matches(revision)):
                print(f"Verified all {len(files)} files at https://history.dog/")
                if revision:
                    print(f"Cloud generation enabled for {revision}")
                return
    if not pending:
        raise RuntimeError("Cloud generation or approved revision does not match the release")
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
        revision = unpack(artifact, stage)
        if master() != sha or (queued(sha) or {}).get("id") != artifact["id"]:
            return
        if state != f"deployed {sha}":
            print(f"Publishing {REPO} at {sha}")
            wrangler = shlex.split(Path("wrangler-command").read_text())
            # Keep the standalone module apart from static assets. Otherwise
            # Wrangler's module scan picks up the HTML and fonts a second time.
            (stage / "compiled").mkdir()
            (stage / "worker.js").rename(stage / "compiled/worker.js")
            command = [*wrangler, "deploy", "compiled/worker.js", "--no-bundle",
                       "--config", CONFIG.name, "--message", f"master {sha}"]
            # A website-only change can use the already deployed printer. Never
            # infer a successful container upload from a Worker revision alone.
            if revision and PRESS.is_file() and PRESS.read_text().strip() == revision and press_matches(revision):
                command.extend(["--containers-rollout", "none"])
            else:
                PRESS.unlink(missing_ok=True)
            subprocess.run(command, cwd=stage, check=True)
            STATE.write_text(f"deployed {sha}")
        verify(stage / "site", revision)
        if revision:
            PRESS.write_text(revision)
        STATE.write_text(f"verified {sha}")


if __name__ == "__main__":
    main()
