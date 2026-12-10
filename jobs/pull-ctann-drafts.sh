#!/bin/bash
# Pull the draft cell type annotation (ctann) crosswalks from Google Sheets into
# digital-objects/ctann/<folder>/<version>/raw/<folder>-crosswalk.csv
#
# Usage: jobs/pull-ctann-drafts.sh [--dry-run] [folder ...]
#
# The index sheet lists one sheet per crosswalk (folder, filename, file_id). The version comes from the
# filename, e.g. `azimuth_v1.5_DRAFT` -> digital-objects/ctann/azimuth/v1.5.
#
# - New versions: the sheet is written as-is (LF line endings, trailing newline). Its metadata.yaml must be
#   created by hand (copy the previous version's, drop the release-specific hubmapId/doi/citation).
# - Existing versions: the metadata block above the table (title, people, DOI, date, version) is kept from the
#   repo copy, since DOIs and dates are filled in here, not in the sheets. Only the table is replaced.
# - Sheets that aren't shared publicly (Google returns HTML) and sheets without an `Organ_Level,...` table
#   header are skipped with a warning.
set -e

INDEX_SHEET_ID=1W2n4XtAClpr0hrpMMKHT15gqGJzX5nsmqtN1rfw6W90
CTANN_HOME=./digital-objects/ctann

DRY_RUN=
ONLY=()
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -*) echo "Unknown option $arg" >&2; exit 1 ;;
    *) ONLY+=("$arg") ;;
  esac
done

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

sheet_csv() {
  curl -sfL --retry 3 "https://docs.google.com/spreadsheets/d/$1/export?format=csv"  # first tab; not every sheet has a gid=0 tab
}

# Normalize: strip BOM and CR, ensure a trailing newline
normalize() {
  sed -e '1s/^\xEF\xBB\xBF//' -e 's/\r$//' "$1"
  [ -n "$(tail -c1 "$1")" ] && echo
  true
}

sheet_csv $INDEX_SHEET_ID | tr -d '\r' > "$TMP/index.csv"
echo >> "$TMP/index.csv"

tail -n +2 "$TMP/index.csv" | while IFS=, read -r folder filename file_id; do
  [ -z "$file_id" ] && continue
  if [ ${#ONLY[@]} -gt 0 ] && [[ ! " ${ONLY[*]} " =~ " $folder " ]]; then
    continue
  fi
  version=$(echo "$filename" | grep -oE '_v[0-9]+(\.[0-9]+)*' | head -1 | cut -c2-)
  if [ -z "$version" ]; then
    echo "SKIP  $folder: no version in filename '$filename'"
    continue
  fi
  dir="$CTANN_HOME/$folder/$version/raw"
  target="$dir/$folder-crosswalk.csv"

  if ! sheet_csv "$file_id" > "$TMP/raw.csv" || grep -qiE '^\s*<(!doctype|html)' "$TMP/raw.csv"; then
    echo "SKIP  $folder $version: could not download sheet $file_id (is it shared publicly?)"
    continue
  fi
  normalize "$TMP/raw.csv" > "$TMP/sheet.csv"

  header_line=$(grep -n '^Organ_Level,' "$TMP/sheet.csv" | head -1 | cut -d: -f1)
  if [ -z "$header_line" ]; then
    echo "SKIP  $folder $version: no 'Organ_Level,...' table header in sheet (not a ctann crosswalk?)"
    continue
  fi
  rows=$(tail -n +$((header_line + 1)) "$TMP/sheet.csv" | grep -cv '^[,[:space:]]*$' || true)

  if [ -f "$target" ]; then
    repo_header_line=$(grep -n '^Organ_Level,' "$target" | head -1 | cut -d: -f1)
    { head -n $((repo_header_line - 1)) "$target"; tail -n +$header_line "$TMP/sheet.csv"; } > "$TMP/out.csv"
    if cmp -s "$TMP/out.csv" "$target"; then
      echo "SAME  $folder $version ($rows rows)"
      continue
    fi
    changed=$(diff <(tail -n +$repo_header_line "$target") <(tail -n +$header_line "$TMP/sheet.csv") | grep -c '^[<>]' || true)
    echo "UPDATE $folder $version ($rows rows, $changed changed lines in table)"
  else
    cp "$TMP/sheet.csv" "$TMP/out.csv"
    echo "NEW   $folder $version ($rows rows)"
    [ -f "$dir/metadata.yaml" ] || echo "      NOTE: $dir/metadata.yaml needs to be created"
  fi

  if [ -z "$DRY_RUN" ]; then
    mkdir -p "$dir"
    cp "$TMP/out.csv" "$target"
  fi
done
