#!/bin/bash
source constants.sh
set -ev

VERSION=v2.6
export COLLECTIONS=$(do-processor list | grep "^collection/hra/${VERSION}" | sort);
OUT=scratch/hra-asctb-json-releases

mkdir -p $OUT
rm -f $OUT/*

for COLL in $COLLECTIONS; do
  VERSION=$(echo $COLL | cut -d '/' -f 3);
  do-processor gen-asct-b-collection-json $COLL --output $OUT/hra-asctb-all.$VERSION.json
done

aws s3 sync ${OUT}/ s3://cdn-humanatlas-io/hra-asctb-json-releases/

if [ "${OPEN_DATA_BUCKET}" != "" ]; then
  aws --profile ${OPEN_DATA_PROFILE:-hra-opendata} s3 sync ${OUT}/ ${OPEN_DATA_BUCKET}/releases/asctb-json/
fi
