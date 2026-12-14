/**
 * OMAP Draft Fixes - Stage 1 (mechanical), Stage 2 (vocabulary) and Stage 3 (HRA conventions)
 *
 * A Google Apps Script for the draft OMAP table listing sheet
 * (https://docs.google.com/spreadsheets/d/1M2K3cgv4O0IaXjIPa8UaQ227n7VhAoovlEU2dOJB8nw).
 * It makes obvious, mechanical fixes to each draft OMAP table in the listing, keeps a permanent log of every cell it
 * changes (for subject matter expert sign-off), and flags problems that need a person.
 *
 * Install:
 *   1. Open the table listing sheet, then Extensions > Apps Script.
 *   2. Paste this file into Code.gs (or add it as a new file) and save.
 *   3. Reload the listing sheet. An "OMAP Fixes" menu appears.
 *   4. The first run asks for permission to edit spreadsheets you have access to.
 *
 * Use:
 *   - "Preview fixes" lists every change it would make, without changing anything.
 *   - "Apply fixes" makes the changes.
 *   - Run them on all tables, or select one or more rows of the listing first and use the "selected tables" items.
 *
 * Output tabs (in the listing spreadsheet):
 *   - "Fix Report": what the last run found - changes (preview or applied) and items needing review.
 *     Cleared on every run.
 *   - "Change Log": one row per cell actually changed, with table, cell link, antibody, rule, old and new value,
 *     who ran it and when, plus empty "SME status" / "SME notes" columns for sign-off.
 *     Append-only: the script never clears or rewrites it. Filter by Table to report back to each SME.
 *     jobs/pull-omap-drafts.sh in hra-kg copies these rows into scratch/change-logs/omap-v2.6/change-log.csv, which also
 *     records changes made outside this script.
 *
 * What gets fixed automatically (stage 1):
 *   - Whitespace around values in the header block and the table.
 *   - Optional column names: 'Senescence Specific  ' -> 'senescence_specific', 'Cell Marker' -> 'cell_marker',
 *     'Segmentation/cell membrane' -> 'segmentation_marker', 'Target species' -> 'target_species',
 *     'Recommended' -> 'recommended', 'Secondary Antibody' -> 'secondary_antibody'.
 *   - ORCIDs ('Author ORCID(s)', 'Reviewer ORCID(s)', author_orcids): 'https://orcid.org/0000-...' -> '0000-...',
 *     separators normalized to '; '.
 *   - Y/N columns (recombinant, core_panel, senescence_specific, recommended): 'Yes'/'No' -> 'Y'/'N'.
 *   - clone_id 'Polyclonal' -> blank (polyclonal antibodies have no clone).
 *   - Placeholders for "nothing" ('N/A', 'n/a', 'N/A (Polyclonal)', ...) in lot_number, clone_id, isotype,
 *     concentration_value, dilution_factor and fluorescent_reporter -> blank.
 *   - conjugate: 'uncojugated', 'unconjugated', 'No' -> 'Unconjugated'; 'oligonucleotide' -> 'Oligonucleotide'.
 *   - host and clonality capitalization: 'rabbit' -> 'Rabbit', 'monoclonal' -> 'Monoclonal'.
 *   - dilution_factor written as a ratio: '1:200' -> '200'.
 *   - Drag-fill damage in author_orcids and protocol_doi: a column that counts up by one per row from the first
 *     row ('.../v1', '.../v2', ... or '...-1890', '...-1891', ...) is reset to the first row's value.
 *   - 'OMAP-<n>' pasted into the middle of a UniProt accession: 'P025OMAP-38' -> 'P02538'.
 *   - Notes under the table (the LEGEND block) are cleared; the processor would read them as antibodies.
 *   - 'Version Number:' is set to 1 when empty (all tables in this listing are new OMAPs).
 *   - The OMAP number is taken from the start of the table's filename in the listing
 *     ('OMAP-39-large-intestine-ffpe__...' -> 'OMAP-39'), or from an 'omap_id' column if the listing has one.
 *     It fills the omap_id column of every antibody row and replaces the 'OMAP-x' placeholder in the title.
 *
 * What gets fixed automatically (stage 2, vocabulary: spellings that released OMAPs and the registries agree on):
 *   - vendor names: 'Cell Signalling', 'CST' -> 'Cell Signaling Technology'; 'Akoya' -> 'Akoya Biosciences';
 *     'Novus' -> 'Novus Biologicals'; 'ThermoFisher', 'ThermoFisher Scientific' -> 'Thermo Fisher Scientific'.
 *   - vendor 'Other' replaced by the real vendor, for the antibodies in VENDOR_FIXES (matched on RRID and catalog
 *     number), e.g. 'Other' -> 'Bio-Rad' for AB_322318 / mca1438.
 *   - fluorescent_reporter typo 'AF75-' -> 'AF750'; host 'Armenian Hamster' -> 'Armenian hamster'.
 *   - clone IDs that the RRID registry spells differently for that antibody (see CLONE_FIXES), e.g.
 *     'epr2537-32' -> 'EPR25373-32' for AB_2943206.
 *   - target_symbol brought in line with the row's own HGNC ID, for the IDs in HGNC_SYMBOLS: a wrong symbol on a
 *     single-target row ('FLG2' with HGNC:3748 -> 'FLG'), or one missing from a multi-target row ('KRT6C').
 *   - DOIs (protocol_doi and 'Data DOI:') written as full links, the form the processor produces:
 *     '10.1038/x', 'doi:10.1038/x', 'dx.doi.org/10.1038/x' -> 'https://doi.org/10.1038/x'; several separated by '; '.
 *   - 'Author Name(s)' separated with '; ' instead of ', ' (only when every name has a first and last name).
 *   - 'Date:' written like 'July 20, 2026' instead of '7/20/2026' (read as month/day/year).
 *
 * What gets fixed automatically (stage 3, HRA conventions: choices made by the HRA team):
 *   - organ written as the UBERON label of the row's organ_uberon ID, in lowercase (see UBERON_LABELS):
 *     'Skin' with UBERON:0002097 -> 'skin of body'; 'Skin; Lung' -> 'skin of body; lung'.
 *   - 'Date:' set to the release date (OMAP_FIX_CONFIG.releaseDate), replacing the date the authors entered.
 *   - template columns renamed in one table so the processor ignores them (see RENAMED_COLUMNS), e.g. OMAP-43's
 *     concentration_value -> stock_concentration.
 *
 * What gets fixed automatically (stage 4, SME answers: changes the authors asked for in the review packets):
 *   - cells listed in SME_CELL_FIXES (matched on OMAP ID and RRID, changed only if they still hold the old value),
 *     e.g. OMAP-42 FLG2 row -> HGNC:3748 / FLG.
 *   - ORCIDs listed in SME_ORCID_INSERTS, added to 'Author ORCID(s)' and every author_orcids cell.
 *
 * Every change is logged with its stage, so each stage can be reported to the experts separately.
 *
 * What gets flagged for a person (never changed):
 *   - omap_id still empty; title without an OMAP number
 *   - missing or malformed RRID, UniProt accession, HGNC ID, UBERON ID
 *   - author names and ORCIDs that don't line up; ORCIDs that fail their checksum; rows whose ORCIDs differ
 *     from the header block
 *   - empty required values (rationale, recombinant, core_panel, host, vendor, catalog_number)
 *   - values with units or other text in concentration_value / dilution_factor / cycle_number
 *   - method / tissue_preservation values not used by any released OMAP
 *   - missing reviewers, date or Data DOI
 *
 * Only cells that hold plain values are changed; cells with formulas are skipped.
 */

// ============================================================================
// Configuration
// ============================================================================

const OMAP_FIX_CONFIG = {
  /** Tab the last run's findings are written to (cleared on each run) */
  reportSheetName: "Fix Report",
  /** Tab the permanent change log is appended to (never cleared) */
  logSheetName: "Change Log",
  /** Clear notes found under the table (e.g. the LEGEND block) */
  clearNotesBelowTable: true,
  /** 'Date:' for every table: the HRA release date. Set to "" to leave the authors' dates alone */
  releaseDate: "December 15, 2026",
  /** Value for an empty 'Version Number:' row; set to "" to leave it alone */
  defaultVersion: "1",
  /** Stop starting new tables after this long, to stay under Apps Script's 6 minute limit */
  maxRuntimeMs: 5 * 60 * 1000,
};

/** Stage labels written to the Change Log */
const STAGE_1 = "1 - mechanical";
const STAGE_2 = "2 - vocabulary";
const STAGE_3 = "3 - HRA conventions";
const STAGE_4 = "4 - SME answers";

/** The 26 template columns, in order */
const OMAP_COLUMNS = [
  "omap_id",
  "uniprot_accession_number",
  "HGNC_ID",
  "target_symbol",
  "host",
  "isotype",
  "clonality",
  "clone_id",
  "vendor",
  "catalog_number",
  "lot_number",
  "recombinant",
  "concentration_value",
  "dilution_factor",
  "conjugate",
  "rrid",
  "method",
  "tissue_preservation",
  "cycle_number",
  "fluorescent_reporter",
  "protocol_doi",
  "author_orcids",
  "core_panel",
  "rationale",
  "organ",
  "organ_uberon",
];

/** Optional columns after the template ones: simplified name -> column name used by released OMAPs */
const OMAP_OPTIONAL_COLUMNS = {
  senescence_specific: "senescence_specific",
  cell_marker: "cell_marker",
  segmentation_cell_membrane: "segmentation_marker",
  segmentation_marker: "segmentation_marker",
  target_species: "target_species",
  recommended: "recommended",
  secondary_antibody: "secondary_antibody",
};

const YES_NO_COLUMNS = ["recombinant", "core_panel", "senescence_specific", "recommended"];
const BLANK_PLACEHOLDER_COLUMNS = [
  "lot_number",
  "clone_id",
  "isotype",
  "concentration_value",
  "dilution_factor",
  "fluorescent_reporter",
];
const DRAG_FILL_COLUMNS = ["author_orcids", "protocol_doi"];
const REQUIRED_COLUMNS = ["host", "vendor", "catalog_number", "recombinant", "core_panel", "rationale"];

const CONJUGATE_SPELLINGS = {
  uncojugated: "Unconjugated",
  unconjugated: "Unconjugated",
  unconjugate: "Unconjugated",
  no: "Unconjugated",
  none: "Unconjugated",
  oligonucleotide: "Oligonucleotide",
  oligo: "Oligonucleotide",
};
const CLONALITY_SPELLINGS = { monoclonal: "Monoclonal", polyclonal: "Polyclonal" };

// --- Stage 2 vocabulary ---

/** Vendor spellings (lowercase) -> the name released OMAPs use */
const VENDOR_SPELLINGS = {
  "cell signalling": "Cell Signaling Technology",
  "cell signaling": "Cell Signaling Technology",
  "cell signalling technology": "Cell Signaling Technology",
  cst: "Cell Signaling Technology",
  akoya: "Akoya Biosciences",
  novus: "Novus Biologicals",
  thermofisher: "Thermo Fisher Scientific",
  "thermofisher scientific": "Thermo Fisher Scientific",
  "thermo fisher": "Thermo Fisher Scientific",
};
/**
 * Vendors for antibodies whose vendor is given as 'Other'. The RRID and catalog number must both match.
 * `source` says where the vendor name comes from and is written to the Change Log.
 */
const VENDOR_FIXES = [
  { rrid: "AB_322318", catalog: "mca1438", vendor: "Bio-Rad", source: "RRID registry" },
  { rrid: "AB_2864392", catalog: "V2372SAF", vendor: "NSJ Bioreagents", source: "RRID registry" },
  { rrid: "AB_2887613", catalog: "GTX31308", vendor: "GeneTex", source: "RRID registry" },
  { rrid: "AB_1516714", catalog: "221M-14", vendor: "Cell Marque", source: "RRID registry" },
  { rrid: "AB_3752849", catalog: "434R-16", vendor: "Cell Marque", source: "RRID registry" },
  { rrid: "AB_2864401", catalog: "125M", vendor: "Cell Marque", source: "released OMAPs" },
  { rrid: "AB_2864399", catalog: "103R", vendor: "Cell Marque", source: "released OMAPs" },
  { rrid: "AB_2864402", catalog: "156R", vendor: "Cell Marque", source: "released OMAPs" },
  { rrid: "AB_2864397", catalog: "224M", vendor: "Cell Marque", source: "released OMAPs" },
];
const REPORTER_SPELLINGS = { "af75-": "AF750" };
const HOST_SPELLINGS = { "armenian hamster": "Armenian hamster" };

/** Clone IDs the RRID registry (scicrunch.org) spells differently for that antibody. `from` must match exactly. */
const CLONE_FIXES = [
  { rrid: "AB_10562134", from: "epr3776", to: "EPR3776" },
  { rrid: "AB_2943206", from: "epr2537-32", to: "EPR25373-32" },
  { rrid: "AB_2864380", from: "rlGEL/773", to: "rIGEL/773" },
];

/** Approved symbols (genenames.org) for HGNC IDs whose target_symbol was wrong or missing in a draft */
const HGNC_SYMBOLS = { "HGNC:3748": "FLG", "HGNC:20406": "KRT6C" };

// --- Stage 3 HRA conventions ---

/** UBERON labels (ontology lookup service) for the organs in the draft tables */
const UBERON_LABELS = {
  "UBERON:0000059": "large intestine",
  "UBERON:0002048": "lung",
  "UBERON:0002097": "skin of body",
  "UBERON:0002106": "spleen",
  "UBERON:0002370": "thymus",
};

/**
 * Template columns renamed in one table so the processor ignores them (it reads columns by name). The values stay in
 * the sheet for people to read.
 */
const RENAMED_COLUMNS = [
  {
    omapId: "OMAP-43",
    from: "concentration_value",
    to: "stock_concentration",
    reason: "the values are stock concentrations (about 1000 ug/ml), not the working concentration in ug/ml that " +
      "concentration_value holds in released OMAPs; dilution_factor records how they were diluted",
  },
];

// --- Stage 4 SME answers ---

/**
 * Changes the authors asked for in their answers to the review packets (scratch/change-logs/omap-v2.6/sme-questions.csv).
 * A row is found by its omap_id and its RRID as the sheet had it before this run. A cell is changed only if it still
 * holds `from`; if it holds something else (other than `to`), the run flags it instead of overwriting it.
 */
const SME_CELL_FIXES = [
  // SME-019: CD34 is IgG1 lambda and recombinant. In OMAP-39 the isotype went into the BCL2 row (F14) by mistake.
  { omapId: "OMAP-39", rrid: "AB_2864382", column: "isotype", from: "IgG1", to: "IgG1 lambda", sme: "SME-019" },
  { omapId: "OMAP-39", rrid: "AB_2864382", column: "recombinant", from: "N", to: "Y", sme: "SME-019" },
  { omapId: "OMAP-39", rrid: "AB_3287005", column: "isotype", from: "IgG1 Lambda", to: "IgG1 kappa", sme: "SME-019 (undo: entered on the BCL2 row by mistake)" },
  { omapId: "OMAP-40", rrid: "AB_2864382", column: "isotype", from: "IgG1 Lambda", to: "IgG1 lambda", sme: "SME-019" },
  { omapId: "OMAP-40", rrid: "AB_2864382", column: "recombinant", from: "N", to: "Y", sme: "SME-019" },
  // SME-022: MLANA as in OMAP-41
  { omapId: "OMAP-42", rrid: "AB_2335691", column: "vendor", from: "Agilent", to: "Dako", sme: "SME-022" },
  { omapId: "OMAP-42", rrid: "AB_2335691", column: "catalog_number", from: "m719629-2", to: "m7196", sme: "SME-022" },
  { omapId: "OMAP-42", rrid: "AB_2335691", column: "recombinant", from: "Y", to: "N", sme: "SME-022" },
  // SME-024: KRT10 as in OMAP-41 (the lot number is already the same)
  { omapId: "OMAP-42", rrid: "AB_142598", column: "vendor", from: "Thermo Fisher Scientific", to: "Invitrogen", sme: "SME-024" },
  { omapId: "OMAP-42", rrid: "AB_142598", column: "catalog_number", from: "MS611B1", to: "MA1-06319", sme: "SME-024" },
  { omapId: "OMAP-42", rrid: "AB_142598", column: "clone_id", from: "DE-K10", to: "RKSE60", sme: "SME-024" },
  { omapId: "OMAP-42", rrid: "AB_142598", column: "rrid", from: "AB_142598", to: "AB_559753", sme: "SME-024" },
  // SME-026, SME-029: not recombinant
  { omapId: "OMAP-42", rrid: "AB_2750898", column: "recombinant", from: "Y", to: "N", sme: "SME-026" },
  { omapId: "OMAP-42", rrid: "AB_308792", column: "recombinant", from: "Y", to: "N", sme: "SME-029" },
  { omapId: "OMAP-42", rrid: "AB_354386", column: "recombinant", from: "Y", to: "N", sme: "SME-029" },
  { omapId: "OMAP-42", rrid: "AB_2545478", column: "recombinant", from: "Y", to: "N", sme: "SME-029" },
  // SME-028: the filaggrin antibody targets FLG (its UniProt accession P20930 is already FLG's)
  { omapId: "OMAP-42", rrid: "AB_1640512", column: "HGNC_ID", from: "HGNC:33276", to: "HGNC:3748", sme: "SME-028" },
  { omapId: "OMAP-42", rrid: "AB_1640512", column: "target_symbol", from: "FLG2", to: "FLG", sme: "SME-028" },
  // SME-025, SME-026 for OMAP-41: answered by the OMAP-42 authors, who use the same antibodies; the OMAP-41
  // authors approved the changes by email (2026-12-08) and HRA took these two answers as confirmed
  { omapId: "OMAP-41", rrid: "AB_2144612", column: "clonality", from: "Monoclonal", to: "Polyclonal", sme: "SME-025, confirmed by OMAP-42 authors" },
  { omapId: "OMAP-41", rrid: "AB_2144612", column: "clone_id", from: "G657", to: "", sme: "SME-025, confirmed by OMAP-42 authors" },
  { omapId: "OMAP-41", rrid: "AB_2750898", column: "recombinant", from: "Y", to: "N", sme: "SME-026, confirmed by OMAP-42 authors" },
];

/** ORCIDs the authors supplied, inserted after `after` in 'Author ORCID(s)' and in every author_orcids cell */
const SME_ORCID_INSERTS = [
  // SME-001: Fu Gao (third author), checked in the ORCID registry 2026-12-07
  { omapId: "OMAP-43", orcid: "0000-0002-3542-7106", after: "0000-0003-1631-7451", sme: "SME-001" },
];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Values used by released OMAPs */
const KNOWN_METHODS = ["CODEX", "IBEX", "MICS", "Cell DIVE", "CyCIF", "IMC", "SIMS", "MACSima", "Cell DIVE-IBEX", "IMS-CODEX"];
const KNOWN_PRESERVATIONS = ["FFPE", "Fresh frozen", "1% PFA fixed frozen", "4% PFA fixed frozen"];

const ORCID_PATTERN = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
const UNIPROT_PATTERN = /^([OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2})$/;

// ============================================================================
// Menu
// ============================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("OMAP Fixes")
    .addItem("Preview fixes (all tables)", "omapPreviewAllTables")
    .addItem("Apply fixes (all tables)", "omapApplyAllTables")
    .addSeparator()
    .addItem("Preview fixes (selected tables)", "omapPreviewSelectedTables")
    .addItem("Apply fixes (selected tables)", "omapApplySelectedTables")
    .addToUi();
}

function omapPreviewAllTables() {
  runOmapFixes_(readOmapIndex_(), false);
}

function omapApplyAllTables() {
  if (confirmOmapApply_("all tables in the listing")) {
    runOmapFixes_(readOmapIndex_(), true);
  }
}

function omapPreviewSelectedTables() {
  runOmapFixes_(selectedOmapIndexEntries_(), false);
}

function omapApplySelectedTables() {
  const entries = selectedOmapIndexEntries_();
  if (entries.length > 0 && confirmOmapApply_(entries.map((e) => e.filename).join(", "))) {
    runOmapFixes_(entries, true);
  }
}

function confirmOmapApply_(what) {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert(
    "Apply OMAP fixes",
    `This will edit the draft tables for: ${what}.\n\nEvery changed cell is recorded in the ` +
      `"${OMAP_FIX_CONFIG.logSheetName}" tab. Run "Preview fixes" first if you haven't. Continue?`,
    ui.ButtonSet.OK_CANCEL
  );
  return answer === ui.Button.OK;
}

// ============================================================================
// Reading the listing
// ============================================================================

/** The listing tab is the one whose first row has a 'file_id' column */
function getOmapIndexSheet_() {
  const sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  const sheet = sheets.find((s) =>
    s
      .getRange(1, 1, 1, s.getLastColumn() || 1)
      .getValues()[0]
      .includes("file_id")
  );
  if (!sheet) {
    throw new Error("Could not find the listing tab (a tab whose first row has a 'file_id' column).");
  }
  return sheet;
}

/** Turn listing rows into entries: { row, folder, filename, fileId, gid, omapId } */
function readOmapIndex_() {
  const values = getOmapIndexSheet_().getDataRange().getDisplayValues();
  const header = values[0].map((h) => h.trim());
  const cell = (row, name) => (header.indexOf(name) === -1 ? "" : (row[header.indexOf(name)] || "").trim());

  return values
    .slice(1)
    .map((row, i) => ({
      row: i + 2,
      folder: cell(row, "folder"),
      filename: cell(row, "filename"),
      fileId: cell(row, "file_id"),
      gid: cell(row, "gid") || "0",
      // 'OMAP-39-large-intestine-ffpe__LargeIntestine_FFPE_Hickey_updated' -> 'OMAP-39'
      omapId: cell(row, "omap_id") || (cell(row, "filename").match(/^(OMAP-\d+)-/) || [])[1] || "",
    }))
    .filter((entry) => entry.filename && entry.fileId);
}

/** Listing entries for the rows the user has selected on the listing tab */
function selectedOmapIndexEntries_() {
  const indexSheet = getOmapIndexSheet_();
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

  const entries = readOmapIndex_().filter((entry) => selectedRows.has(entry.row));
  if (entries.length === 0) {
    SpreadsheetApp.getUi().alert("The selection does not include any table rows.");
  }
  return entries;
}

// ============================================================================
// Running the fixes
// ============================================================================

/**
 * Preview or apply fixes for the given listing entries, write the report and (when applying) append to the log.
 *
 * @param {object[]} entries - From readOmapIndex_()
 * @param {boolean} apply - false to preview only
 */
function runOmapFixes_(entries, apply) {
  if (entries.length === 0) {
    return;
  }

  const started = new Date();
  const run = {
    id: Utilities.formatDate(started, "UTC", "yyyyMMdd-HHmmss"),
    time: started,
    user: Session.getActiveUser().getEmail() || "unknown",
  };
  const report = [];
  const skipped = [];
  let logged = 0;

  for (const entry of entries) {
    if (Date.now() - started.getTime() > OMAP_FIX_CONFIG.maxRuntimeMs) {
      skipped.push(entry.filename);
      continue;
    }

    SpreadsheetApp.getActiveSpreadsheet().toast(`Checking ${entry.filename}...`, "OMAP Fixes", 5);
    try {
      const result = fixOmapTable_(entry, apply);
      report.push(...result.rows);
      // Log each table as soon as it is done, so the log is right even if a later table fails
      logged += appendChangeLog_(entry, result.applied, run);
    } catch (error) {
      report.push(omapReportRow_(entry, { row: -1, col: -1, rule: String(error.message || error) }, "error"));
    }
  }

  writeOmapReport_(report, apply, skipped, logged);
}

/** Open one draft table, work out its changes, and (if apply is true) write them */
function fixOmapTable_(entry, apply) {
  const spreadsheet = SpreadsheetApp.openById(entry.fileId);
  const sheet = spreadsheet.getSheets().find((s) => String(s.getSheetId()) === entry.gid);
  if (!sheet) {
    throw new Error(`No tab with gid ${entry.gid} in this spreadsheet`);
  }

  const range = sheet.getDataRange();
  const values = range.getDisplayValues();
  const formulas = range.getFormulas();

  const { changes, flags } = findOmapFixes(values, entry, OMAP_FIX_CONFIG);
  const rows = [];
  const applied = [];

  for (const change of changes) {
    const { row, col } = change;
    if (formulas[row][col]) {
      rows.push(omapReportRow_(entry, change, "skipped: cell has a formula"));
      continue;
    }
    if (apply) {
      const cell = sheet.getRange(row + 1, col + 1);
      if (change.newValue === "") {
        cell.clearContent();
      } else {
        // Store as plain text so Sheets never reinterprets an ID or lot number as a number or date
        cell.setNumberFormat("@").setValue(change.newValue);
      }
      applied.push(change);
    }
    rows.push(omapReportRow_(entry, change, apply ? "applied" : "preview"));
  }

  for (const flag of flags) {
    rows.push(omapReportRow_(entry, flag, "needs review"));
  }

  if (rows.length === 0) {
    rows.push(omapReportRow_(entry, { row: -1, col: -1, rule: "no issues found" }, "ok"));
  }
  return { rows, applied };
}

// ============================================================================
// Finding fixes (pure functions: no Sheets calls, so they can be tested outside Apps Script)
// ============================================================================

/**
 * Work out the changes and flags for one OMAP table.
 *
 * @param {string[][]} values - The table's cell values (display values), row by row
 * @param {{ omapId?: string }} entry - Listing entry; omapId (e.g. 'OMAP-39') is optional
 * @param {{ clearNotesBelowTable: boolean, defaultVersion: string, releaseDate: string }} config
 * @returns {{ changes: object[], flags: object[] }} each item is
 *   { row, col, header, label, rule, oldValue, newValue? } with 0-based row/col
 */
function findOmapFixes(values, entry, config) {
  const changes = [];
  const flags = [];
  const omapId = /^OMAP-\d+$/.test(entry.omapId || "") ? entry.omapId : "";
  if (entry.omapId && !omapId) {
    flags.push({ row: 0, col: 0, header: "", rule: `listing omap_id '${entry.omapId}' is not like 'OMAP-39'; ignored` });
  }

  const headerRow = values.findIndex((row) => String(row[0]).trim() === "omap_id");
  if (headerRow === -1) {
    flags.push({ row: 0, col: 0, header: "", rule: "no header row starting with 'omap_id' found", oldValue: "" });
    return { changes, flags };
  }

  // A cell's change is the result of all rules that apply to it, in order
  const edits = new Map();
  const current = (r, c) => (edits.has(`${r},${c}`) ? edits.get(`${r},${c}`).value : String(values[r][c] || ""));
  const edit = (r, c, newValue, rule, stage) => {
    if (newValue === current(r, c)) return;
    const item = edits.get(`${r},${c}`) || { rules: [], stages: [] };
    item.value = newValue;
    item.rules.push(rule);
    item.stages.push(stage || STAGE_1);
    edits.set(`${r},${c}`, item);
  };
  const flag = (r, c, header, rule, label) =>
    flags.push({ row: r, col: c, header, rule, oldValue: r >= 0 && c >= 0 ? current(r, c) : "", label: label || "" });

  // --- Column headers ---
  const rawHeaders = values[headerRow].map((h) => String(h));
  const renames = RENAMED_COLUMNS.filter((f) => f.omapId === omapId);
  const headers = rawHeaders.map((raw, c) => {
    const trimmed = raw.trim();
    if (c < OMAP_COLUMNS.length) {
      const rename = renames.find((f) => f.from === OMAP_COLUMNS[c] && (trimmed === f.from || trimmed === f.to));
      if (rename) {
        edit(headerRow, c, rename.to, `column renamed so the processor ignores it: ${rename.reason}`, STAGE_3);
        return rename.to;
      }
      if (trimmed !== OMAP_COLUMNS[c]) {
        flag(headerRow, c, trimmed, `column ${c + 1} should be '${OMAP_COLUMNS[c]}'`);
      } else {
        edit(headerRow, c, trimmed, "trim whitespace");
      }
      return trimmed;
    }
    const simplified = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    const name = OMAP_OPTIONAL_COLUMNS[simplified];
    if (name) {
      edit(headerRow, c, name, "standard optional column name");
      return name;
    }
    if (trimmed) {
      flag(headerRow, c, trimmed, "column is not in the OMAP template (ignored by the processor)");
    }
    return trimmed;
  });
  const col = (name) => headers.indexOf(name);

  // --- Rows of the table ---
  const isBlank = (r) => values[r].every((cell) => !String(cell).trim());
  const isAntibody = (r) =>
    ["rrid", "cycle_number", "method"].some((name) => col(name) !== -1 && String(values[r][col(name)]).trim());
  const tableRows = [];
  for (let r = headerRow + 1; r < values.length; r++) {
    if (!isBlank(r)) tableRows.push(r);
  }
  const dataRows = tableRows.filter(isAntibody);
  const lastDataRow = dataRows.length ? dataRows[dataRows.length - 1] : headerRow;
  const label = (r) =>
    [values[r][col("target_symbol")], values[r][col("rrid")]]
      .map((v) => String(v || "").trim())
      .filter((v) => v)
      .join(" / ");

  // Notes under the table (e.g. the LEGEND block)
  for (const r of tableRows.filter((row) => !isAntibody(row))) {
    if (r < lastDataRow) {
      flag(r, 0, "", "row inside the table has no rrid, cycle_number or method");
    } else if (config.clearNotesBelowTable) {
      values[r].forEach((cell, c) => {
        if (String(cell).trim()) edit(r, c, "", "clear notes below the table");
      });
    } else {
      flag(r, 0, "", "notes below the table would be read as an antibody row");
    }
  }

  // --- Header block above the table ---
  const meta = {};
  for (let r = 1; r < headerRow; r++) {
    const key = String(values[r][0]).trim().replace(/:$/, "").trim().toLowerCase();
    if (!key) continue;
    meta[key] = r;
    edit(r, 1, current(r, 1).trim(), "trim whitespace");
    if (/orcid/.test(key)) {
      const fixed = normalizeOrcidList(current(r, 1));
      if (fixed !== null) edit(r, 1, fixed, "ORCID format");
    }
  }
  const metaValue = (key) => (key in meta ? current(meta[key], 1) : "");

  // Stage 4: ORCIDs supplied by the authors
  const orcidInserts = SME_ORCID_INSERTS.filter((f) => f.omapId === omapId);
  const insertOrcids = (text) => {
    const ids = text.split(";").map((s) => s.trim()).filter((s) => s);
    for (const f of orcidInserts) {
      const at = ids.indexOf(f.after);
      if (at !== -1 && !ids.includes(f.orcid)) ids.splice(at + 1, 0, f.orcid);
    }
    return ids.join("; ");
  };
  const orcidRule = (text) =>
    `ORCID from the authors (${orcidInserts.filter((f) => !text.includes(f.orcid)).map((f) => f.sme).join(", ")})`;
  if (orcidInserts.length && "author orcid(s)" in meta) {
    const text = metaValue("author orcid(s)");
    edit(meta["author orcid(s)"], 1, insertOrcids(text), orcidRule(text), STAGE_4);
  }

  // Stage 2: one way of writing author lists and dates
  if ("author name(s)" in meta) {
    const fixed = fixNameList(metaValue("author name(s)"));
    if (fixed) edit(meta["author name(s)"], 1, fixed, "names separated with '; '", STAGE_2);
  }
  if ("date" in meta) {
    const fixed = fixDate(metaValue("date"));
    if (fixed) edit(meta["date"], 1, fixed, "date format", STAGE_2);
    // Stage 3: every table in a release carries the release date
    if (config.releaseDate) edit(meta["date"], 1, config.releaseDate, "release date", STAGE_3);
  }
  const splitList = (text) => text.split(/[;,]/).map((s) => s.trim()).filter((s) => s);

  if ("version number" in meta && !metaValue("version number") && config.defaultVersion) {
    edit(meta["version number"], 1, config.defaultVersion, "version of a new OMAP");
  }
  const title = String(values[0][0] || "");
  if (/^\s*OMAP-(x|n|\?)(?![A-Za-z0-9])/i.test(title)) {
    if (omapId) {
      edit(0, 0, title.trim().replace(/^OMAP-(x|n|\?)/i, omapId), "OMAP number from the listing");
    } else {
      flag(0, 0, "title", "title still has a placeholder OMAP number");
    }
  } else if (!/^\s*OMAP-\d+/.test(title)) {
    flag(0, 0, "title", "title does not start with an OMAP number");
  }

  const authorNames = splitList(metaValue("author name(s)"));
  const authorOrcids = splitList(metaValue("author orcid(s)"));
  if (authorNames.length === 0) {
    flag(meta["author name(s)"] || 0, 1, "Author Name(s)", "no authors");
  } else if (authorNames.length !== authorOrcids.length) {
    flag(meta["author orcid(s)"] || 0, 1, "Author ORCID(s)", `${authorNames.length} author names but ${authorOrcids.length} ORCIDs`);
  }
  if (splitList(metaValue("reviewer(s)")).length === 0) {
    flag(meta["reviewer(s)"] || 0, 1, "Reviewer(s)", "no reviewers");
  } else if (splitList(metaValue("reviewer(s)")).length !== splitList(metaValue("reviewer orcid(s)")).length) {
    flag(meta["reviewer orcid(s)"] || 0, 1, "Reviewer ORCID(s)", "reviewer names and ORCIDs don't line up");
  }
  for (const key of ["author orcid(s)", "reviewer orcid(s)"]) {
    for (const orcid of splitList(metaValue(key))) {
      if (!isValidOrcid(orcid)) flag(meta[key], 1, key, `'${orcid}' is not a valid ORCID`);
    }
  }
  if (!metaValue("date")) flag(meta["date"] || 0, 1, "Date", "no date");
  if ("data doi" in meta && metaValue("data doi")) {
    const fixed = normalizeDoiList(metaValue("data doi"));
    if (fixed === null) {
      flag(meta["data doi"], 1, "Data DOI", "not a DOI");
    } else {
      edit(meta["data doi"], 1, fixed, "DOI as a full link", STAGE_2);
    }
  }
  if (!metaValue("data doi")) flag(meta["data doi"] || 0, 1, "Data DOI", "no Data DOI");

  // --- Cells of each antibody row ---
  for (const r of dataRows) {
    headers.forEach((header, c) => {
      const raw = current(r, c);
      if (!raw) return;
      edit(r, c, raw.trim(), "trim whitespace");
      const value = current(r, c);
      const lower = value.toLowerCase();

      if (YES_NO_COLUMNS.includes(header) && /^(yes|no|y|n)$/i.test(value)) {
        edit(r, c, lower[0].toUpperCase(), "Yes/No to Y/N");
      }
      if (BLANK_PLACEHOLDER_COLUMNS.includes(header) && isBlankPlaceholder(value, header)) {
        edit(r, c, "", "placeholder to blank");
      }
      if (header === "conjugate" && CONJUGATE_SPELLINGS[lower]) {
        edit(r, c, CONJUGATE_SPELLINGS[lower], "conjugate spelling");
      }
      if (header === "clonality" && CLONALITY_SPELLINGS[lower]) {
        edit(r, c, CLONALITY_SPELLINGS[lower], "capitalization");
      }
      if (header === "host" && /^[a-z]/.test(value)) {
        edit(r, c, value[0].toUpperCase() + value.slice(1), "capitalization");
      }
      if (header === "dilution_factor" && /^1\s*[:/]\s*\d+$/.test(value)) {
        edit(r, c, value.replace(/^1\s*[:/]\s*/, ""), "dilution ratio to number");
      }
      if (header === "author_orcids") {
        const fixed = normalizeOrcidList(value);
        if (fixed !== null) edit(r, c, fixed, "ORCID format");
      }

      // Stage 2: vocabulary
      if (header === "vendor" && VENDOR_SPELLINGS[lower]) {
        edit(r, c, VENDOR_SPELLINGS[lower], "vendor name used by released OMAPs", STAGE_2);
      }
      if (header === "vendor" && lower === "other") {
        const cellOf = (name) => (col(name) === -1 ? "" : current(r, col(name)).trim());
        const fix = VENDOR_FIXES.find((f) => f.rrid === cellOf("rrid") && f.catalog === cellOf("catalog_number"));
        if (fix) edit(r, c, fix.vendor, `vendor for ${fix.rrid} / ${fix.catalog} (from ${fix.source})`, STAGE_2);
      }
      if (header === "fluorescent_reporter" && REPORTER_SPELLINGS[lower]) {
        edit(r, c, REPORTER_SPELLINGS[lower], "reporter typo", STAGE_2);
      }
      if (header === "host" && HOST_SPELLINGS[lower]) {
        edit(r, c, HOST_SPELLINGS[lower], "host name used by released OMAPs", STAGE_2);
      }
      if (header === "clone_id") {
        const rrid = col("rrid") === -1 ? "" : current(r, col("rrid")).trim();
        const fix = CLONE_FIXES.find((f) => f.rrid === rrid && f.from === value);
        if (fix) edit(r, c, fix.to, `clone ID as registered for ${rrid}`, STAGE_2);
      }
      if (header === "target_symbol" && col("HGNC_ID") !== -1) {
        const fixed = fixTargetSymbols(value, current(r, col("HGNC_ID")));
        if (fixed) edit(r, c, fixed, "symbol for the row's HGNC ID", STAGE_2);
      }

      // Stage 3: HRA conventions
      if (header === "organ" && col("organ_uberon") !== -1) {
        const fixed = organLabels(value, current(r, col("organ_uberon")));
        if (fixed) edit(r, c, fixed, "organ as the UBERON label", STAGE_3);
      }

      if (header === "protocol_doi") {
        const fixed = normalizeDoiList(value);
        if (fixed !== null) edit(r, c, fixed, "DOI as a full link", STAGE_2);
      }

      if (header === "uniprot_accession_number" && /OMAP-\d+/.test(value)) {
        const fixed = value
          .split(/([,;]\s*)/)
          .map((part) => (UNIPROT_PATTERN.test(part.replace(/OMAP-/g, "")) ? part.replace(/OMAP-/g, "") : part))
          .join("");
        edit(r, c, fixed, "'OMAP-' pasted into UniProt accession");
      }
    });
  }

  // omap_id from the listing
  if (col("omap_id") !== -1) {
    const ids = new Set(dataRows.map((r) => current(r, col("omap_id"))));
    if (omapId) {
      dataRows.forEach((r) => {
        const value = current(r, col("omap_id"));
        if (!value) {
          edit(r, col("omap_id"), omapId, "OMAP number from the listing");
        } else if (value !== omapId) {
          flag(r, col("omap_id"), "omap_id", `omap_id differs from the listing (${omapId})`, label(r));
        }
      });
    } else if (ids.has("")) {
      flag(headerRow, col("omap_id"), "omap_id", "omap_id is empty (start the listing filename with e.g. 'OMAP-39-' to fill it)");
    }
  }

  // Drag-fill damage: a column that counts up by one per row from the first row
  for (const name of DRAG_FILL_COLUMNS) {
    const c = col(name);
    if (c === -1) continue;
    const series = dataRows.map((r) => current(r, c));
    if (isDragFillSeries(series)) {
      dataRows.forEach((r) => edit(r, c, series[0], "drag-fill series reset to first row"));
    }
  }

  // Stage 4: answers from the authors (SME_CELL_FIXES, SME_ORCID_INSERTS)
  if (orcidInserts.length && col("author_orcids") !== -1) {
    for (const r of dataRows) {
      const text = current(r, col("author_orcids"));
      edit(r, col("author_orcids"), insertOrcids(text), orcidRule(text), STAGE_4);
    }
  }
  for (const fix of SME_CELL_FIXES.filter((f) => f.omapId === omapId)) {
    const c = col(fix.column);
    const rows = dataRows.filter((r) => col("rrid") !== -1 && String(values[r][col("rrid")]).trim() === fix.rrid);
    if (c === -1 || rows.length === 0) continue; // already applied (e.g. the RRID itself was changed) or not in this table
    for (const r of rows) {
      const value = current(r, c);
      if (value === fix.from) {
        edit(r, c, fix.to, `answer from the authors (${fix.sme})`, STAGE_4);
      } else if (value !== fix.to) {
        flag(r, c, fix.column, `${fix.sme}: expected '${fix.from}' before changing it to '${fix.to}'; left alone`, label(r));
      }
    }
  }

  // --- Flags on the result ---
  const flagColumn = (name, test, rule) => {
    const c = col(name);
    if (c === -1) return;
    const bad = dataRows.filter((r) => test(current(r, c)));
    if (bad.length > 5) {
      // One line for a problem that runs down the column
      flag(bad[0], c, name, `${rule} (${bad.length} rows, from row ${bad[0] + 1})`);
    } else {
      bad.forEach((r) => flag(r, c, name, rule, label(r)));
    }
  };

  flagColumn("rrid", (v) => !v, "missing RRID");
  flagColumn("rrid", (v) => v && !/^AB_\d+$/.test(v), "RRID is not like 'AB_123456'");
  flagColumn("uniprot_accession_number", (v) => splitList(v).some((id) => !UNIPROT_PATTERN.test(id)), "not a UniProt accession");
  flagColumn("HGNC_ID", (v) => v && splitList(v).some((id) => !/^HGNC:\d+$/.test(id)), "not an HGNC ID like 'HGNC:1787'");
  // Several organs are fine ('UBERON:0002097; UBERON:0002048'); the processor collects them from all rows
  flagColumn("organ_uberon", (v) => !v || splitList(v).some((id) => !/^UBERON:\d{7}$/.test(id)), "not a UBERON ID like 'UBERON:0002048'");
  flagColumn("protocol_doi", (v) => v && normalizeDoiList(v) === null, "not a DOI");
  flagColumn("cycle_number", (v) => !/^\d+$/.test(v), "cycle_number is not a whole number");
  flagColumn("concentration_value", (v) => v && isNaN(Number(v)), "concentration_value is not a plain number");
  flagColumn("dilution_factor", (v) => v && !/^\d+$/.test(v), "dilution_factor is not a whole number");
  flagColumn("method", (v) => !KNOWN_METHODS.includes(v), `method not used by released OMAPs (${KNOWN_METHODS.join(", ")})`);
  flagColumn(
    "tissue_preservation",
    (v) => !KNOWN_PRESERVATIONS.includes(v),
    `tissue_preservation not used by released OMAPs (${KNOWN_PRESERVATIONS.join(", ")})`
  );
  for (const name of YES_NO_COLUMNS) {
    flagColumn(name, (v) => v && !/^[YN]$/.test(v), `${name} is not Y or N`);
  }
  for (const name of REQUIRED_COLUMNS) {
    flagColumn(name, (v) => !v, `${name} is empty`);
  }
  flagColumn("author_orcids", (v) => splitList(v).some((id) => !isValidOrcid(id)), "invalid ORCID");
  if (authorOrcids.length > 0) {
    const expected = authorOrcids.join("; ");
    flagColumn("author_orcids", (v) => splitList(v).join("; ") !== expected, "ORCIDs differ from 'Author ORCID(s)' in the header block");
  }
  for (const name of ["method", "tissue_preservation", "protocol_doi"]) {
    const c = col(name);
    const distinct = [...new Set(dataRows.map((r) => current(r, c)))];
    if (c !== -1 && distinct.length > 1) {
      flag(dataRows[0], c, name, `${distinct.length} different values in this column; the processor uses the first row`);
    }
  }

  // --- Collect the changes ---
  for (const [key, item] of edits) {
    const [r, c] = key.split(",").map(Number);
    const oldValue = String(values[r][c] || "");
    if (item.value === oldValue) continue;
    changes.push({
      row: r,
      col: c,
      header: r === 0 ? "title" : r < headerRow ? String(values[r][0]).trim() : headers[c] || rawHeaders[c].trim(),
      label: r > headerRow && dataRows.includes(r) ? label(r) : "",
      rule: [...new Set(item.rules)].join("; "),
      stage: [...new Set(item.stages)].sort().join("; "),
      oldValue,
      newValue: item.value,
    });
  }
  changes.sort((a, b) => a.row - b.row || a.col - b.col);
  return { changes, flags };
}

/**
 * Normalize a list of ORCIDs: strip 'https://orcid.org/' and join with '; '.
 * Returns null (leave the cell alone) unless every item then looks like an ORCID.
 */
function normalizeOrcidList(text) {
  const items = text
    .split(/[;,]/)
    .map((s) => s.trim().replace(/^https?:\/\/(www\.)?orcid\.org\//i, "").trim())
    .filter((s) => s);
  if (items.length === 0 || !items.every((item) => ORCID_PATTERN.test(item))) {
    return null;
  }
  return items.join("; ");
}

/** True if the ORCID has the right shape and its check digit is right */
function isValidOrcid(orcid) {
  if (!ORCID_PATTERN.test(orcid)) return false;
  const digits = orcid.replace(/-/g, "");
  let total = 0;
  for (const digit of digits.slice(0, 15)) {
    total = (total + Number(digit)) * 2;
  }
  const check = (12 - (total % 11)) % 11;
  return digits[15] === (check === 10 ? "X" : String(check));
}

/**
 * Rewrite 'First Last, First Last' as 'First Last; First Last'. Returns '' (leave alone) if the list already uses
 * ';', has one name, or any part is a single word (which could be 'Last, First' or a suffix like 'Jr.').
 */
function fixNameList(text) {
  if (!text.includes(",") || text.includes(";")) return "";
  const names = text.split(",").map((s) => s.trim());
  if (names.length < 2 || !names.every((name) => /^\S+(\s+\S+)+$/.test(name))) return "";
  return names.join("; ");
}

/**
 * The UBERON labels for a row's organ IDs, keeping the organ cell's own separator, e.g.
 * ('Skin; Lung', 'UBERON:0002097; UBERON:0002048') -> 'skin of body; lung'.
 * Returns '' (leave alone) unless every ID is in UBERON_LABELS and the cell names as many organs as there are IDs.
 */
function organLabels(organText, idText) {
  const ids = idText.split(/[,;]/).map((s) => s.trim()).filter((s) => s);
  const organs = organText.split(/[,;]/).map((s) => s.trim()).filter((s) => s);
  if (ids.length === 0 || ids.length !== organs.length || !ids.every((id) => UBERON_LABELS[id])) return "";
  const separator = (organText.match(/\s*[,;]\s*/) || ["; "])[0];
  return ids.map((id) => UBERON_LABELS[id]).join(separator);
}

/**
 * Write a list of DOIs as full links joined with '; ', e.g. 'dx.doi.org/10.1/a, DOI: 10.2/b' ->
 * 'https://doi.org/10.1/a; https://doi.org/10.2/b'. Returns null (leave the cell alone) unless every item is a DOI.
 */
function normalizeDoiList(text) {
  const items = text
    .split(/[;,]/)
    .map((s) =>
      s
        .trim()
        .replace(/^doi:\s*/i, "")
        .replace(/^(https?:\/\/)?(dx\.)?doi\.org\//i, "")
    )
    .filter((s) => s);
  if (items.length === 0 || !items.every((item) => /^10\.\d{4,9}\/\S+$/.test(item))) {
    return null;
  }
  return items.map((item) => `https://doi.org/${item}`).join("; ");
}

/** Rewrite '7/20/2026' (month/day/year) as 'July 20, 2026'. Returns '' for anything else. */
function fixDate(text) {
  const match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return "";
  const [, month, day, year] = match.map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/**
 * Bring target symbols in line with the row's HGNC IDs, for IDs listed in HGNC_SYMBOLS only.
 *   - one ID, one symbol:    replace a different symbol                  ('FLG2', 'HGNC:3748' -> 'FLG')
 *   - n IDs, n - 1 symbols:  insert the one missing symbol at its ID's position
 * Returns '' when there is nothing to change.
 */
function fixTargetSymbols(symbolText, idText) {
  const ids = idText.split(/[,;]/).map((s) => s.trim()).filter((s) => s);
  const symbols = symbolText.split(/[,;]/).map((s) => s.trim()).filter((s) => s);
  if (ids.length === 1 && symbols.length === 1) {
    const symbol = HGNC_SYMBOLS[ids[0]];
    return symbol && symbol !== symbols[0] ? symbol : "";
  }
  if (ids.length > 1 && symbols.length === ids.length - 1) {
    const missing = ids.filter((id) => HGNC_SYMBOLS[id] && !symbols.includes(HGNC_SYMBOLS[id]));
    if (missing.length !== 1) return "";
    const separator = (symbolText.match(/\s*[,;]\s*/) || [", "])[0];
    symbols.splice(ids.indexOf(missing[0]), 0, HGNC_SYMBOLS[missing[0]]);
    return symbols.join(separator);
  }
  return "";
}

/** True for values that only say "nothing here": 'N/A', 'n/a', 'NA', 'N/A (Polyclonal)', 'Not applicable', '-' */
function isBlankPlaceholder(value, header) {
  if (/^(n\s*\/?\s*a|not applicable|none|-+)\.?(\s*\(.*\))?$/i.test(value)) return true;
  if (header === "clone_id" && /^polyclonal$/i.test(value)) return true;
  return header === "fluorescent_reporter" && /^no$/i.test(value);
}

/**
 * True if the values count up by one per row from the first value, e.g. '.../v1', '.../v2', '.../v3'.
 * Needs at least 3 rows, and every row must fit the series.
 */
function isDragFillSeries(series) {
  const match = String(series[0] || "").match(/^(.*?)(\d+)$/);
  if (!match || series.length < 3) return false;
  const [, prefix, digits] = match;
  return series.every((value, i) => {
    const expected = String(Number(digits) + i);
    return value === prefix + expected.padStart(digits.length, "0");
  });
}

// ============================================================================
// Report and change log
// ============================================================================

const OMAP_REPORT_HEADER = ["Table", "Cell", "Sheet row", "Column", "Antibody", "Stage", "Rule / issue", "Old value", "New value", "Status"];
const OMAP_LOG_HEADER = [
  "Timestamp (UTC)",
  "Run",
  "Stage",
  "Table",
  "Cell",
  "Sheet row",
  "Column",
  "Antibody",
  "Rule",
  "Old value",
  "New value",
  "Changed by",
  "SME status",
  "SME notes",
];

/** Column number (0-based) to letters: 0 -> 'A', 26 -> 'AA' */
function columnLetter(col) {
  let letters = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

/** A1 name of an item's cell, or '' for table-level items */
function omapCellName_(item) {
  return item.row >= 0 && item.col >= 0 ? `${columnLetter(item.col)}${item.row + 1}` : "";
}

/** Link straight to an item's cell in the draft table */
function omapCellLink_(entry, item) {
  const a1 = omapCellName_(item);
  const url = `https://docs.google.com/spreadsheets/d/${entry.fileId}/edit#gid=${entry.gid}${a1 ? `&range=${a1}` : ""}`;
  return `=HYPERLINK("${url}", "${a1 || "open"}")`;
}

/** Keep Sheets from reading a logged value as a formula, number or date */
function omapAsText_(value) {
  const text = value === undefined || value === null ? "" : String(value);
  return text === "" ? "" : "'" + text;
}

function omapReportRow_(entry, item, status) {
  return [
    entry.filename,
    omapCellLink_(entry, item),
    item.row >= 0 ? item.row + 1 : "",
    item.header || "",
    item.label || "",
    item.stage || "",
    item.rule || "",
    omapAsText_(item.oldValue),
    item.newValue === undefined ? "" : item.newValue === "" ? "(blank)" : omapAsText_(item.newValue),
    status,
  ];
}

/** Append one row per applied change to the permanent change log. Returns the number of rows added. */
function appendChangeLog_(entry, applied, run) {
  if (applied.length === 0) {
    return 0;
  }
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(OMAP_FIX_CONFIG.logSheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(OMAP_FIX_CONFIG.logSheetName);
    sheet.getRange(1, 1, 1, OMAP_LOG_HEADER.length).setValues([OMAP_LOG_HEADER]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }

  const timestamp = Utilities.formatDate(run.time, "UTC", "yyyy-MM-dd HH:mm:ss");
  const rows = applied.map((change) => [
    timestamp,
    run.id,
    change.stage,
    entry.filename,
    omapCellLink_(entry, change),
    change.row + 1,
    change.header || "",
    change.label || "",
    change.rule,
    omapAsText_(change.oldValue),
    change.newValue === "" ? "(blank)" : omapAsText_(change.newValue),
    run.user,
    "",
    "",
  ]);
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, OMAP_LOG_HEADER.length).setValues(rows);
  return rows.length;
}

/** Write the last run's findings to the report tab, replacing what was there */
function writeOmapReport_(rows, apply, skipped, logged) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(OMAP_FIX_CONFIG.reportSheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(OMAP_FIX_CONFIG.reportSheetName);
  }
  sheet.clear();

  const count = (status) => rows.filter((row) => row[row.length - 1] === status).length;
  const summary = [
    `${apply ? "Applied" : "Preview"} - ${new Date().toISOString()}`,
    `${count(apply ? "applied" : "preview")} ${apply ? "changes made" : "changes to make"}`,
    `${count("needs review")} need review`,
    `${count("error")} errors`,
    apply ? `${logged} rows added to "${OMAP_FIX_CONFIG.logSheetName}"` : "nothing was changed",
    skipped.length ? `NOT CHECKED (ran out of time, run again on these): ${skipped.join(", ")}` : "",
  ];
  sheet.getRange(1, 1, 1, summary.length).setValues([summary]);
  sheet.getRange(2, 1, 1, OMAP_REPORT_HEADER.length).setValues([OMAP_REPORT_HEADER]).setFontWeight("bold");
  if (rows.length > 0) {
    sheet.getRange(3, 1, rows.length, OMAP_REPORT_HEADER.length).setValues(rows);
  }
  sheet.setFrozenRows(2);
  spreadsheet.setActiveSheet(sheet);
  spreadsheet.toast(summary.filter((s) => s).slice(1).join("; "), "OMAP Fixes", 10);
}
