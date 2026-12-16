#!/usr/bin/env python3
"""Store large digital-object raw files in the AWS Open Data bucket instead of git/DVC.

Rule: in digital-objects/<type>/<name>/<version>/raw/, binary files > 1 MiB and
text files > 10 MiB live in S3 (and are git-ignored); everything else stays in git.
Each released version also gets a complete copy of its raw/ folder in S3 at
  s3://human-reference-atlas/source/digital-objects/<type>/<name>/<version>/raw/...
and a raw/raw.manifest.csv (committed to git) listing every file's size, sha256,
and where it is kept (git or s3).

Commands (run from the repo root):
  status   [PATH ...]            show what the rule would move, without changing anything
  manifest [PATH ...]            write raw.manifest.csv and the managed .gitignore block
  push     [PATH ...] [--execute] [--delete] [--allow-released]
                                 upload version folders to S3 (dry run unless --execute)
  pull     [PATH ...] [--check] [--verify]
                                 download S3-kept files that are missing or whose sha256 differs
                                 from the manifest (no credentials). Hashes of local files are
                                 cached in .git/raw-store-cache.json by size+mtime, so only new or
                                 touched files are re-hashed; --verify ignores the cache.

PATH can be digital-objects, a type, a name, or a version folder; default: digital-objects.
Versions whose folder name doesn't start with "v" (e.g. draft) are skipped.

Updating a version before its official release: edit raw/, run 'manifest', commit, then
'push'. Changed files are overwritten in S3 (the bucket keeps the previous copy for 90
days via versioning); --delete also removes S3 objects that are no longer in the
manifest. Once a version's metadata.yaml has a doi, its data files are treated as
released: overwriting or deleting them needs --allow-released (metadata.yaml and the
manifest can always be updated, e.g. to add the DOI).
"""
import argparse
import csv
import hashlib
import json
import mimetypes
import os
import re
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

BUCKET = "human-reference-atlas"
REGION = "us-east-2"
S3_PREFIX = "source/"
HTTPS_BASE = f"https://{BUCKET}.s3.{REGION}.amazonaws.com/{S3_PREFIX}"
DEFAULT_PROFILE = "hra-opendata"

MiB = 1024 * 1024
BINARY_LIMIT = 1 * MiB
TEXT_LIMIT = 10 * MiB
TEXT_EXTS = {"csv", "tsv", "yaml", "yml", "ttl", "json", "jsonld", "owl", "nt", "nq",
             "xml", "md", "txt", "obo", "rdf", "html"}

MANIFEST = "raw.manifest.csv"
GITIGNORE = ".gitignore"
SKIP_NAMES = {MANIFEST, GITIGNORE}
ALWAYS_UPDATABLE = {"metadata.yaml", MANIFEST}  # may change even after release (DOI, citation)
BLOCK_START = "# >>> raw-store: files kept in s3://human-reference-atlas/source (do not edit)"
BLOCK_END = "# <<< raw-store"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def is_text(path):
    return path.rsplit(".", 1)[-1].lower() in TEXT_EXTS if "." in os.path.basename(path) else False


def kept_in_s3(path, size):
    return size > (TEXT_LIMIT if is_text(path) else BINARY_LIMIT)


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(8 * MiB), b""):
            h.update(chunk)
    return h.hexdigest()


def human(n):
    for unit in ["B", "KiB", "MiB", "GiB"]:
        if n < 1024 or unit == "GiB":
            return f"{n:.1f} {unit}"
        n /= 1024


def find_versions(paths):
    """Yield version folders (digital-objects/<type>/<name>/<version>) that have raw/."""
    seen = set()
    for p in paths:
        p = os.path.normpath(p)
        parts = p.split(os.sep)
        if parts[0] != "digital-objects":
            sys.exit(f"error: {p} is not under digital-objects/ (run from the repo root)")
        depth = len(parts)
        if depth >= 4:
            candidates = [os.sep.join(parts[:4])]
        else:
            candidates = []
            for root, dirs, _ in os.walk(p):
                rparts = root.split(os.sep)
                if len(rparts) == 4:
                    candidates.append(root)
                    dirs[:] = []
                dirs.sort()
        for v in sorted(candidates):
            if v in seen or not os.path.basename(v).startswith("v"):
                continue
            if os.path.isdir(os.path.join(v, "raw")):
                seen.add(v)
                yield v


def raw_files(version):
    """Relative paths of files in version/raw (recursively), excluding managed files and .dvc."""
    raw = os.path.join(version, "raw")
    out = []
    for root, dirs, files in os.walk(raw):
        dirs.sort()
        for f in sorted(files):
            rel = os.path.relpath(os.path.join(root, f), raw)
            if rel in SKIP_NAMES or f.endswith(".dvc"):
                continue
            out.append(rel)
    return out


def read_manifest(version):
    path = os.path.join(version, "raw", MANIFEST)
    if not os.path.exists(path):
        return None
    rows = {}
    with open(path, newline="") as f:
        for vals in csv.DictReader(f):
            rows[vals["path"]] = {"size": int(vals["size"]), "sha256": vals["sha256"],
                                  "location": vals["location"]}
    return rows


def build_manifest(version, workers=8, cache=None):
    """Compute rows for every raw file (hashing in parallel; reusing cached hashes if given)."""
    raw = os.path.join(version, "raw")
    files = raw_files(version)
    sizes = {rel: os.path.getsize(os.path.join(raw, rel)) for rel in files}
    hash_one = cache.sha256 if cache else sha256_file
    with ThreadPoolExecutor(max_workers=workers) as pool:
        hashes = dict(zip(files, pool.map(lambda r: hash_one(os.path.join(raw, r)), files)))
    return {rel: {"size": sizes[rel], "sha256": hashes[rel],
                  "location": "s3" if kept_in_s3(rel, sizes[rel]) else "git"} for rel in files}


def write_manifest(version, rows):
    path = os.path.join(version, "raw", MANIFEST)
    with open(path, "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["path", "size", "sha256", "location"])
        for rel in sorted(rows):
            r = rows[rel]
            w.writerow([rel, r["size"], r["sha256"], r["location"]])


def write_gitignore(version, rows):
    """Replace the managed block in raw/.gitignore; drop DVC entries for files we now manage."""
    path = os.path.join(version, "raw", GITIGNORE)
    s3_files = sorted(rel for rel, r in rows.items() if r["location"] == "s3")
    managed = {"/" + rel for rel in s3_files}
    keep, inside = [], False
    if os.path.exists(path):
        for line in open(path).read().splitlines():
            if line == BLOCK_START:
                inside = True
            elif line == BLOCK_END:
                inside = False
            elif not inside and line.strip() not in managed:
                keep.append(line)
    while keep and not keep[-1].strip():
        keep.pop()
    lines = keep + ([""] if keep and s3_files else [])
    if s3_files:
        lines += [BLOCK_START] + sorted(managed) + [BLOCK_END]
    if lines:
        with open(path, "w") as f:
            f.write("\n".join(lines) + "\n")
    elif os.path.exists(path):
        os.remove(path)


def s3_key(version, rel):
    return f"{S3_PREFIX}{version}/raw/{rel}".replace(os.sep, "/")


def is_released(version):
    """A version counts as released once raw/metadata.yaml has a non-empty doi."""
    path = os.path.join(version, "raw", "metadata.yaml")
    if not os.path.exists(path):
        return False
    with open(path) as f:
        return any(re.match(r"doi:\s*['\"]?\S", line) for line in f)


class HashCache:
    """sha256 of local files keyed by path, trusted while size and mtime are unchanged; also the
    sha256 metadata of S3 objects keyed by "s3:<key>", trusted while the object's ETag is unchanged."""

    def __init__(self):
        git_dir = subprocess.run(["git", "rev-parse", "--git-dir"], capture_output=True,
                                 text=True).stdout.strip()
        self.path = os.path.join(git_dir, "raw-store-cache.json") if git_dir else None
        self.entries = {}
        if self.path and os.path.exists(self.path):
            try:
                with open(self.path) as f:
                    self.entries = json.load(f)
            except (OSError, ValueError):
                self.entries = {}

    def sha256(self, path, trust=True):
        st = os.stat(path)
        e = self.entries.get(path)
        if trust and e and e[0] == st.st_size and e[1] == st.st_mtime_ns:
            return e[2]
        sha = sha256_file(path)
        self.record(path, sha)
        return sha

    def record(self, path, sha):
        st = os.stat(path)
        self.entries[path] = [st.st_size, st.st_mtime_ns, sha]

    def save(self):
        if not self.path:
            return
        self.entries = {p: e for p, e in self.entries.items() if p.startswith("s3:") or os.path.exists(p)}
        tmp = self.path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.entries, f, separators=(",", ":"))
        os.replace(tmp, self.path)


class GitState:
    """Tracked and modified paths under some folders, from one git call each (not one per file)."""

    def __init__(self, paths):
        paths = paths or ["digital-objects"]
        self.tracked = set(subprocess.run(["git", "ls-files", "-z", "--", *paths], capture_output=True,
                                          text=True).stdout.split("\0"))
        out = subprocess.run(["git", "status", "--porcelain", "-z", "--untracked-files=all", "--", *paths],
                             capture_output=True, text=True).stdout
        self.dirty = {e[3:] for e in out.split("\0") if len(e) > 3}

    def clean(self, path):
        path = os.path.normpath(path)
        return path in self.tracked and path not in self.dirty


def git_clean(path):
    """True if path is tracked and has no uncommitted changes."""
    tracked = subprocess.run(["git", "ls-files", "--error-unmatch", path],
                             capture_output=True).returncode == 0
    dirty = subprocess.run(["git", "status", "--porcelain", "--", path],
                           capture_output=True, text=True).stdout.strip()
    return tracked and not dirty


# ---------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------
def cmd_status(args):
    tot = {"git": [0, 0], "s3": [0, 0]}
    for v in find_versions(args.paths):
        raw = os.path.join(v, "raw")
        for rel in raw_files(v):
            size = os.path.getsize(os.path.join(raw, rel))
            loc = "s3" if kept_in_s3(rel, size) else "git"
            tot[loc][0] += 1
            tot[loc][1] += size
            if loc == "s3" and args.verbose:
                print(f"s3   {human(size):>10}  {raw}/{rel}")
    for loc in ("git", "s3"):
        print(f"{loc}: {tot[loc][0]} files, {human(tot[loc][1])}", file=sys.stderr)


def cmd_manifest(args):
    n = 0
    cache = HashCache()
    for v in find_versions(args.paths):
        rows = build_manifest(v, args.workers, cache)
        write_manifest(v, rows)
        write_gitignore(v, rows)
        n += 1
        if args.verbose:
            s3n = sum(1 for r in rows.values() if r["location"] == "s3")
            print(f"{v}: {len(rows)} files ({s3n} in s3)")
    cache.save()
    print(f"Wrote manifests for {n} version folders.", file=sys.stderr)


def cmd_push(args):
    try:
        import boto3
    except ImportError:
        sys.exit("error: push needs boto3 (pip install --user boto3); pull does not")
    from boto3.s3.transfer import TransferConfig
    from botocore.config import Config

    s3 = boto3.Session(profile_name=args.profile).client(
        "s3", config=Config(region_name=REGION, max_pool_connections=args.workers * 2,
                            retries={"max_attempts": 10, "mode": "adaptive"}))
    xfer = TransferConfig(multipart_threshold=64 * MiB, multipart_chunksize=64 * MiB)

    plan, deletes, orphans, errors = [], [], [], []
    cache = HashCache()
    versions = list(find_versions(args.paths))

    # One listing of everything under the versions' common prefix, instead of one per version.
    remote_all = {}
    if versions:
        prefix = f"{S3_PREFIX}{os.path.commonpath(versions)}/".replace(os.sep, "/")
        for page in s3.get_paginator("list_objects_v2").paginate(Bucket=BUCKET, Prefix=prefix):
            for o in page.get("Contents", []):
                remote_all[o["Key"]] = o

    git = GitState(args.paths)
    by_version = {}
    for k in remote_all:
        by_version.setdefault(k.split("/raw/", 1)[0] + "/raw/", set()).add(k)

    to_check = []  # (version, rel, local, key, sha, guard): in S3 already; compare sha256 below
    for v in versions:
        rows = build_manifest(v, args.workers, cache)
        existing = read_manifest(v)
        has_manifest = existing is not None
        if existing != rows:
            errors.append(f"{v}: raw.manifest.csv is missing or out of date; run 'manifest' and commit it first")
        elif not git.clean(os.path.join(v, "raw", MANIFEST)):
            errors.append(f"{v}: commit raw.manifest.csv before pushing")
        guard = is_released(v) and not args.allow_released
        vprefix = s3_key(v, "")
        remote = by_version.get(vprefix, set())
        files = list(rows) + ([MANIFEST] if has_manifest else [])
        for rel in files:
            key = s3_key(v, rel)
            local = os.path.join(v, "raw", rel)
            sha = rows[rel]["sha256"] if rel in rows else sha256_file(local)
            if key not in remote:
                plan.append((local, key, sha, "new"))
            else:
                to_check.append((v, rel, local, key, sha, guard))
        expected = {s3_key(v, rel) for rel in files}
        for key in sorted(remote - expected):
            if not args.delete:
                orphans.append(key)
            elif guard:
                errors.append(f"{key}: not in the manifest, and {v} is released (has a doi); "
                              f"pass --allow-released to delete it")
            else:
                deletes.append(key)
    cache.save()

    # Compare the sha256 stored with each S3 object. It is cached locally by the object's ETag
    # (from the listing above), so only new or changed objects need a HEAD request.
    def remote_sha(item):
        key = item[3]
        etag = remote_all[key]["ETag"]
        hit = cache.entries.get("s3:" + key)
        if hit and hit[0] == etag:
            return hit[1]
        sha = s3.head_object(Bucket=BUCKET, Key=key).get("Metadata", {}).get("sha256")
        cache.entries["s3:" + key] = [etag, sha]
        return sha
    with ThreadPoolExecutor(max_workers=args.workers * 2) as pool:
        for (v, rel, local, key, sha, guard), rsha in zip(to_check, pool.map(remote_sha, to_check)):
            if rsha == sha:
                continue  # already up to date
            if guard and rel not in ALWAYS_UPDATABLE:
                errors.append(f"{key}: differs from S3, and {v} is released (has a doi); "
                              f"pass --allow-released to overwrite it")
            plan.append((local, key, sha, "update"))
    cache.save()

    # Upload data files before manifests so a manifest never points at missing files,
    # and delete only after the new manifests are up.
    plan.sort(key=lambda t: t[1].endswith("/" + MANIFEST))

    for e in errors:
        print(f"ERROR {e}", file=sys.stderr)
    for key in orphans[:args.show]:
        print(f"WARNING s3://{BUCKET}/{key} is not in the manifest (pass --delete to remove it)",
              file=sys.stderr)
    if len(orphans) > args.show:
        print(f"WARNING ... and {len(orphans) - args.show} more objects not in a manifest", file=sys.stderr)
    total = sum(os.path.getsize(t[0]) for t in plan)
    print(f"{len(plan)} files to upload ({human(total)}): "
          f"{sum(1 for t in plan if t[3] == 'new')} new, {sum(1 for t in plan if t[3] == 'update')} updates; "
          f"{len(deletes)} to delete", file=sys.stderr)
    if not args.execute:
        for local, key, _, kind in plan[:args.show]:
            print(f"  would upload ({kind}) {local} -> s3://{BUCKET}/{key}")
        if len(plan) > args.show:
            print(f"  ... and {len(plan) - args.show} more")
        for key in deletes[:args.show]:
            print(f"  would delete s3://{BUCKET}/{key}")
        if len(deletes) > args.show:
            print(f"  ... and {len(deletes) - args.show} more deletions")
        print("Dry run only. Re-run with --execute to upload.", file=sys.stderr)
        sys.exit(1 if errors else 0)
    if errors:
        sys.exit("Refusing to upload while there are errors.")

    def upload(t):
        local, key, sha, _ = t
        ctype = mimetypes.guess_type(local)[0] or "application/octet-stream"
        s3.upload_file(local, BUCKET, key, Config=xfer,
                       ExtraArgs={"Metadata": {"sha256": sha}, "ContentType": ctype})

    data = [t for t in plan if not t[1].endswith("/" + MANIFEST)]
    manifests = [t for t in plan if t[1].endswith("/" + MANIFEST)]
    failed = 0
    for batch in (data, manifests):
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            for fut, t in [(pool.submit(upload, t), t) for t in batch]:
                try:
                    fut.result()
                except Exception as e:
                    failed += 1
                    print(f"FAILED {t[1]}: {e!r}", file=sys.stderr)
        if failed:
            sys.exit(f"{failed} uploads failed; manifests not uploaded, nothing deleted. Re-run to retry.")
    for i in range(0, len(deletes), 1000):
        resp = s3.delete_objects(Bucket=BUCKET, Delete={
            "Objects": [{"Key": k} for k in deletes[i:i + 1000]], "Quiet": True})
        for err in resp.get("Errors", []):
            failed += 1
            print(f"FAILED delete {err['Key']}: {err.get('Code')} {err.get('Message')}", file=sys.stderr)
    print(f"Uploaded {len(plan)} files; deleted {len(deletes) - failed} objects.", file=sys.stderr)
    if failed:
        sys.exit(1)


def cmd_pull(args):
    cache = HashCache()
    candidates, todo, bad = [], [], 0
    for v in find_versions(args.paths):
        rows = read_manifest(v)
        if rows is None:
            continue
        for rel, r in rows.items():
            if r["location"] != "s3":
                continue
            local = os.path.join(v, "raw", rel)
            if os.path.exists(local) and os.path.getsize(local) == r["size"]:
                candidates.append((v, rel, r, local))  # right size: compare hashes below
            else:
                todo.append((v, rel, r))
    # Same size as the manifest says: check the hash (cached unless the file was touched).
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        shas = pool.map(lambda c: cache.sha256(c[3], trust=not args.verify), candidates)
        for (v, rel, r, _), sha in zip(candidates, shas):
            if sha != r["sha256"]:
                todo.append((v, rel, r))
    cache.save()
    total = sum(r["size"] for _, _, r in todo)
    print(f"{len(todo)} files missing or changed ({human(total)}).", file=sys.stderr)
    if args.check:
        for v, rel, _ in todo:
            print(f"  {v}/raw/{rel}")
        sys.exit(1 if todo else 0)

    def fetch(item):
        v, rel, r = item
        local = os.path.join(v, "raw", rel)
        url = HTTPS_BASE + urllib.parse.quote(f"{v}/raw/{rel}".replace(os.sep, "/"))
        os.makedirs(os.path.dirname(local), exist_ok=True)
        h = hashlib.sha256()
        fd, tmp = tempfile.mkstemp(dir=os.path.dirname(local), prefix=".raw-store.")
        try:
            with urllib.request.urlopen(url, timeout=120) as resp, os.fdopen(fd, "wb") as out:
                for chunk in iter(lambda: resp.read(8 * MiB), b""):
                    h.update(chunk)
                    out.write(chunk)
            if h.hexdigest() != r["sha256"]:
                raise ValueError(f"sha256 mismatch for {url}")
            os.replace(tmp, local)
            cache.record(local, r["sha256"])
        except BaseException:
            if os.path.exists(tmp):
                os.remove(tmp)
            raise

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(fetch, item): item for item in todo}
        for fut in as_completed(futures):
            try:
                fut.result()
            except Exception as e:
                bad += 1
                v, rel, _ = futures[fut]
                print(f"FAILED {v}/raw/{rel}: {e}", file=sys.stderr)
    cache.save()
    print(f"Downloaded {len(todo) - bad} files; {bad} failed.", file=sys.stderr)
    sys.exit(1 if bad else 0)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("status", "manifest", "push", "pull"):
        p = sub.add_parser(name)
        p.add_argument("paths", nargs="*", default=["digital-objects"])
        p.add_argument("--workers", type=int, default=8)
        p.add_argument("-v", "--verbose", action="store_true")
        if name == "push":
            p.add_argument("--profile", default=DEFAULT_PROFILE)
            p.add_argument("--execute", action="store_true", help="actually upload")
            p.add_argument("--delete", action="store_true",
                           help="also delete S3 objects that are no longer in the manifest")
            p.add_argument("--allow-released", action="store_true",
                           help="allow overwriting/deleting data files of versions that have a doi")
            p.add_argument("--show", type=int, default=20, help="dry run: files to list")
        if name == "pull":
            p.add_argument("--check", action="store_true", help="only report what is missing")
            p.add_argument("--verify", action="store_true", help="also re-hash existing files")
    args = ap.parse_args()
    {"status": cmd_status, "manifest": cmd_manifest, "push": cmd_push, "pull": cmd_pull}[args.cmd](args)


if __name__ == "__main__":
    main()
