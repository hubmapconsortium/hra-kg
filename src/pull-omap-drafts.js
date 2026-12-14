/**
 * Pull the draft OMAP tables from Google Sheets and keep a local log of every change made to them.
 *
 * Usage:
 *   node src/pull-omap-drafts.js [--dry-run]
 *
 * Options:
 *   --dry-run   Report what changed, but don't write any files
 *
 * Files (in scratch/change-logs/omap-v2.6):
 *   original/omap-<name>.csv    Each table as first received from the subject matter experts. Written once.
 *   snapshots/omap-<name>.csv   Each table as of the last pull. Replaced on every pull.
 *   change-log.csv              One row per changed cell, from every source. Rows are only ever added;
 *                               people fill in rule, changed_by, sme_status and sme_notes afterwards.
 *
 * How it works:
 *   1. Download the table listing (folder, filename, file_id, gid). A filename like
 *      `OMAP-39-large-intestine-ffpe__LargeIntestine_FFPE_Hickey_updated` gives the OMAP ID (OMAP-39) and the
 *      digital object name (39-large-intestine-ffpe).
 *   2. Download each table, and the listing's "Change Log" tab that the Apps Script
 *      (src/google-apps-script/omap-draft-fixes.gs) appends to.
 *   3. Copy Apps Script log rows that aren't in the local log yet (source `apps-script`).
 *   4. Compare each table against its snapshot, cell by cell. Changes the new Apps Script rows explain are
 *      accounted for; any other change is added to the local log as source `manual`, with changed_by
 *      `unknown`, to be attributed by hand.
 *   5. Report Apps Script rows that don't match what's in the table (logged, but the cell says otherwise).
 *   6. Save the new snapshots and the log.
 *
 * Changes made on purpose outside the Apps Script are attributed after the pull finds them: edit their rows in
 * change-log.csv (source `manual` for a person, `claude` for the assistant; set rule and changed_by).
 *
 * The papaparse library is borrowed from ../hra-do-processor (override with HRA_DO_PROCESSOR_HOME).
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

// ============================================================================
// Configuration
// ============================================================================

/** Google Sheet that lists every draft OMAP table, and holds the Apps Script's "Change Log" tab */
const INDEX_SHEET_ID = '1M2K3cgv4O0IaXjIPa8UaQ227n7VhAoovlEU2dOJB8nw';
const INDEX_GID = '0';
const SHEET_LOG_TAB = 'Change Log';

/** Where the local log and table copies live, relative to the repo root */
const LOG_HOME = './scratch/change-logs/omap-v2.6';

const LOG_COLUMNS = [
  'timestamp_utc',
  'source',
  'run',
  'stage',
  'table',
  'cell',
  'sheet_row',
  'column',
  'antibody',
  'rule',
  'old_value',
  'new_value',
  'changed_by',
  'sme_status',
  'sme_notes',
];

/** Download retries for temporary failures (network errors, timeouts, HTTP 429 and 5xx) */
const MAX_ATTEMPTS = 4;
const RETRY_BASE_DELAY_MS = 2000;
const DOWNLOAD_TIMEOUT_MS = 60000;

const USAGE = 'Usage: node src/pull-omap-drafts.js [--dry-run]';

// ============================================================================
// Dependencies (borrowed from hra-do-processor)
// ============================================================================

const PROCESSOR_HOME = path.resolve(process.env.HRA_DO_PROCESSOR_HOME || '../hra-do-processor');
if (!fs.existsSync(path.join(PROCESSOR_HOME, 'node_modules', 'papaparse'))) {
  console.error(
    `Could not find hra-do-processor dependencies in ${PROCESSOR_HOME}/node_modules.\n` +
      'Set HRA_DO_PROCESSOR_HOME or run `npm ci` in ../hra-do-processor.'
  );
  process.exit(2);
}
const require = createRequire(path.join(PROCESSOR_HOME, 'package.json'));
const Papa = require('papaparse');

// ============================================================================
// Google Sheets
// ============================================================================

const sheetCsvUrl = (id, gid) => `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
const sheetTabCsvUrl = (id, tab) =>
  `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(tab)}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Download a URL as text, retrying temporary failures. Google returns HTML for sheets that aren't shared. */
async function fetchText(url) {
  for (let attempt = 1; ; attempt++) {
    let retryable = true;
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (!res.ok) {
        retryable = res.status === 429 || res.status >= 500;
        throw new Error(`HTTP ${res.status} fetching ${url}`);
      }
      const text = await res.text();
      if (/^\s*<(!doctype|html)/i.test(text)) {
        retryable = false;
        throw new Error(`Got HTML instead of CSV (is the sheet shared publicly?) from ${url}`);
      }
      return text;
    } catch (error) {
      if (!retryable || attempt >= MAX_ATTEMPTS) {
        throw error;
      }
      const delay = RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
      console.error(`Retrying in ${delay / 1000}s (attempt ${attempt + 1}/${MAX_ATTEMPTS}): ${error.message}`);
      await sleep(delay);
    }
  }
}

/**
 * Download the listing and turn each row into an entry describing one table.
 *
 * Example: filename `OMAP-39-large-intestine-ffpe__LargeIntestine_FFPE_Hickey_updated` becomes
 * `{ omapId: 'OMAP-39', name: '39-large-intestine-ffpe', sheetName: 'LargeIntestine_FFPE_Hickey_updated', ... }`.
 */
async function fetchListing() {
  const csv = await fetchText(sheetCsvUrl(INDEX_SHEET_ID, INDEX_GID));
  const rows = Papa.parse(csv, { header: true, skipEmptyLines: 'greedy' }).data;
  return rows
    .filter((row) => row.filename && row.file_id)
    .map((row) => {
      const filename = row.filename.trim();
      const match = filename.match(/^OMAP-((\d+)-[a-z0-9-]+)__(.+)$/);
      if (!match) {
        throw new Error(`Listing filename '${filename}' is not like 'OMAP-39-large-intestine-ffpe__SheetName'`);
      }
      return {
        filename,
        fileId: row.file_id.trim(),
        gid: (row.gid || '0').trim(),
        omapId: `OMAP-${match[2]}`,
        name: match[1],
        sheetName: match[3],
      };
    });
}

/** Download the Apps Script's change log tab as objects keyed by its column names. [] if the tab isn't there. */
async function fetchSheetLog() {
  const csv = await fetchText(sheetTabCsvUrl(INDEX_SHEET_ID, SHEET_LOG_TAB));
  const rows = Papa.parse(csv, { header: true, skipEmptyLines: 'greedy' }).data;
  // An unknown tab name returns the first tab instead, so check this really is the log
  return rows.length > 0 && 'Run' in rows[0] && 'Old value' in rows[0] ? rows : [];
}

// ============================================================================
// Tables
// ============================================================================

/** Parse a table's CSV into rows of cells */
const parseTable = (csv) => Papa.parse(csv.replace(/^﻿/, '')).data;

/** Column number (0-based) to letters: 0 -> 'A', 26 -> 'AA' */
function columnLetter(col) {
  let letters = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

/** Non-empty cells of a table, keyed by A1 name: Map { 'B4' => '0000-...' } */
function cellMap(rows) {
  const cells = new Map();
  rows.forEach((row, r) =>
    row.forEach((value, c) => {
      if (value !== '') cells.set(`${columnLetter(c)}${r + 1}`, value);
    })
  );
  return cells;
}

/** Split 'AB12' into 0-based { row: 11, col: 27 } */
function parseCellName(name) {
  const [, letters, digits] = name.match(/^([A-Z]+)(\d+)$/);
  const col = [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return { row: Number(digits) - 1, col };
}

/** What a cell is, for the log: its column (or header block label) and, for antibody rows, its antibody */
function describeCell(rows, cellName) {
  const { row, col } = parseCellName(cellName);
  const headerRow = rows.findIndex((r) => String(r[0]).trim() === 'omap_id');
  if (row === 0) return { column: 'title', antibody: '' };
  if (headerRow === -1 || row < headerRow) return { column: String(rows[row]?.[0] || '').trim(), antibody: '' };

  const headers = rows[headerRow].map((h) => String(h).trim());
  const value = (name) => String(rows[row]?.[headers.indexOf(name)] || '').trim();
  const antibody = row > headerRow ? [value('target_symbol'), value('rrid')].filter((v) => v).join(' / ') : '';
  return { column: headers[col] || columnLetter(col), antibody };
}

// ============================================================================
// Change log
// ============================================================================

function readLocalLog(file) {
  if (!fs.existsSync(file)) return [];
  return Papa.parse(fs.readFileSync(file, 'utf8'), { header: true, skipEmptyLines: 'greedy' }).data;
}

function writeLocalLog(file, rows) {
  fs.writeFileSync(file, Papa.unparse(rows, { columns: LOG_COLUMNS, newline: '\n' }) + '\n');
}

/** True if an Apps Script log row's "Table" names this listing entry (under its current or an earlier filename) */
function isLogRowFor(entry, tableName) {
  return [entry.filename, `OMAP-${entry.name}`, entry.name, `OMAP_${entry.sheetName}`, entry.sheetName].includes(
    tableName.trim()
  );
}

/** The log writes "(blank)" for a cleared cell */
const logValue = (value) => (value === '(blank)' ? '' : value || '');

/** Turn an Apps Script log row into a local log row */
function fromSheetLogRow(entry, row) {
  return {
    timestamp_utc: row['Timestamp (UTC)'],
    source: 'apps-script',
    run: row['Run'],
    stage: row['Stage'],
    table: entry.name,
    cell: row['Cell'],
    sheet_row: row['Sheet row'],
    column: row['Column'],
    antibody: row['Antibody'],
    rule: row['Rule'],
    old_value: logValue(row['Old value']),
    new_value: logValue(row['New value']),
    changed_by: row['Changed by'],
    sme_status: row['SME status'],
    sme_notes: row['SME notes'],
  };
}

const logKey = (row) => [row.source, row.run, row.table, row.cell].join('|');

// ============================================================================
// Main
// ============================================================================

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help') || args.some((a) => a !== '--dry-run')) {
    console.log(USAGE);
    process.exit(args.includes('-h') || args.includes('--help') ? 0 : 2);
  }
  const dryRun = args.includes('--dry-run');

  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const pullRun = `pull-${now.replace(/[- :]/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2')}`;
  const logFile = path.join(LOG_HOME, 'change-log.csv');
  const log = readLocalLog(logFile);
  const known = new Set(log.map(logKey));

  const [listing, sheetLog] = await Promise.all([fetchListing(), fetchSheetLog()]);
  const summary = [];
  let problems = 0;

  for (const entry of listing) {
    const csv = await fetchText(sheetCsvUrl(entry.fileId, entry.gid));
    const table = parseTable(csv);
    const file = `omap-${entry.name}.csv`;
    const snapshotFile = path.join(LOG_HOME, 'snapshots', file);
    const originalFile = path.join(LOG_HOME, 'original', file);
    const isNew = !fs.existsSync(snapshotFile);

    // Apps Script rows we haven't seen yet; refresh the sign-off columns of the ones we have
    const scriptRows = sheetLog.filter((row) => isLogRowFor(entry, row['Table'])).map((row) => fromSheetLogRow(entry, row));
    const newScriptRows = scriptRows.filter((row) => !known.has(logKey(row)));
    for (const row of scriptRows.filter((r) => known.has(logKey(r)))) {
      const local = log.find((l) => logKey(l) === logKey(row));
      if (row.sme_status) local.sme_status = row.sme_status;
      if (row.sme_notes) local.sme_notes = row.sme_notes;
    }

    // Replay the new Apps Script rows on the snapshot; whatever still differs from the table was done by hand
    const before = isNew ? cellMap(table) : cellMap(parseTable(fs.readFileSync(snapshotFile, 'utf8')));
    const after = cellMap(table);
    const expected = new Map(before);
    const scriptCells = new Set();
    for (const row of newScriptRows) {
      expected.set(row.cell, row.new_value);
      scriptCells.add(row.cell);
    }

    const manualRows = [];
    const mismatches = [];
    for (const cell of new Set([...expected.keys(), ...after.keys()])) {
      const want = expected.get(cell) || '';
      const got = after.get(cell) || '';
      // The log export trims values, so compare logged cells trimmed
      if (scriptCells.has(cell) ? want.trim() === got.trim() : want === got) continue;
      if (scriptCells.has(cell)) {
        mismatches.push(`${cell}: the Apps Script logged '${want}' but the table has '${got}'`);
      }
      const { row } = parseCellName(cell);
      manualRows.push({
        timestamp_utc: now,
        source: 'manual',
        run: pullRun,
        stage: '',
        table: entry.name,
        cell,
        sheet_row: String(row + 1),
        ...describeCell(table, cell),
        rule: 'changed outside the Apps Script (found by pull)',
        old_value: want,
        new_value: got,
        changed_by: 'unknown',
        sme_status: '',
        sme_notes: '',
      });
    }
    manualRows.sort((a, b) => Number(a.sheet_row) - Number(b.sheet_row) || a.cell.localeCompare(b.cell));

    log.push(...newScriptRows, ...manualRows);
    [...newScriptRows, ...manualRows].forEach((row) => known.add(logKey(row)));
    problems += mismatches.length;

    if (!dryRun) {
      fs.mkdirSync(path.dirname(snapshotFile), { recursive: true });
      fs.mkdirSync(path.dirname(originalFile), { recursive: true });
      if (!fs.existsSync(originalFile)) fs.writeFileSync(originalFile, csv);
      fs.writeFileSync(snapshotFile, csv);
    }

    summary.push({
      table: entry.name,
      status: isNew ? 'new (baseline saved)' : newScriptRows.length + manualRows.length === 0 ? 'unchanged' : 'changed',
      'apps-script': newScriptRows.length,
      manual: manualRows.length,
      mismatches: mismatches.length,
    });
    manualRows.forEach((row) =>
      console.log(`  ${entry.name} ${row.cell} (${row.column}) changed by hand: '${row.old_value}' -> '${row.new_value}'`)
    );
    mismatches.forEach((message) => console.log(`  ${entry.name} MISMATCH ${message}`));
  }

  // Apps Script rows for tables that are no longer in the listing would otherwise go unnoticed
  const orphans = sheetLog.filter((row) => !listing.some((entry) => isLogRowFor(entry, row['Table'])));
  if (orphans.length > 0) {
    problems += orphans.length;
    const names = [...new Set(orphans.map((row) => row['Table']))].join(', ');
    console.log(`  ${orphans.length} Apps Script log rows are for tables not in the listing: ${names}`);
  }

  if (!dryRun) {
    writeLocalLog(logFile, log);
  }
  console.table(summary);
  console.log(`${dryRun ? 'Dry run: nothing written. ' : ''}${log.length} rows in ${logFile}`);
  process.exit(problems > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(2);
});
