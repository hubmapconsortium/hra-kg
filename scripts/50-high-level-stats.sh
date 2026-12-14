#!/bin/bash
source constants.sh
shopt -s extglob
set -ev

# Compute dist/high-level-stats.csv (nodes, edges and size of the HRA KG) on the cluster.
# Same definitions as jobs/get-kg-stats.sh, which does this one file at a time (~15-20 h):
#   nodes = distinct IRI nodes over all dist/**/*.nt (src/nodes.rq on each file)
#   edges = total lines of all dist/**/*.nt
#   size  = du of dist in MB
# Each .nt file is one src/parallel-jobs.js job (src/high-level-stats-job.sh), largest first.

WORK=${HIGH_LEVEL_STATS_DIR:-scratch/high-level-stats}
# Jobs are light on CPU, so run more per host than the build scripts do
export MAX_PROCESSES=${HIGH_LEVEL_STATS_MAX_PROCESSES:-8}

rm -rf $WORK
mkdir -p $WORK/nodes

find dist -name "*.nt" -printf '%s\t%p\n' | sort -rn | cut -f2 > $WORK/nt-files.txt

# Job ids are line numbers in nt-files.txt; only queue files without a .done marker
queue_jobs() {
  awk -v work=$WORK '{ if (system("test -e " work "/nodes/" NR ".done")) print "./src/high-level-stats-job.sh " work " " $0 " " NR }' \
    $WORK/nt-files.txt > $WORK/jobs.txt
}

# Second pass retries failures (e.g. ssh "kex_exchange_identification" refusals when many jobs start at once)
for PASS in 1 2; do
  queue_jobs
  if [ -s $WORK/jobs.txt ]; then
    node ./src/parallel-jobs.js $WORK/jobs.txt
  fi
done

queue_jobs
if [ -s $WORK/jobs.txt ]; then
  echo "$(wc -l < $WORK/jobs.txt) .nt files failed; see $WORK/logs. Exiting..."
  exit -1
fi

NODES=`cat $WORK/nodes/*.tsv | sort -u -S 50% -T $WORK | wc -l`
echo nodes $NODES

EDGES=`cat $WORK/nt-files.txt | xargs cat | wc -l`
echo edges $EDGES

SIZE=`du -s -BM dist | perl -pe 's/[^0-9]+//g'`
echo size $SIZE MB

echo "label,count,unit" > dist/high-level-stats.csv
echo "Nodes in the HRA Knowledge Graph,${NODES}," >> dist/high-level-stats.csv
echo "Edges in the HRA Knowledge Graph,${EDGES}," >> dist/high-level-stats.csv
echo "Size of the HRA Knowledge Graph,${SIZE},MB" >> dist/high-level-stats.csv

rm -rf $WORK
