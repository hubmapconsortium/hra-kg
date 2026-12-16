# Human Reference Atlas open data bucket

`s3://human-reference-atlas` (region `us-east-2`) is a public bucket, sponsored by the
[AWS Open Data Sponsorship Program](https://aws.amazon.com/opendata/). It holds the Human Reference
Atlas (HRA) Knowledge Graph: every released digital object, the release bundles, and the raw source
files they are built from. The same digital objects can be browsed at <https://lod.humanatlas.io>.

## Layout

| Prefix | Contents |
| --- | --- |
| `digital-objects/<type>/<name>/<version>/` | Built digital objects (ASCT+B tables, reference organs, 2D/3D FTUs, OMAPs, vocabularies, graphs, collections, …) in RDF, JSON and other formats. Keys match `https://cdn.humanatlas.io/digital-objects/`. Each object also has a `latest/` copy. |
| `digital-objects/catalog.*`, `digital-objects/metadata.*` | Catalog of all digital objects, and metadata for the whole set |
| `digital-objects/blazegraph.jnl` | Blazegraph journal of the full KG, ready to query |
| `releases/hra-kg/` | Full-KG archive per HRA release (`.tar.xz`) |
| `releases/asctb-json/` | All ASCT+B tables as one JSON file per release |
| `releases/glb-off/` | 3D reference organ models as GLB and OFF zips per release |
| `releases/ccf-ontology/` | CCF ontology releases |
| `releases/legacy/` | Release folders from before the KG (HRA v1.0–v2.x) |
| `data-products/` | Reports derived from the KG |
| `source/digital-objects/<type>/<name>/<version>/raw/` | The raw input files of each released version, exactly as built, with `raw.manifest.csv` (path, size, sha256) |

## Access

No AWS account is needed. Browse the bucket at
<https://human-reference-atlas.s3.us-east-2.amazonaws.com/index.html>.

```bash
# Browse and download with the AWS CLI
aws s3 ls --no-sign-request s3://human-reference-atlas/
aws s3 cp --no-sign-request s3://human-reference-atlas/releases/asctb-json/ . --recursive

# Or plain HTTPS
curl -O https://human-reference-atlas.s3.us-east-2.amazonaws.com/digital-objects/catalog.json
```

Downloading inside `us-east-2` (for example from an EC2 instance) is fastest. New objects are announced on
the SNS topic `human-reference-atlas-object_created` (us-east-2), which accepts SQS and Lambda
subscriptions.

Bucket versioning is on: when an object is replaced or deleted, the old copy stays available for 90 days
(`aws s3api list-object-versions --no-sign-request --bucket human-reference-atlas --prefix <key>`).

## License and citation

Unless an object's `metadata.yaml` says otherwise, data are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). A few objects from external sources (for
example some ontologies and Allen Institute models) carry their own license, given in their metadata.

Each released digital object has a DOI and a recommended citation in its metadata (`doi`, `citation`,
`citationOverall`). Please cite the objects you use.

## Maintaining the bucket

These files set up and fill the bucket:

| File | Purpose |
| --- | --- |
| `human-reference-atlas-bucket.yaml` | CloudFormation template: public read over HTTPS, request metrics, Intelligent-Tiering, versioning with 90-day expiry of old copies, CORS, the SNS topic, and a private access-log bucket with 30-day expiry. Based on the AWS Open Data template. |
| `hra-kg-uploader-policy.json` | IAM policy for the upload user: write to this bucket and read `cdn-humanatlas-io` for server-side copies. It has no `s3:DeleteObjectVersion`, so it can never remove data permanently. |
| `bucket-index.html` | The bucket's root `index.html`: a browsable listing built on [s3-bucket-listing](https://github.com/rufuspollock/s3-bucket-listing) (MIT), with its script inlined. Upload with `aws --profile hra-opendata s3 cp bucket-index.html s3://human-reference-atlas/index.html --content-type "text/html; charset=utf-8" --cache-control max-age=300`. |
| `copy-to-open-data.py` | Server-side copy from `cdn-humanatlas-io` (`SRC[=DST]` prefixes, `--exclude REGEX`). Dry run unless `--execute`. Reruns skip objects already copied. |
| `../src/raw-store.py` | Keeps large raw files (binary > 1 MiB, text > 10 MiB) in `source/` instead of git: `manifest`, `push`, `pull`. |

Uploads use a local AWS profile, `hra-opendata`, holding the upload user's access key. Never commit that key
or give it to CI.

### Releasing to the bucket

Set `OPEN_DATA_BUCKET="s3://human-reference-atlas"` (and optionally `OPEN_DATA_PROFILE`) in `env.sh`; when it is
unset, the steps below skip the bucket. For each HRA release:

1. After `do-processor bump-draft` creates a new version, write its manifest and commit it:
   `jobs/push-large-files.sh digital-objects/<type>/<name>/<version>`, then `git add` + `git commit`.
2. `scripts/81-deploy-open-data.sh` runs after `scripts/80-deploy.sh` (in `run.sh` and
   `jobs/build-test-release-fast.sh`). It syncs `dist/` to `digital-objects/` with `--delete` (mirroring the
   CDN) and then pushes the raw sources of all released versions to `source/`. The push stops if a version's
   manifest is missing, stale or uncommitted.
3. `jobs/build-mirror-data.sh` uploads the full-KG archive to `releases/hra-kg/`, and `jobs/gen-asctb-json.sh`
   uploads the ASCT+B JSON files to `releases/asctb-json/`, as well as to the CDN.
4. The GLB/OFF zips are built outside this repo. Copy a new one from the CDN with
   `aws/copy-to-open-data.py hra-glb-off-releases/=releases/glb-off/ --execute`.

### Removing a file uploaded by mistake

Because versioning is on and the bucket is public, deleting an object only hides it: earlier versions stay
public for up to 90 days. To remove a file at once, an admin of the bucket's AWS account deletes every
version of it:

```bash
KEY=path/to/file
aws s3api list-object-versions --bucket human-reference-atlas --prefix "$KEY" \
  --query '[Versions[?Key==`'"$KEY"'`].VersionId, DeleteMarkers[?Key==`'"$KEY"'`].VersionId][]' \
  --output text |
  tr '\t' '\n' | grep -v None | while read -r V; do
    aws s3api delete-object --bucket human-reference-atlas --key "$KEY" --version-id "$V"
  done
```
