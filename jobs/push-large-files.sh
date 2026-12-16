#!/bin/bash
# Upload large raw files of released versions to s3://human-reference-atlas/source.
# Usage: jobs/push-large-files.sh [digital-objects/<type>/<name>/<version> ...] [--execute] [push options]
# Needs the hra-opendata AWS profile. Without --execute this is a dry run.
cd "$(dirname "$0")/.."  # repo root (constants.sh is not sourced: its venv lacks boto3)
set -e

PATHS=()
OPTS=()
for a in "$@"; do
  case "$a" in
    -*) OPTS+=("$a") ;;
    *) PATHS+=("$a") ;;
  esac
done

# 1. Update manifests and the managed .gitignore blocks.
python3 src/raw-store.py manifest "${PATHS[@]}"

# 2. They must be committed before pushing, so git records what is in S3.
if [ -n "$(git status --porcelain -- "${PATHS[@]:-digital-objects}" | grep -E 'raw\.manifest\.csv|raw/\.gitignore')" ]; then
  echo "Manifests or .gitignore changed. Commit them, then re-run this script:"
  git status --short -- "${PATHS[@]:-digital-objects}" | grep -E 'raw\.manifest\.csv|raw/\.gitignore'
  exit 1
fi

# 3. Upload (dry run unless --execute is given).
python3 src/raw-store.py push "${PATHS[@]}" "${OPTS[@]}"
