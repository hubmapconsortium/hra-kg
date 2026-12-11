/**
 * Fix misspelled names (e.g. "Katy Borner" -> "Katy Börner") in the metadata rows of the draft tables.
 *
 * Install it in a draft index sheet (ASCT+B, CTann or OMAP) as its own file in the index's Apps Script project, save,
 * and reload. Every table the index lists (its tab with a 'file_id' column, plus a 'gid' column if there is one) is
 * checked. Menu "HRA Name Fixes":
 *   - Preview name fixes: lists every cell that would change in the "Name Fix Report" tab; changes nothing.
 *   - Apply name fixes: makes the changes, then rewrites the report.
 *
 * Only the metadata rows above the table (the top NAME_FIX_CONFIG.maxMetadataRows rows) are searched, so table data is
 * never touched. Cells holding formulas are skipped. A NAME_FIXES pattern only matches whole words, so a correct
 * spelling is left alone. Cells on protected tabs (frozen releases) that you can't edit are reported, not changed.
 *
 * The other HRA scripts also define onOpen(), and a project can have only one. If this project already has one, delete
 * the onOpen() below and call addNameFixMenu_() from the existing one.
 */

/** Whole-word replacements: `from` is matched case-sensitively on word boundaries */
const NAME_FIXES = [{ from: "Borner", to: "Börner" }];

const NAME_FIX_CONFIG = {
  reportSheetName: "Name Fix Report",
  /** The metadata block (title, authors, reviewers, DOI, date, version) sits in the top rows */
  maxMetadataRows: 15,
};

function onOpen() {
  addNameFixMenu_();
}

function addNameFixMenu_() {
  SpreadsheetApp.getUi()
    .createMenu("HRA Name Fixes")
    .addItem("Preview name fixes", "previewNameFixes")
    .addItem("Apply name fixes", "applyNameFixes")
    .addToUi();
}

function previewNameFixes() {
  runNameFixes_(false);
}

function applyNameFixes() {
  const ui = SpreadsheetApp.getUi();
  const pairs = NAME_FIXES.map((f) => `'${f.from}' -> '${f.to}'`).join(", ");
  const answer = ui.alert("Apply name fixes", `Replace ${pairs} in the metadata rows of every table this index lists?`, ui.ButtonSet.OK_CANCEL);
  if (answer === ui.Button.OK) {
    runNameFixes_(true);
  }
}

// ============================================================================
// Pure logic (no Apps Script services: tested in Node)
// ============================================================================

function escapeRegExp_(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Apply NAME_FIXES to one cell's text; returns the fixed text (unchanged if nothing matched) */
function fixNameText(text, fixes) {
  return (fixes || NAME_FIXES).reduce(
    (value, fix) => value.replace(new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRegExp_(fix.from)}(?=$|[^\\p{L}\\p{N}_])`, "gu"), `$1${fix.to}`),
    String(text)
  );
}

/**
 * Plan the fixes for one table.
 * @param {string[][]} values the top rows' values
 * @param {string[][]} formulas the same range's formulas ('' for plain values)
 * @returns {{ row: number, col: number, oldValue: string, newValue: string }[]} 0-based row/col
 */
function planNameFixes(values, formulas, fixes) {
  const changes = [];
  values.forEach((row, r) =>
    row.forEach((value, c) => {
      if (typeof value !== "string" || !value || (formulas && formulas[r] && formulas[r][c])) {
        return;
      }
      const fixed = fixNameText(value, fixes);
      if (fixed !== value) {
        changes.push({ row: r, col: c, oldValue: value, newValue: fixed });
      }
    })
  );
  return changes;
}

function nameFixColumnLetter_(col) {
  let letters = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

// ============================================================================
// Sheets
// ============================================================================

/** The tables the active index lists: [{ filename, fileId, gid }] (null if there's no 'file_id' tab) */
function readNameFixIndex_() {
  for (const sheet of SpreadsheetApp.getActiveSpreadsheet().getSheets()) {
    const values = sheet.getDataRange().getDisplayValues();
    const header = (values[0] || []).map((h) => String(h).trim());
    const idCol = header.indexOf("file_id");
    if (idCol === -1) {
      continue;
    }
    const nameCol = header.indexOf("filename");
    const gidCol = header.indexOf("gid");
    return values
      .slice(1)
      .map((row) => ({
        fileId: String(row[idCol] || "").trim(),
        filename: nameCol === -1 ? "" : String(row[nameCol] || "").trim(),
        gid: gidCol === -1 ? "" : String(row[gidCol] || "").trim(),
      }))
      .filter((table) => table.fileId);
  }
  return null;
}

function runNameFixes_(apply) {
  const tables = readNameFixIndex_();
  if (!tables) {
    SpreadsheetApp.getUi().alert("This spreadsheet has no tab with a 'file_id' column (is it a draft index?)");
    return;
  }
  const report = [];
  let errors = 0;

  tables.forEach((table) => {
    const label = table.filename || table.fileId;
    try {
      const spreadsheet = SpreadsheetApp.openById(table.fileId);
      const sheet = table.gid
        ? spreadsheet.getSheets().find((s) => String(s.getSheetId()) === table.gid)
        : spreadsheet.getSheets()[0];
      if (!sheet) {
        throw new Error(`no tab with gid ${table.gid}`);
      }
      const rows = Math.min(NAME_FIX_CONFIG.maxMetadataRows, sheet.getLastRow());
      const cols = sheet.getLastColumn();
      if (rows < 1 || cols < 1) {
        return;
      }
      const range = sheet.getRange(1, 1, rows, cols);
      const changes = planNameFixes(range.getValues(), range.getFormulas());
      changes.forEach((change) => {
        const a1 = nameFixColumnLetter_(change.col) + (change.row + 1);
        const url = `https://docs.google.com/spreadsheets/d/${table.fileId}/edit#gid=${sheet.getSheetId()}&range=${a1}`;
        let status = apply ? "applied" : "preview";
        if (apply) {
          try {
            sheet.getRange(change.row + 1, change.col + 1).setValue(change.newValue);
          } catch (error) {
            status = `error: ${error.message}`;
            errors++;
          }
        }
        report.push([label, `=HYPERLINK("${url}", "${a1}")`, "'" + change.oldValue, "'" + change.newValue, status]);
      });
    } catch (error) {
      errors++;
      report.push([label, "", "", "", `error: ${error.message}`]);
    }
  });

  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(NAME_FIX_CONFIG.reportSheetName) || spreadsheet.insertSheet(NAME_FIX_CONFIG.reportSheetName);
  sheet.clear();
  const changed = report.filter((row) => row[4] === "applied" || row[4] === "preview").length;
  const summary = [
    `${apply ? "Applied" : "Preview"} - ${new Date().toISOString()}`,
    `${tables.length} tables checked`,
    `${changed} cells ${apply ? "fixed" : "to fix"}`,
    `${errors} errors`,
    apply ? "" : "nothing was changed",
  ];
  const header = ["Table", "Cell", "Old value", "New value", "Status"];
  sheet.getRange(1, 1, 1, summary.length).setValues([summary]);
  sheet.getRange(2, 1, 1, header.length).setValues([header]).setFontWeight("bold");
  if (report.length > 0) {
    sheet.getRange(3, 1, report.length, header.length).setValues(report);
  }
  sheet.setFrozenRows(2);
  spreadsheet.setActiveSheet(sheet);
}

if (typeof module !== "undefined") {
  module.exports = { fixNameText, planNameFixes, NAME_FIXES };
}
