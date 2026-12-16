#!/bin/bash
source constants.sh

VERSION=v2.6
PREV=v2.5
CLEAN="true"

COLL=collection/hra/$VERSION
PREV_COLL=collection/hra/$PREV
# Kept out of dist/ so it is not deployed to S3 (DataCite admin file only).
XMLS=scratch/doi-xmls
ZIP=scratch/hra-${VERSION}-doi-xmls.zip

yq -r '.["digital-objects"][]' digital-objects/$COLL/raw/digital-objects.yaml | sort > 1
yq -r '.["digital-objects"][]' digital-objects/$PREV_COLL/raw/digital-objects.yaml | sort > 2

export DOs=$(diff 1 2 --suppress-common-lines | grep "<" | perl -pe "s/\<\ //g")

mkdir -p $XMLS
rm -rf $XMLS/* $ZIP

for d in $DOs; do
  ID=$(yq -r '.hubmapId' digital-objects/$d/raw/metadata.yaml)
  if [ "$ID" == "null" ]; then
    echo $d needs a DOI.
  else
    if [ "$CLEAN" == "true" ]; then
      echo $d
      mkdir -p $DEPLOY_HOME/$d
      do-processor deploy-doi-xml $d
    fi
    cp $DEPLOY_HOME/$d/doi.xml $XMLS/${ID}.xml
  fi
done

zip -j $ZIP $XMLS/*.xml
rm -rf $XMLS 1 2
