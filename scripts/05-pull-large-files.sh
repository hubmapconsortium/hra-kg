#!/bin/bash
source constants.sh
shopt -s extglob
set -ev

# Download large raw files (listed in each version's raw/raw.manifest.csv) from
# s3://human-reference-atlas/source over anonymous HTTPS. No credentials needed.
python3 src/raw-store.py pull "$@"
