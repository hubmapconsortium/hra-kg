#!/bin/bash
source constants.sh
shopt -s extglob
set -ev

# Remove individuals from every hra-ols version's graph (not only the newest: a full rebuild redeploys them all)
for obj in `ls -d digital-objects/collection/hra-ols/v* | perl -pe 's/digital-objects\///g'`; do
  do-processor deploy --remove-individuals $obj
done
