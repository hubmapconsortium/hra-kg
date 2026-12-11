#!/bin/bash
# One job of scripts/50-high-level-stats.sh: load one .nt file into its own blazegraph journal and write its
# distinct IRI nodes (src/nodes.rq, header removed) to <work dir>/nodes/<id>.tsv. Marks success with <id>.done.
# Usage (from the repo root, as a src/parallel-jobs.js job): src/high-level-stats-job.sh <work dir> <file.nt> <id>
source constants.sh >/dev/null 2>&1
export JAVA_OPTS="-Xmx${HIGH_LEVEL_STATS_JAVA_HEAP:-24g} -XX:+UseParallelGC -XX:TieredStopAtLevel=3 -XX:-UseCompressedOops"

WORK=$1
NT=$2
ID=$3
JNL=$WORK/jnl/$ID.jnl

mkdir -p $WORK/jnl $WORK/nodes $WORK/logs
rm -f $JNL $WORK/nodes/$ID.*

blazegraph-runner --journal=$JNL load $NT > $WORK/logs/$ID.log 2>&1 &&
  blazegraph-runner --journal=$JNL select src/nodes.rq $WORK/nodes/$ID.tmp >> $WORK/logs/$ID.log 2>&1 &&
  tail -n +2 $WORK/nodes/$ID.tmp > $WORK/nodes/$ID.tsv &&
  echo "$NT" > $WORK/nodes/$ID.done
RC=$?

rm -f $JNL $WORK/nodes/$ID.tmp
exit $RC
