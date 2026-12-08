/**
 * ASCT+B Draft Fixes
 *
 * A Google Apps Script for the draft ASCT+B table index sheet
 * (https://docs.google.com/spreadsheets/d/1ER90abGCF84MVdIFl51KEawfuuM5YhUbLCgt2i50nHg).
 * It makes simple, mechanical fixes to each draft table listed in the index, and flags problems that need a person.
 *
 * Install:
 *   1. Open the index sheet, then Extensions > Apps Script.
 *   2. Paste this file into Code.gs (or add it as a new file) and save.
 *   3. Reload the index sheet. An "ASCT+B Fixes" menu appears.
 *   4. The first run asks for permission to edit spreadsheets you have access to.
 *
 * Use:
 *   - "Preview fixes" lists every change it would make, without changing anything.
 *   - "Apply fixes" makes the changes.
 *   - Both write their results to a "Fix Report" tab in the index sheet (cleared on each run).
 *   - Run them on all tables, or select one or more rows of the index first and use the "selected tables" items.
 *
 * What gets fixed automatically:
 *   - Column headers: missing or extra slashes, e.g. 'BProtein10/LABEL' -> 'BProtein/10/LABEL',
 *     'BMetabolites/2LABEL' -> 'BMetabolites/2/LABEL', 'BProtein/11/' -> 'BProtein/11'.
 *   - ID cells (columns ending in /ID):
 *       - surrounding whitespace:                'CL:4030010 '     -> 'CL:4030010'
 *       - space after the colon:                 'HGNC: 2197'      -> 'HGNC:2197'
 *       - underscore instead of colon:           'UBERON_0002009'  -> 'UBERON:0002009'
 *       - lowercase prefix / missing colon:      'fma323217'       -> 'FMA:323217'
 *       - known prefix typos:                    'HGNCL2514', 'GNC:7569' -> 'HGNC:2514', 'HGNC:7569'
 *   - The "Version Number:" row is moved up to the version in the table's file name (e.g. heart_v1.8_DRAFT -> v1.8).
 *     It is never moved backwards; a row that's ahead of the file name is flagged instead.
 *
 * Only AS, CT and biomarker (B*) ID columns are checked; REF columns hold DOIs and are left alone.
 *
 * What gets flagged for a person (never changed):
 *   - More than one ID in a cell, e.g. 'HGNC:11782, HGNC:7955'
 *   - UBERON IDs in cell type (CT) columns, and CL IDs in anatomical structure (AS) columns
 *   - Other text in an ID cell, e.g. 'NOT FOUND NEEDS TO BE REQUESTED' or 'CL:0009103 l'
 *   - Missing or placeholder "Date:" and "Author Name(s):" values
 *
 * Also fixed automatically (all tables):
 *   - Surrounding whitespace in table cells and metadata values: 'Basal epithelia ' -> 'Basal epithelia'
 *   - ORCID list separators: '0000-0001-7058-5399;0000-0002-9880-3498' -> '0000-0001-7058-5399; 0000-0002-9880-3498'
 *
 * Table-specific fixes (CONTENT_FIXES below): mechanical problems in one table that the generic rules can't detect,
 * such as blank headers and typos. Each rule names the tables it applies to and matches rows by their content
 * (never by cell address), and only changes a cell when the row still holds the expected old values. Rules marked
 * flagOnly are questions for the authors: they are reported with a suggested value but never applied. To leave a
 * rule out, add its id to FIX_CONFIG.skipRules.
 *
 * Only cells that hold plain values are changed; cells with formulas are skipped.
 */

// ============================================================================
// Configuration
// ============================================================================

const FIX_CONFIG = {
  /** Name of the tab the report is written to */
  reportSheetName: "Fix Report",
  /** Set the "Version Number:" row from the version in the file name */
  fixVersionRow: true,
  /** Stop starting new tables after this long, to stay under Apps Script's 6 minute limit */
  maxRuntimeMs: 5 * 60 * 1000,
  /** Ids of CONTENT_FIXES rules to leave out, e.g. ["UF-03"] */
  skipRules: [],
};

/** Column types whose ID cells are checked. REF columns hold DOIs and links, so they are left alone. */
const ID_COLUMN_TYPES = /^(AS|CT|B[A-Z]+)$/;

/** ID prefixes we know, in their correct case */
const KNOWN_PREFIXES = ["UBERON", "CL", "PCL", "LMHA", "FMA", "ILX", "GO", "HGNC"];

/** Prefix typos seen in the tables. Only applied in biomarker (B*) columns, where HGNC IDs are expected. */
const BIOMARKER_PREFIX_TYPOS = { HGNCL: "HGNC", GNC: "HGNC" };

/** Header column types, in their usual spelling */
const HEADER_TYPES = ["AS", "CT", "BGene", "BProtein", "BLipid", "BMetabolites", "BProteoform", "FTU", "REF"];

/** Header suffixes after the column number */
const HEADER_SUFFIXES = ["LABEL", "ID", "NOTES", "ABBR", "DOI"];

// ============================================================================
// Content fixes
// ============================================================================

/**
 * Table-specific mechanical fixes: structural problems the generic rules above can't detect (blank headers, typos).
 * Content questions (wrong ontology IDs or labels, missing references) go to the authors instead. Each rule:
 *   id, tables, description,
 *   where:  { header: value } - every listed cell must hold exactly this value (trimmed; '' means empty)
 *   set:    { header: value } - the new values
 *   flagOnly: true            - report the suggestion for the authors, never change the sheet
 * A '*' in a header (e.g. 'CT/* /ID' without the space) stands for the same column number in every key of a rule.
 * Header rules: { id, tables, description, headersAfter: 'CT/3/ID', expect: ['', ...], setHeaders: [...] } fill
 * blank header cells right after an existing header.
 * Metadata rules: { id, tables, description, meta: 'General Publication(s)', expect: '', setMeta: '...' }.
 * Move rules: { id, tables, description, where: {...}, moveToCT: 'AS/2' } move a cell type that was entered as an
 * anatomical structure into the cell type columns: in every matching row, CT/1 gets the AS/2 name, label and ID, the
 * old CT/1 moves to CT/2, CT/2 to CT/3 and so on, and the AS/2 cells are emptied. NOTES columns stay where they are.
 * A row whose last CT column is already filled is flagged instead (there is no room to shift it).
 * Structure rules: { id, tables, description, ctStructuresToAS: true } fix rows whose first cell type levels hold
 * anatomical structures (UBERON IDs), e.g. CT/1 'blood vessel', CT/2 'blood vessel endothelium'. Those levels move to
 * the AS levels right after the row's last filled structure (a structure with the same ID as the level before it is
 * dropped, not repeated), and the remaining cell types move left to start at CT/1 (empty levels are closed up; NOTES
 * columns stay where they are). When the table doesn't have enough AS levels, new AS/n, AS/n/LABEL and AS/n/ID
 * columns are inserted after the last AS column, so every cell address in the report is the one after that insert.
 */
const CONTENT_FIXES = [
  {
    id: "UF-01",
    tables: ["urethra-female"],
    description: "Blank headers after CT/3/ID: the CT/4 cells (rows with artery, capillary, vein and lymphatic endothelial cells) are dropped",
    headersAfter: "CT/3/ID",
    expect: ["", "", "", ""],
    setHeaders: ["CT/3/NOTES", "CT/4", "CT/4/LABEL", "CT/4/ID"],
  },
  {
    id: "AS-CT-01",
    tables: ["prostate", "prostate-female"],
    description:
      "Cell type in the structure columns: move AS/2 'epithelial cell of prostate' (CL:0002231) to CT/1 and shift the row's cell types one level right",
    where: { "AS/2": "epithelial cell of prostate", "AS/2/ID": "CL:0002231" },
    moveToCT: "AS/2",
  },
  {
    id: "AS-CT-02",
    tables: ["urethra-male"],
    description:
      "Cell type in the structure columns: move AS/3 'epithelial cell of prostatic urethra' (CL:0017003) to CT/1 and shift the row's cell types one level right",
    where: { "AS/3": "epithelial cell of prostatic urethra", "AS/3/ID": "CL:0017003" },
    moveToCT: "AS/3",
  },
  {
    id: "UF-03",
    tables: ["urethra-female"],
    description: "Spelling",
    where: { "CT/1": "insterstitial fibroblast of external urethral sphincter" },
    set: { "CT/1": "interstitial fibroblast of external urethral sphincter" },
  },
  {
    id: "AS-CT-03",
    tables: ["prostate", "prostate-female", "ureter", "urinary-bladder", "urethra-female", "urethra-male"],
    description:
      "Structures in the cell type columns (blood vessel, lymphatic and nerve rows): move UBERON levels from CT to new AS levels and shift the cell types left, as in prostate v1.1",
    ctStructuresToAS: true,
  },
];

// ============================================================================
// Menu
// ============================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("ASCT+B Fixes")
    .addItem("Preview fixes (all tables)", "previewAllTables")
    .addItem("Apply fixes (all tables)", "applyAllTables")
    .addSeparator()
    .addItem("Preview fixes (selected tables)", "previewSelectedTables")
    .addItem("Apply fixes (selected tables)", "applySelectedTables")
    .addToUi();
}

function previewAllTables() {
  runFixes_(readIndex_(), false);
}

function applyAllTables() {
  if (confirmApply_("all tables in the index")) {
    runFixes_(readIndex_(), true);
  }
}

function previewSelectedTables() {
  runFixes_(selectedIndexEntries_(), false);
}

function applySelectedTables() {
  const entries = selectedIndexEntries_();
  if (entries.length > 0 && confirmApply_(entries.map((e) => e.name).join(", "))) {
    runFixes_(entries, true);
  }
}

function confirmApply_(what) {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert(
    "Apply ASCT+B fixes",
    `This will edit the draft tables for: ${what}.\n\nRun "Preview fixes" first if you haven't. Continue?`,
    ui.ButtonSet.OK_CANCEL
  );
  return answer === ui.Button.OK;
}

// ============================================================================
// Reading the index
// ============================================================================

/** The index tab is the one whose first row has a 'file_id' column */
function getIndexSheet_() {
  const sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  const sheet = sheets.find((s) =>
    s
      .getRange(1, 1, 1, s.getLastColumn() || 1)
      .getValues()[0]
      .includes("file_id")
  );
  if (!sheet) {
    throw new Error("Could not find the index tab (a tab whose first row has a 'file_id' column).");
  }
  return sheet;
}

/** Turn index rows into entries: { row, folder, filename, fileId, gid, name, version } */
function readIndex_() {
  const values = getIndexSheet_().getDataRange().getDisplayValues();
  const header = values[0].map((h) => h.trim());
  const col = (name) => header.indexOf(name);

  return values
    .slice(1)
    .map((row, i) => {
      const filename = (row[col("filename")] || "").trim();
      return {
        row: i + 2,
        folder: (row[col("folder")] || "").trim(),
        filename,
        fileId: (row[col("file_id")] || "").trim(),
        gid: (row[col("gid")] || "0").trim() || "0",
        name: filename.split("_v")[0],
        version: (filename.match(/_(v[\d.]+)_DRAFT/i) || [])[1],
      };
    })
    .filter((entry) => entry.filename && entry.fileId);
}

/** Index entries for the rows the user has selected on the index tab */
function selectedIndexEntries_() {
  const indexSheet = getIndexSheet_();
  const active = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  if (active.getSheetId() !== indexSheet.getSheetId()) {
    SpreadsheetApp.getUi().alert(`Select one or more table rows on the "${indexSheet.getName()}" tab first.`);
    return [];
  }

  const selectedRows = new Set();
  active
    .getActiveRangeList()
    .getRanges()
    .forEach((range) => {
      for (let r = range.getRow(); r < range.getRow() + range.getNumRows(); r++) {
        selectedRows.add(r);
      }
    });

  const entries = readIndex_().filter((entry) => selectedRows.has(entry.row));
  if (entries.length === 0) {
    SpreadsheetApp.getUi().alert("The selection does not include any table rows.");
  }
  return entries;
}

// ============================================================================
// Running the fixes
// ============================================================================

/**
 * Preview or apply fixes for the given index entries and write the report.
 *
 * @param {object[]} entries - From readIndex_()
 * @param {boolean} apply - false to preview only
 */
function runFixes_(entries, apply) {
  if (entries.length === 0) {
    return;
  }

  const started = Date.now();
  const report = [];
  const skipped = [];

  for (const entry of entries) {
    if (Date.now() - started > FIX_CONFIG.maxRuntimeMs) {
      skipped.push(entry.name);
      continue;
    }

    SpreadsheetApp.getActiveSpreadsheet().toast(`Checking ${entry.name}...`, "ASCT+B Fixes", 5);
    try {
      report.push(...fixTable_(entry, apply));
    } catch (error) {
      report.push(reportRow_(entry, "", "", "error", String(error.message || error), "", "error"));
    }
  }

  writeReport_(report, apply, skipped);
}

/** Open one draft table, work out its changes, and (if apply is true) write them */
function fixTable_(entry, apply) {
  const spreadsheet = SpreadsheetApp.openById(entry.fileId);
  const sheet = spreadsheet.getSheets().find((s) => String(s.getSheetId()) === entry.gid);
  if (!sheet) {
    throw new Error(`No tab with gid ${entry.gid} in this spreadsheet`);
  }

  const range = sheet.getDataRange();
  const values = range.getDisplayValues();

  const { changes, flags, unmatched, insertColumns } = findFixes(values, entry.version, FIX_CONFIG, entry.name);
  const rows = [];

  // Changes are addressed as they will be after any column insert, so insert first and line the formulas up with it
  let formulas = range.getFormulas();
  if (insertColumns) {
    formulas = insertColumns_(formulas, insertColumns.after, insertColumns.count);
    if (apply) {
      sheet.insertColumnsAfter(insertColumns.after + 1, insertColumns.count);
    }
    const where = `after column ${columnLetter_(insertColumns.after)}`;
    const note = `${insertColumns.rule}: insert ${insertColumns.count} columns ${where} (${insertColumns.headers.join(", ")}); the cells below are addressed after this insert`;
    rows.push(reportRow_(entry, { row: -1, col: -1, header: "", rule: note, oldValue: "" }, apply ? "applied" : "preview"));
  }

  for (const change of changes) {
    const { row, col } = change;
    if (formulas[row][col]) {
      rows.push(reportRow_(entry, change, "skipped: cell has a formula"));
      continue;
    }
    if (apply) {
      const cell = sheet.getRange(row + 1, col + 1);
      // Store as plain text so Sheets never reinterprets an ID as a number or date
      cell.setNumberFormat("@").setValue(change.newValue);
    }
    rows.push(reportRow_(entry, change, apply ? "applied" : "preview"));
  }

  for (const flag of flags) {
    rows.push(reportRow_(entry, flag, "needs review"));
  }

  // Content rules for this table that found nothing to change (already applied, or the row was edited)
  for (const item of unmatched) {
    rows.push(reportRow_(entry, item, "no match"));
  }

  if (rows.length === 0) {
    rows.push(reportRow_(entry, { row: -1, col: -1, rule: "no issues found" }, "ok"));
  }
  return rows;
}

// ============================================================================
// Finding fixes (pure functions: no Sheets calls, so they can be tested outside Apps Script)
// ============================================================================

/**
 * Work out the changes and flags for one table.
 *
 * @param {string[][]} values - The table's cell values (display values), row by row
 * @param {string | undefined} fileVersion - Version from the file name, e.g. 'v1.8'
 * @param {{ fixVersionRow: boolean, skipRules?: string[] }} config
 * @param {string} [tableName] - Table name from the index, e.g. 'prostate'; selects the CONTENT_FIXES rules
 * @param {object[]} [contentFixes] - Defaults to CONTENT_FIXES (a parameter so tests can pass their own)
 * @returns {{ changes: object[], flags: object[], unmatched: object[], insertColumns: object | null }} each item is
 *   { row, col, header, rule, oldValue, newValue? } with 0-based row/col. 'unmatched' lists content rules for this
 *   table that changed nothing. insertColumns, when set ({ after, count, headers, rule }), means 'count' empty
 *   columns go in after 0-based column 'after' before any change is written; all row/col values assume that insert.
 */
function findFixes(values, fileVersion, config, tableName, contentFixes) {
  const changes = [];
  const flags = [];
  const unmatched = [];

  const headerRow = values.findIndex((row) => String(row[0]).trim() === "AS/1");
  if (headerRow === -1) {
    flags.push({ row: 0, col: 0, header: "", rule: "no 'AS/1' header row found", oldValue: "" });
    return { changes, flags, unmatched, insertColumns: null };
  }

  const rules = (contentFixes || CONTENT_FIXES).filter(
    (rule) => rule.tables.includes(tableName) && !(config.skipRules || []).includes(rule.id)
  );

  // --- Structure rules first: they can add columns, and every later check runs on the moved cells ---
  // 'original' is the table as it will be right after any column insert; 'values' becomes the table after the moves.
  const structureRules = rules.filter((rule) => rule.ctStructuresToAS);
  const structure = planCtStructures_(structureRules, values, headerRow);
  const original = structure.original;
  values = structure.work;
  structureRules.forEach((rule) => {
    if (!structure.items.some((item) => item.ruleId === rule.id)) unmatched.push(ruleNote_(rule));
  });

  // --- Metadata rows above the table ---
  for (let r = 0; r < headerRow; r++) {
    const label = String(values[r][0]).trim().replace(/:$/, "");
    const value = String(values[r][1] || "").trim();

    if (label === "Version Number" && fileVersion && value !== fileVersion) {
      if (compareVersions(value, fileVersion) > 0) {
        // Never move a version backwards; the file name in the index is probably out of date
        flags.push({
          row: r,
          col: 1,
          header: label,
          rule: `version row is ahead of file name (${fileVersion})`,
          oldValue: value,
        });
      } else if (config.fixVersionRow) {
        changes.push({
          row: r,
          col: 1,
          header: label,
          rule: "version row behind file name",
          oldValue: value,
          newValue: fileVersion,
        });
      }
    }
    if (label === "Date" && !looksLikeDate(value)) {
      flags.push({ row: r, col: 1, header: label, rule: "missing or placeholder date", oldValue: value });
    }
    if (label === "Author Name(s)" && (!value || /delimited/i.test(value))) {
      flags.push({ row: r, col: 1, header: label, rule: "no authors", oldValue: value });
    }

    const raw = String(values[r][1] || "");
    if (/ORCID/i.test(label)) {
      const fixed = fixOrcidList(raw);
      if (fixed !== raw) {
        changes.push({ row: r, col: 1, header: label, rule: "ORCID list format", oldValue: raw, newValue: fixed });
      }
    } else if (label !== "Version Number" && cleanText(raw) !== raw) {
      changes.push({ row: r, col: 1, header: label, rule: "whitespace", oldValue: raw, newValue: cleanText(raw) });
    }
  }

  // --- Column headers ---
  const headers = values[headerRow].map((h) => String(h).trim());
  headers.forEach((header, col) => {
    const fixed = fixHeader(header);
    if (fixed !== header) {
      changes.push({ row: headerRow, col, header, rule: "header typo", oldValue: header, newValue: fixed });
    }
  });

  const fixedHeaders = headers.map(fixHeader);

  // --- Header content rules (e.g. blank headers), so the cells under them are checked too ---
  for (const rule of rules.filter((rule) => rule.setHeaders)) {
    const start = fixedHeaders.indexOf(rule.headersAfter);
    const found = start === -1 ? [] : rule.expect.map((_, i) => fixedHeaders[start + 1 + i] ?? "");
    if (start === -1 || found.some((h, i) => h !== rule.expect[i])) {
      unmatched.push(ruleNote_(rule));
      continue;
    }
    rule.setHeaders.forEach((newValue, i) => {
      const col = start + 1 + i;
      const item = { row: headerRow, col, header: "", rule: ruleText_(rule), oldValue: headers[col] ?? "", newValue };
      (rule.flagOnly ? flags : changes).push(item);
      if (!rule.flagOnly) fixedHeaders[col] = newValue;
    });
  }

  // --- ID cells ---
  for (let r = headerRow + 1; r < values.length; r++) {
    fixedHeaders.forEach((header, col) => {
      const match = header.match(/^([A-Za-z]+)\/\d+\/ID$/);
      const raw = String(values[r][col] || "");
      if (!match || !ID_COLUMN_TYPES.test(match[1].toUpperCase()) || !raw.trim()) {
        return;
      }
      const result = fixIdCell(raw, match[1].toUpperCase());
      if (result.newValue !== undefined && result.newValue !== raw) {
        changes.push({ row: r, col, header, rule: result.rule, oldValue: raw, newValue: result.newValue });
      }
      if (result.flag) {
        flags.push({ row: r, col, header, rule: result.flag, oldValue: raw });
      }
    });
  }

  // --- Whitespace in the other table cells ---
  for (let r = headerRow + 1; r < values.length; r++) {
    fixedHeaders.forEach((header, col) => {
      const raw = String(values[r][col] ?? "");
      if (/\/ID$/.test(header) || cleanText(raw) === raw) {
        return;
      }
      changes.push({ row: r, col, header, rule: "whitespace", oldValue: raw, newValue: cleanText(raw) });
    });
  }

  // --- Content rules: they replace any mechanical change to the same cell ---
  // Moved cells come first; a later fix to a moved cell (e.g. whitespace) keeps the move's old value.
  const byCell = new Map(structure.items.map((c) => [`${c.row}:${c.col}`, c]));
  for (const c of changes) {
    const key = `${c.row}:${c.col}`;
    const moved = byCell.get(key);
    byCell.set(key, moved ? { ...moved, rule: `${moved.rule}; ${c.rule}`, newValue: c.newValue } : c);
  }
  for (const rule of rules.filter((rule) => !rule.setHeaders && !rule.ctStructuresToAS)) {
    const items = rule.meta
      ? metaRuleItems_(rule, values, headerRow)
      : rule.moveToCT
        ? moveRuleItems_(rule, values, headerRow, fixedHeaders)
        : rowRuleItems_(rule, values, headerRow, fixedHeaders);
    for (const item of items) {
      if (rule.flagOnly) {
        flags.push(item);
      } else if (item.missingColumn) {
        flags.push({ ...item, rule: `${item.rule} (no '${item.missingColumn}' column)` });
      } else {
        byCell.set(`${item.row}:${item.col}`, item);
      }
    }
    if (items.length === 0) {
      unmatched.push(ruleNote_(rule));
    }
  }

  // Old values are always what the sheet holds (after any insert), not an intermediate step
  const finalChanges = [...byCell.values()]
    .map((c) => ({ ...c, oldValue: String(original[c.row]?.[c.col] ?? "") }))
    .filter((c) => c.newValue !== c.oldValue)
    .map(({ ruleId, ...c }) => c);

  return { changes: finalChanges, flags, unmatched, insertColumns: structure.insert };
}

/** The column numbers used by a header type, e.g. [1, 2, 3] for AS/1, AS/2, AS/3 */
function levelsOf_(headers, type) {
  return headers
    .map((h) => h.match(new RegExp(`^${type}/(\\d+)$`)))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
}

/** A copy of a row-by-row matrix with 'count' empty cells added after 0-based column 'after' in every row */
function insertColumns_(matrix, after, count) {
  return matrix.map((row) => {
    const padded = row.slice();
    while (padded.length < after + 1) padded.push("");
    return [...padded.slice(0, after + 1), ...new Array(count).fill(""), ...padded.slice(after + 1)];
  });
}

/**
 * Plan the structure rules ({ ctStructuresToAS: true }) for one table.
 *
 * @returns {{ insert: object | null, original: string[][], work: string[][], items: object[] }} 'original' is the
 *   table after any column insert, 'work' the same table with the moves made, and 'items' one change per cell that
 *   differs between the two (with ruleId set, so the caller can tell which rule matched).
 */
function planCtStructures_(rules, values, headerRow) {
  const none = { insert: null, original: values, work: values, items: [] };
  if (rules.length === 0) {
    return none;
  }
  const rule = rules[0];
  const parts = ["", "/LABEL", "/ID"];
  const headers = values[headerRow].map((h) => fixHeader(String(h).trim()));
  const asLevels = levelsOf_(headers, "AS");
  const ctLevels = levelsOf_(headers, "CT");
  const cellAt = (row, key) => {
    const col = headers.indexOf(key);
    return col === -1 ? "" : cleanText(String(row[col] ?? ""));
  };
  const level = (row, type, n) => parts.map((p) => cellAt(row, `${type}/${n}${p}`));

  const plans = [];
  for (let r = headerRow + 1; r < values.length; r++) {
    const row = values[r];
    // The leading cell type levels that hold anatomical structures
    let k = 0;
    while (k < ctLevels.length && /^UBERON:/i.test(cellAt(row, `CT/${ctLevels[k]}/ID`))) k++;
    if (k === 0) {
      continue;
    }
    const filledAS = asLevels.filter((n) => level(row, "AS", n).some(Boolean));
    const lastAS = filledAS.length ? filledAS[filledAS.length - 1] : 0;
    const structures = [];
    let previousId = lastAS ? cellAt(row, `AS/${lastAS}/ID`) : "";
    for (const n of ctLevels.slice(0, k)) {
      const structure = level(row, "CT", n);
      if (structure[2] !== previousId) {
        structures.push(structure);
        previousId = structure[2];
      }
    }
    const cellTypes = ctLevels
      .slice(k)
      .map((n) => level(row, "CT", n))
      .filter((cells) => cells.some(Boolean));
    plans.push({ r, lastAS, structures, cellTypes });
  }
  if (plans.length === 0) {
    return none;
  }

  // Add AS levels when a row needs more than the table has
  const have = asLevels.length ? asLevels[asLevels.length - 1] : 0;
  const need = Math.max(...plans.map((p) => p.lastAS + p.structures.length));
  let original = values;
  let insert = null;
  if (need > have) {
    const after = headers.reduce((last, h, i) => (/^AS\/\d+(\/(LABEL|ID|NOTES))?$/.test(h) ? i : last), -1);
    const newHeaders = [];
    for (let n = have + 1; n <= need; n++) newHeaders.push(`AS/${n}`, `AS/${n}/LABEL`, `AS/${n}/ID`);
    original = insertColumns_(values, after, newHeaders.length);
    insert = { after, count: newHeaders.length, headers: newHeaders, rule: ruleText_(rule) };
  }

  const work = original.map((row) => row.slice());
  if (insert) {
    insert.headers.forEach((h, i) => (work[headerRow][insert.after + 1 + i] = h));
  }
  const workHeaders = work[headerRow].map((h) => fixHeader(String(h).trim()));
  const set = (r, key, value) => {
    const col = workHeaders.indexOf(key);
    if (col !== -1) work[r][col] = value;
  };
  for (const plan of plans) {
    plan.structures.forEach((cells, i) => parts.forEach((p, j) => set(plan.r, `AS/${plan.lastAS + 1 + i}${p}`, cells[j])));
    ctLevels.forEach((n, i) => parts.forEach((p, j) => set(plan.r, `CT/${n}${p}`, plan.cellTypes[i] ? plan.cellTypes[i][j] : "")));
  }

  const items = [];
  work.forEach((row, r) =>
    row.forEach((value, col) => {
      const oldValue = String(original[r][col] ?? "");
      if (String(value ?? "") !== oldValue) {
        const header = r === headerRow ? "" : workHeaders[col] || "";
        const text = ruleText_(rule) + (r === headerRow ? " (new column header)" : "");
        items.push({ row: r, col, header, rule: text, oldValue, newValue: String(value ?? ""), ruleId: rule.id });
      }
    })
  );
  return { insert, original, work, items };
}

/** Trim a text cell and turn no-break spaces into plain ones */
function cleanText(value) {
  return value.replace(/\u00a0/g, " ").trim();
}

/** 'A;B ,  C' -> 'A; B; C' when every part is an ORCID; anything else is only trimmed */
function fixOrcidList(raw) {
  const parts = cleanText(raw)
    .split(/\s*[;,]\s*/)
    .filter(Boolean);
  const isOrcid = (p) => /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(p);
  return parts.length > 0 && parts.every(isOrcid) ? parts.join("; ") : cleanText(raw);
}

function ruleText_(rule) {
  return `[${rule.id}] ${rule.description}`;
}

/** Report item for a rule that changed nothing */
function ruleNote_(rule) {
  return { row: -1, col: -1, header: "", rule: `${ruleText_(rule)}: no matching cells (already fixed?)`, oldValue: "" };
}

/** Items for a metadata rule: { meta, expect, setMeta } */
function metaRuleItems_(rule, values, headerRow) {
  for (let r = 0; r < headerRow; r++) {
    const label = cleanText(String(values[r][0])).replace(/:$/, "");
    const raw = String(values[r][1] ?? "");
    if (label === rule.meta && cleanText(raw) === rule.expect && rule.setMeta !== raw) {
      return [{ row: r, col: 1, header: label, rule: ruleText_(rule), oldValue: raw, newValue: rule.setMeta }];
    }
  }
  return [];
}

/**
 * Items for a row rule: every table row whose 'where' cells match gets the 'set' values.
 * A '*' in a header stands for the same column number in all of the rule's headers.
 */
function rowRuleItems_(rule, values, headerRow, headers) {
  const keys = [...Object.keys(rule.where), ...Object.keys(rule.set)];
  const slotted = keys.find((k) => k.includes("*"));
  const slots = slotted
    ? headers
        .map((h) => h.match(new RegExp("^" + slotted.replace(/[.]/g, "\\.").replace("*", "(\\d+)") + "$")))
        .filter(Boolean)
        .map((m) => m[1])
    : [null];

  const items = [];
  for (let r = headerRow + 1; r < values.length; r++) {
    for (const slot of slots) {
      const name = (key) => (slot === null ? key : key.replace("*", slot));
      const cell = (key) => {
        const col = headers.indexOf(name(key));
        return col === -1 ? undefined : cleanText(String(values[r][col] ?? ""));
      };
      const matches = Object.entries(rule.where).every(([key, expected]) => {
        const value = cell(key);
        // A missing column counts as empty, so '' conditions still match in narrower tables
        return value === undefined ? expected === "" : value === expected;
      });
      if (!matches) {
        continue;
      }
      for (const [key, newValue] of Object.entries(rule.set)) {
        const col = headers.indexOf(name(key));
        const base = { row: r, header: name(key), rule: ruleText_(rule), newValue };
        if (col === -1) {
          items.push({ ...base, col: -1, oldValue: "", missingColumn: name(key) });
          continue;
        }
        const oldValue = String(values[r][col] ?? "");
        if (oldValue !== newValue) {
          items.push({ ...base, col, oldValue });
        }
      }
    }
  }
  return items;
}

/**
 * Items for a move rule: in every row whose 'where' cells match, the 'moveToCT' structure (e.g. AS/2) becomes CT/1
 * and each existing cell type moves one CT level right. NOTES columns are not moved.
 */
function moveRuleItems_(rule, values, headerRow, headers) {
  const parts = ["", "/LABEL", "/ID"];
  const levels = headers
    .map((h) => h.match(/^CT\/(\d+)$/))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
  if (levels.length === 0) {
    return [];
  }
  const last = levels[levels.length - 1];

  const items = [];
  for (let r = headerRow + 1; r < values.length; r++) {
    const cell = (key) => {
      const col = headers.indexOf(key);
      return col === -1 ? "" : cleanText(String(values[r][col] ?? ""));
    };
    const matches = Object.entries(rule.where).every(([key, expected]) => cell(key) === expected);
    if (!matches || parts.every((p) => cell(rule.moveToCT + p) === "")) {
      continue;
    }
    if (parts.some((p) => cell(`CT/${last}${p}`) !== "")) {
      items.push({
        row: r,
        col: -1,
        header: `CT/${last + 1}`,
        rule: ruleText_(rule),
        oldValue: "",
        missingColumn: `CT/${last + 1}`,
      });
      continue;
    }

    const target = {};
    for (let i = levels.length - 1; i > 0; i--) {
      for (const p of parts) target[`CT/${levels[i]}${p}`] = cell(`CT/${levels[i - 1]}${p}`);
    }
    for (const p of parts) {
      target[`CT/${levels[0]}${p}`] = cell(rule.moveToCT + p);
      target[rule.moveToCT + p] = "";
    }

    // Move the whole row or nothing: a value with no column to go to flags the row instead
    const rowItems = [];
    for (const [header, newValue] of Object.entries(target)) {
      const col = headers.indexOf(header);
      const base = { row: r, header, rule: ruleText_(rule), newValue };
      if (col === -1) {
        if (newValue !== "") rowItems.push({ ...base, col: -1, oldValue: "", missingColumn: header });
        continue;
      }
      const oldValue = String(values[r][col] ?? "");
      if (oldValue !== newValue) {
        rowItems.push({ ...base, col, oldValue });
      }
    }
    const missing = rowItems.find((item) => item.missingColumn);
    items.push(...(missing ? [missing] : rowItems));
  }
  return items;
}

/**
 * Compare versions like 'v1.9' and 'v1.10' numerically. Anything unparseable (e.g. 'v' or '') sorts first.
 * @returns {number} negative if a < b, 0 if equal, positive if a > b
 */
function compareVersions(a, b) {
  const parse = (v) => (/^v?\d+(\.\d+)*$/.test(v) ? v.replace(/^v/, "").split(".").map(Number) : [-1]);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** True for values like '12/15/2026', '2026-12-15' or 'December 15, 2026' */
function looksLikeDate(value) {
  return (
    /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(value) ||
    /^\d{4}-\d{2}-\d{2}$/.test(value) ||
    /^[A-Z][a-z]+ \d{1,2}, \d{4}$/.test(value)
  );
}

/**
 * Fix slash typos in a column header, keeping the author's capitalization.
 * Examples: 'BProtein10/LABEL' -> 'BProtein/10/LABEL', 'BMetabolites/2LABEL' -> 'BMetabolites/2/LABEL',
 * 'BProtein/11/' -> 'BProtein/11'. Headers that don't look like a typed column are returned unchanged.
 */
function fixHeader(header) {
  const types = HEADER_TYPES.join("|");
  const suffixes = HEADER_SUFFIXES.join("|");
  const pattern = new RegExp(`^(${types})\\s*/?\\s*(\\d+)\\s*(?:/?\\s*(${suffixes}))?\\s*/?$`, "i");
  const match = header.match(pattern);
  if (!match) {
    return header;
  }
  const [, type, number, suffix] = match;
  return suffix ? `${type}/${number}/${suffix}` : `${type}/${number}`;
}

/**
 * Fix or flag one ID cell.
 *
 * @param {string} raw - Cell value
 * @param {string} columnType - 'AS', 'CT', 'BGENE', 'BPROTEIN', ...
 * @returns {{ newValue?: string, rule?: string, flag?: string }}
 */
function fixIdCell(raw, columnType) {
  const value = raw.replace(/ /g, " ").trim();

  // Several IDs in one cell can't be fixed mechanically
  if (/[,;/]|\s(and|or)\s/i.test(value) && (value.match(/[A-Za-z]+[:_]\s*\d+/g) || []).length > 1) {
    return { flag: "more than one ID in a cell" };
  }

  // PREFIX[:_ ]digits, in any case, with optional spaces
  const match = value.match(/^([A-Za-z]+)\s*[:_]?\s*(\d+)$/);
  if (!match) {
    return value === raw ? { flag: unexpectedIdFlag(value, columnType) } : { newValue: value, rule: "whitespace" };
  }

  let prefix = match[1].toUpperCase();
  const digits = match[2];
  if (columnType.startsWith("B") && BIOMARKER_PREFIX_TYPOS[prefix]) {
    prefix = BIOMARKER_PREFIX_TYPOS[prefix];
  }
  if (!KNOWN_PREFIXES.includes(prefix)) {
    return value === raw ? { flag: unexpectedIdFlag(value, columnType) } : { newValue: value, rule: "whitespace" };
  }

  const fixed = `${prefix}:${digits}`;
  const result = fixed === raw ? {} : { newValue: fixed, rule: describeIdFix(raw, fixed) };

  // Right format, wrong kind of ID for the column
  if (columnType === "CT" && prefix === "UBERON") {
    result.flag = "UBERON (anatomy) ID in a cell type column";
  } else if (columnType === "AS" && prefix === "CL") {
    result.flag = "CL (cell type) ID in an anatomical structure column";
  }
  return result;
}

/** Flag text for an ID that isn't in a recognized format, or undefined if it's fine as-is */
function unexpectedIdFlag(value, columnType) {
  // Other well-formed CURIEs and identifiers (e.g. LOC105379168, UniProt P55017) are left alone
  if (
    /^[A-Za-z][A-Za-z0-9.-]*:[A-Za-z0-9_.-]+$/.test(value) ||
    /^LOC\d+$/.test(value) ||
    /^[A-Z][0-9][A-Z0-9]{3}[0-9]$/.test(value)
  ) {
    return undefined;
  }
  return `unexpected ${columnType} ID value`;
}

/** Short description of what changed in an ID */
function describeIdFix(raw, fixed) {
  const trimmed = raw.trim();
  if (trimmed !== raw && trimmed === fixed) return "whitespace";
  if (/\s/.test(trimmed)) return "space inside ID";
  if (trimmed.includes("_")) return "underscore instead of colon";
  if (!trimmed.includes(":")) return "missing colon";
  if (trimmed.split(":")[0] !== fixed.split(":")[0]) return "prefix typo or case";
  return "ID format";
}

// ============================================================================
// Report
// ============================================================================

/** One report row: [table, cell, column, rule, old value, new value, status, link] */
function reportRow_(entry, item, status) {
  const hasCell = item.row >= 0 && item.col >= 0;
  const a1 = hasCell ? columnLetter_(item.col) + (item.row + 1) : "";
  const link =
    `https://docs.google.com/spreadsheets/d/${entry.fileId}/edit#gid=${entry.gid}` + (a1 ? `&range=${a1}` : "");
  return [entry.name, a1, item.header || "", item.rule || "", item.oldValue ?? "", item.newValue ?? "", status, link];
}

function columnLetter_(index) {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

function writeReport_(rows, applied, skipped) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet =
    spreadsheet.getSheetByName(FIX_CONFIG.reportSheetName) || spreadsheet.insertSheet(FIX_CONFIG.reportSheetName);
  sheet.clear();

  const header = ["Table", "Cell", "Column", "Issue", "Old value", "New value", "Status", "Link"];
  const title =
    `${applied ? "Applied" : "Preview"} — ${new Date().toLocaleString()}` +
    (skipped.length ? ` — ran out of time, not checked: ${skipped.join(", ")}` : "");

  sheet.getRange(1, 1).setValue(title).setFontWeight("bold");
  sheet.getRange(2, 1, 1, header.length).setValues([header]).setFontWeight("bold");
  if (rows.length > 0) {
    // Plain text so old/new values are shown exactly as they are in the tables
    sheet.getRange(3, 1, rows.length, header.length).setNumberFormat("@").setValues(rows);
  }
  sheet.setFrozenRows(2);
  sheet.autoResizeColumns(1, header.length - 1);

  const counts = {};
  rows.forEach((row) => (counts[row[6]] = (counts[row[6]] || 0) + 1));
  const summary = Object.entries(counts)
    .map(([status, n]) => `${n} ${status}`)
    .join(", ");
  spreadsheet.setActiveSheet(sheet);
  SpreadsheetApp.getUi().alert(`ASCT+B Fixes: ${summary || "nothing to report"}.\n\nSee the "${sheet.getName()}" tab.`);
}
