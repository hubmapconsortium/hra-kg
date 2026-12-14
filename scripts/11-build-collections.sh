#!/bin/bash
source constants.sh
shopt -s extglob
set -ev

BUILD_OPTS=""
CLEAN_DOs="--clean"
PROCESSOR_OPTS="--exclude-bad-values"
SKIP_BUILT_DOs="true"

echo "Building Collections..."
echo

rm -f jobs.txt
queue_job() {
  echo "$1" >> jobs.txt
}
# Optional per-job logs: set BUILD_LOG_DIR to write each job's output to its own file
job_log() {
  if [ -n "${BUILD_LOG_DIR}" ]; then
    mkdir -p "${BUILD_LOG_DIR}"
    echo " >> ${BUILD_LOG_DIR}/$(echo "$1" | tr '/' '_').$2.log 2>&1"
  fi
}
wait_for_empty_queue() {
  if [ -e jobs.txt ]; then
    node ./src/parallel-jobs.js jobs.txt
    rm -f jobs.txt
  fi
}

# Normalize
for obj in $(do-processor list | grep '^collection' | shuf); do
  if [ "${SKIP_BUILT_DOs}" = "false" ] || [ ! -e dist/${obj}/graph.ttl ] || [ ! -e digital-objects/${obj}/enriched/enriched.ttl ]; then
    mkdir -p dist/${obj}
    queue_job "./src/run-do-processor.sh $PROCESSOR_OPTS normalize $BUILD_OPTS $obj$(job_log $obj normalize)"
  fi
done
wait_for_empty_queue
sleep 2

# Enrich
for obj in $(do-processor list | grep '^collection' | shuf); do
  if [ "${SKIP_BUILT_DOs}" = "false" ] || [ ! -e dist/${obj}/graph.ttl ] || [ ! -e digital-objects/${obj}/enriched/enriched.ttl ]; then
    queue_job "./src/run-do-processor.sh $PROCESSOR_OPTS enrich $BUILD_OPTS $obj$(job_log $obj enrich)"
  fi
done
wait_for_empty_queue
sleep 2

# Deploy
for obj in $(do-processor list | grep '^collection' | shuf); do
  if [ "${SKIP_BUILT_DOs}" = "false" ] || [ ! -e dist/${obj}/graph.ttl ] || [ ! -e digital-objects/${obj}/enriched/enriched.ttl ]; then
    queue_job "./src/run-do-processor.sh $PROCESSOR_OPTS deploy $BUILD_OPTS $obj$(job_log $obj deploy)"
  fi
done
wait_for_empty_queue
