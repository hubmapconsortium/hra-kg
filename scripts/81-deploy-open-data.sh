#!/bin/bash
# Deploy a release to the AWS Open Data bucket (s3://human-reference-atlas):
#   1. built digital objects in dist/         -> digital-objects/ (same keys as the CDN)
#   2. raw sources of every released version -> source/digital-objects/ (src/raw-store.py push;
#      it always targets s3://human-reference-atlas)
# Runs only when OPEN_DATA_BUCKET is set (e.g. in env.sh), like 80-deploy.sh with CDN_S3_BUCKET.
# Uses the AWS profile OPEN_DATA_PROFILE (default: hra-opendata).
#
# constants.sh is not sourced: the do-processor venv it activates has no boto3.
cd "$(dirname "$0")/.."
if [ -e "env.sh" ]; then
  source env.sh
fi
set -ev

if [ "${OPEN_DATA_BUCKET}" == "" ]; then
  echo "OPEN_DATA_BUCKET is not set; skipping the open data deploy."
  exit 0
fi
PROFILE=${OPEN_DATA_PROFILE:-hra-opendata}

# 1. Built digital objects. --delete mirrors dist/ like 80-deploy.sh does for the CDN; the
#    bucket keeps deleted or replaced files as old versions for 90 days.
aws --profile $PROFILE s3 sync --delete ./dist/ ${OPEN_DATA_BUCKET}/digital-objects/

# 2. Raw sources. Fails if any version's raw.manifest.csv is missing, stale or uncommitted:
#    run jobs/push-large-files.sh for new versions and commit their manifests first.
python3 src/raw-store.py push --profile $PROFILE --workers 16 --execute
