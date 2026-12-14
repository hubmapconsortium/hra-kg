#!/bin/bash
# Pull the draft OMAP tables from Google Sheets and record every change in scratch/change-logs/omap-v2.6/change-log.csv
# Usage: jobs/pull-omap-drafts.sh [--dry-run]
source constants.sh
set -e

node ./src/pull-omap-drafts.js "$@"
