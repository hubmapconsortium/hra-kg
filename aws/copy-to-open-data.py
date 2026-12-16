#!/usr/bin/env python3
"""Server-side copy from s3://cdn-humanatlas-io to s3://human-reference-atlas.

The source profile (default) only LISTS the source bucket, which is not publicly
listable. The destination profile (hra-opendata) performs every CopyObject: it can
read source objects because cdn-humanatlas-io allows public s3:GetObject and its
IAM policy grants s3:GetObject on cdn-humanatlas-io/*.

Dry run by default; pass --execute to copy. Objects already present in the
destination with the same size are skipped (so reruns resume), unless --overwrite.

Usage:
  copy-to-open-data.py SRC[=DST] [SRC[=DST] ...] [--exclude REGEX] [--execute]
  e.g. copy-to-open-data.py digital-objects/ hra-kg-releases/=releases/hra-kg/
  SRC prefix is replaced by DST in destination keys (default: same key).
"""
import argparse
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import boto3
from boto3.s3.transfer import TransferConfig
from botocore.config import Config

SRC_BUCKET = "cdn-humanatlas-io"
DST_BUCKET = "human-reference-atlas"
SINGLE_COPY_LIMIT = 5 * 1024**3  # CopyObject max; larger objects use multipart copy
HEADER_FIELDS = ["ContentType", "ContentEncoding", "ContentLanguage",
                 "ContentDisposition", "CacheControl", "Metadata"]


def list_objects(client, bucket, prefix):
    out = {}
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix):
        for o in page.get("Contents", []):
            if not o["Key"].endswith("/"):  # skip zero-byte "folder" markers
                out[o["Key"]] = o["Size"]
    return out


def human(n):
    for unit in ["B", "KiB", "MiB", "GiB", "TiB"]:
        if n < 1024 or unit == "TiB":
            return f"{n:.1f} {unit}"
        n /= 1024


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mappings", nargs="+", help="SRC[=DST] prefixes, e.g. hra-kg-releases/=releases/hra-kg/")
    ap.add_argument("--exclude", action="append", default=[], help="regex on source key; repeatable")
    ap.add_argument("--src-profile", default="default")
    ap.add_argument("--dst-profile", default="hra-opendata")
    ap.add_argument("--workers", type=int, default=32)
    ap.add_argument("--overwrite", action="store_true", help="copy even if destination has same-size object")
    ap.add_argument("--execute", action="store_true", help="actually copy (default is a dry run)")
    args = ap.parse_intermixed_args()

    cfg = Config(region_name="us-east-2", max_pool_connections=args.workers * 2,
                 retries={"max_attempts": 10, "mode": "adaptive"})
    src = boto3.Session(profile_name=args.src_profile).client("s3", config=cfg)
    dst = boto3.Session(profile_name=args.dst_profile).client("s3", config=cfg)

    todo, skipped, skipped_bytes = [], 0, 0
    excludes = [re.compile(x) for x in args.exclude]
    excluded = 0
    for m in args.mappings:
        prefix, _, dprefix = m.partition("=")
        dprefix = dprefix or prefix
        src_objs = list_objects(src, SRC_BUCKET, prefix)
        dst_objs = list_objects(dst, DST_BUCKET, dprefix)
        for key, size in sorted(src_objs.items()):
            if any(x.search(key) for x in excludes):
                excluded += 1
                continue
            dkey = dprefix + key[len(prefix):]
            if not args.overwrite and dst_objs.get(dkey) == size:
                skipped += 1
                skipped_bytes += size
            else:
                todo.append((key, dkey, size))
        print(f"{prefix} -> {dprefix}: {len(src_objs)} source objects", file=sys.stderr)

    total = sum(s for _, _, s in todo)
    large = [t for t in todo if t[2] > SINGLE_COPY_LIMIT]
    print(f"To copy: {len(todo)} objects, {human(total)} ({len(large)} over 5 GiB, multipart). "
          f"Already present (skipped): {skipped} objects, {human(skipped_bytes)}. Excluded: {excluded}.", file=sys.stderr)

    if not args.execute:
        for key, dkey, size in todo[:20]:
            print(f"  would copy s3://{SRC_BUCKET}/{key} -> s3://{DST_BUCKET}/{dkey} ({human(size)})")
        if len(todo) > 20:
            print(f"  ... and {len(todo) - 20} more")
        print("Dry run only. Re-run with --execute to copy.", file=sys.stderr)
        return

    big_cfg = TransferConfig(multipart_threshold=SINGLE_COPY_LIMIT, multipart_chunksize=1024**3,
                             max_concurrency=10)
    lock, done, done_bytes, failures, t0 = threading.Lock(), 0, 0, [], time.time()

    def copy_one(key, dkey, size):
        source = {"Bucket": SRC_BUCKET, "Key": key}
        if size <= SINGLE_COPY_LIMIT:
            # MetadataDirective defaults to COPY: content-type, encoding, metadata preserved.
            dst.copy_object(Bucket=DST_BUCKET, Key=dkey, CopySource=source)
        else:
            head = dst.head_object(Bucket=SRC_BUCKET, Key=key)
            extra = {f: head[f] for f in HEADER_FIELDS if head.get(f)}
            dst.copy(source, DST_BUCKET, dkey, ExtraArgs=extra, Config=big_cfg)

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(copy_one, *t): t for t in todo}
        for fut in as_completed(futures):
            key, dkey, size = futures[fut]
            with lock:
                try:
                    fut.result()
                    done += 1
                    done_bytes += size
                except Exception as e:  # keep going; report at the end
                    failures.append((key, repr(e)))
                n = done + len(failures)
                if n % 500 == 0 or n == len(todo):
                    rate = done_bytes / max(time.time() - t0, 1e-6)
                    print(f"  {n}/{len(todo)} objects, {human(done_bytes)}/{human(total)} "
                          f"({human(rate)}/s), {len(failures)} failed", file=sys.stderr)

    for key, err in failures[:50]:
        print(f"FAILED {key}: {err}", file=sys.stderr)
    print(f"Copied {done} objects ({human(done_bytes)}) in {time.time() - t0:.0f}s; "
          f"{len(failures)} failed.", file=sys.stderr)
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
