#!/bin/bash
source constants.sh
shopt -s extglob
set -ev

BUILD_OPTS=""
CLEAN_DOs="--clean"
PROCESSOR_OPTS="--exclude-bad-values"
SKIP_BUILT_DOs="true"

echo "Building Digital Objects..."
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

# Queue the slowest types (vocab, graph, ds-graph) first so they don't form a long tail
list_dos() {
  do-processor list | grep -v '^collection' | shuf | awk '{ print ($0 ~ /^(vocab|graph|ds-graph)\//) ? "0\t" $0 : "1\t" $0 }' | sort -s -n -k1,1 | cut -f2
}
wait_for_empty_queue() {
  if [ -e jobs.txt ]; then
    node ./src/parallel-jobs.js jobs.txt
    rm -f jobs.txt
  fi
}

# Build unprocessed digital objects
for obj in $(list_dos); do
  if [ "${SKIP_BUILT_DOs}" = "false" ] || [ ! -e dist/${obj}/graph.ttl ] || [ ! -e digital-objects/${obj}/enriched/enriched.ttl ]; then
    mkdir -p dist/${obj}
    queue_job "./src/run-do-processor.sh $PROCESSOR_OPTS build $BUILD_OPTS $CLEAN_DOs $obj$(job_log $obj build)"
  fi
done

wait_for_empty_queue

# Run again on any that failed the first time
for obj in $(do-processor list | grep -v '^collection' | shuf); do
  if [ ! -e dist/${obj}/graph.ttl ] || [ ! -e digital-objects/${obj}/enriched/enriched.ttl ]; then
    mkdir -p dist/${obj}
    queue_job "./src/run-do-processor.sh $PROCESSOR_OPTS build $BUILD_OPTS $CLEAN_DOs $obj$(job_log $obj build)"
  fi
done

wait_for_empty_queue

# Run again on any that failed the second time
for obj in $(do-processor list | grep -v '^collection' | shuf); do
  if [ ! -e dist/${obj}/graph.ttl ] || [ ! -e digital-objects/${obj}/enriched/enriched.ttl ]; then
    mkdir -p dist/${obj}
    queue_job "./src/run-do-processor.sh $PROCESSOR_OPTS build $BUILD_OPTS $CLEAN_DOs $obj$(job_log $obj build)"
  fi
done

wait_for_empty_queue

# Fail if some digital objects didn't process
for obj in $(do-processor list | grep -v '^collection' | shuf); do
  if [ ! -e dist/${obj}/graph.ttl ] || [ ! -e digital-objects/${obj}/enriched/enriched.ttl ]; then
    echo "Some digital objects failed to process. Exiting..."
    exit -1
  fi
done
