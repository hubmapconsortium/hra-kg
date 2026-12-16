# Human Reference Atlas Knowledge Graph (HRA-KG)

This repository houses the digital objects that are built and used in the HRA-KG. The fully processed digital objects are hosted at <https://lod.humanatlas.io>.

All code is MIT Licensed. All data is CC-BY 4.0 Licensed.

## Large raw files

Large files in released versions' `digital-objects/<type>/<name>/<version>/raw/` folders (binary files over
1 MiB, text files over 10 MiB) are not stored in git. They live in the public AWS Open Data bucket at
`s3://human-reference-atlas/source/` (see [aws/README.md](aws/README.md)). Each version's
`raw/raw.manifest.csv` lists every raw file with its size, sha256, and whether it is kept in `git` or `s3`.
The S3-only files are listed in a managed block of that folder's `raw/.gitignore`.

After cloning, download them (no AWS account needed):

```bash
./scripts/05-pull-large-files.sh                    # everything
./scripts/05-pull-large-files.sh digital-objects/ref-organ   # one type, name or version
```

To add or update a version's large files (needs the `hra-opendata` AWS profile and `boto3`):

```bash
./jobs/push-large-files.sh digital-objects/<type>/<name>/<version>             # writes the manifest
git add digital-objects/<type>/<name>/<version>/raw && git commit -m "..."     # commit it
./jobs/push-large-files.sh digital-objects/<type>/<name>/<version>             # dry run
./jobs/push-large-files.sh digital-objects/<type>/<name>/<version> --execute   # upload
```

Changed files are overwritten in S3 and `--delete` removes files dropped from a version. Versions with a DOI
need `--allow-released` for either. See `python3 src/raw-store.py --help`. Older commits still use DVC
(`dvc pull`, remote `s3://cdn-humanatlas-io/dvc/hra-kg`).
