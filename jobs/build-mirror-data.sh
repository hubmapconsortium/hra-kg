#!/bin/bash
source constants.sh
shopt -s extglob
set -ev

VERSION=v2.6
DIR=dist
ARCHIVE=scratch/hra-kg.${VERSION}.tar.xz
mkdir -p scratch

COMPRESSOR='xz -T0 -9 -e --memlimit-compress=75%'

tar --transform="s/^${DIR}/hra-kg-${VERSION}/" -c -I "$COMPRESSOR" -f $ARCHIVE $DIR

aws s3 cp $ARCHIVE s3://cdn-humanatlas-io/hra-kg-releases/

if [ "${OPEN_DATA_BUCKET}" != "" ]; then
  aws --profile ${OPEN_DATA_PROFILE:-hra-opendata} s3 cp $ARCHIVE ${OPEN_DATA_BUCKET}/releases/hra-kg/
fi
