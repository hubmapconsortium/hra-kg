/**
 * Fill the HGNC_ID column of OMAP-43 (43-murine-immune-codex, a mouse panel) with mouse gene IDs from MGI
 * (Mouse Genome Informatics). The processor reads gene IDs from HGNC_ID, and "Not Applicable" breaks enrichment.
 *
 * The IDs come from each row's uniprot_accession_number, via the MGI cross-references on the UniProt record
 * (rest.uniprot.org, 2026-12-09), checked against MGI's MRK_SwissProt_TrEMBL.rpt and MRK_List2.rpt
 * (informatics.jax.org/downloads/reports, 2026-12-09). "source" says which:
 *   - "UniProt + MGI": UniProt and MGI's own report agree.
 *   - "UniProt": only UniProt links the accession to these genes (MGI's report lists other H2B accessions for them).
 *   - "manual": UniProt has no MGI link (immunoglobulin / TCR constant regions); genes chosen by name.
 * Rows with a note need the authors' review in particular.
 *
 * Install in the OMAP draft index sheet (Extensions > Apps Script, add a file, paste, save):
 *   https://docs.google.com/spreadsheets/d/1M2K3cgv4O0IaXjIPa8UaQ227n7VhAoovlEU2dOJB8nw
 * This file has no onOpen (the other scripts in that project own the menus). In the Apps Script editor, pick
 * the function and click Run:
 *   - previewOmap43MgiIds: lists what would change in the "MGI Report" tab; changes nothing.
 *   - applyOmap43MgiIds: writes the IDs, appends each change to the "Change Log" tab (so
 *     jobs/pull-omap-drafts.sh imports it as an apps-script change), then rewrites the report.
 *
 * A cell is written only if it is blank or "Not Applicable". A cell that already holds the same IDs is left alone;
 * any other value is reported as a conflict and not touched. The report tab doubles as the review sheet for the
 * authors: one row per antibody, with the gene symbols, source and notes.
 */

const MGI_TABLE = {
  name: "43-murine-immune-codex",
  fileId: "1vBtOKylaTSW1tdjnmVk1_dSeUllN0zFAkdD03f2u3gQ",
  gid: "915679111",
};

const MGI_CONFIG = {
  reportSheetName: "MGI Report",
  logSheetName: "Change Log",
  stage: "mouse gene IDs",
  column: "HGNC_ID",
  /** Values treated as empty and replaced */
  placeholders: ["", "not applicable", "n/a", "na"],
  separator: ", ",
};

/** UniProt accession -> MGI gene IDs (with symbols, the targets that use it, provenance and review notes) */
const MGI_BY_UNIPROT = {
  E9PVX6: { ids: ["MGI:106035"], symbols: ["Mki67"], targets: ["Ki67"], source: "UniProt + MGI", note: "" },
  P01731: { ids: ["MGI:88346"], symbols: ["Cd8a"], targets: ["CD8a"], source: "UniProt + MGI", note: "" },
  P01831: { ids: ["MGI:98747"], symbols: ["Thy1"], targets: ["CD90.2"], source: "UniProt + MGI", note: "" },
  P01852: { ids: ["MGI:4439726", "MGI:4835227"], symbols: ["Trbc1", "Trbc2"], targets: ["TCRb"], source: "manual", note: "No MGI link on the UniProt record (constant region entry); TCR beta constant region is encoded by Trbc1 and Trbc2, so both are listed" },
  P01872: { ids: ["MGI:96448"], symbols: ["Ighm"], targets: ["IgM"], source: "UniProt + MGI", note: "" },
  P01882: { ids: ["MGI:96447"], symbols: ["Ighd"], targets: ["IgD"], source: "manual", note: "No MGI link on the UniProt record (constant region entry); Ighd = immunoglobulin heavy constant delta, by gene name" },
  P02340: { ids: ["MGI:98834"], symbols: ["Trp53"], targets: ["p53"], source: "UniProt + MGI", note: "" },
  P05555: { ids: ["MGI:96607"], symbols: ["Itgam"], targets: ["CD11b"], source: "UniProt + MGI", note: "" },
  P06332: { ids: ["MGI:88335"], symbols: ["Cd4"], targets: ["CD4"], source: "UniProt + MGI", note: "" },
  P06800: { ids: ["MGI:97810"], symbols: ["Ptprc"], targets: ["CD45", "CD45R/B220"], source: "UniProt + MGI", note: "CD45 and CD45R/B220 share this accession: B220 is an isoform of CD45 (Ptprc)" },
  P10853: { ids: ["MGI:2448383", "MGI:2448388", "MGI:2448403", "MGI:2448407"], symbols: ["H2bc7", "H2bc11", "H2bc13", "H2bc15"], targets: ["H2BK120"], source: "UniProt", note: "UniProt links this accession to these genes; the MGI UniProt report does not list it" },
  P13379: { ids: ["MGI:88340"], symbols: ["Cd5"], targets: ["CD5"], source: "UniProt + MGI", note: "" },
  P13405: { ids: ["MGI:97874"], symbols: ["Rb1"], targets: ["Rb"], source: "UniProt + MGI", note: "" },
  P14220: { ids: ["MGI:95880"], symbols: ["Gypa"], targets: ["Ter119"], source: "UniProt + MGI", note: "Ter119 antigen is associated with glycophorin A (Gypa); following the UniProt accession given" },
  P14733: { ids: ["MGI:96795"], symbols: ["Lmnb1"], targets: ["LaminB1"], source: "UniProt + MGI", note: "" },
  P15379: { ids: ["MGI:88338"], symbols: ["Cd44"], targets: ["CD44"], source: "UniProt + MGI", note: "" },
  P18468: { ids: ["MGI:95901"], symbols: ["H2-Eb1"], targets: ["MHC II"], source: "UniProt + MGI", note: "MHC II antibodies often recognize I-A and I-E; this accession is the I-E beta chain (H2-Eb1) only" },
  P19070: { ids: ["MGI:88489"], symbols: ["Cr2"], targets: ["CD21/35"], source: "UniProt + MGI", note: "" },
  P22646: { ids: ["MGI:88332"], symbols: ["Cd3e"], targets: ["CD3"], source: "UniProt + MGI", note: "" },
  P24807: { ids: ["MGI:88323"], symbols: ["Cd24a"], targets: ["CD24"], source: "UniProt + MGI", note: "" },
  P25918: { ids: ["MGI:88319"], symbols: ["Cd19"], targets: ["CD19"], source: "UniProt + MGI", note: "" },
  P27661: { ids: ["MGI:102688"], symbols: ["H2ax"], targets: ["gH2AX"], source: "UniProt + MGI", note: "" },
  P35461: { ids: ["MGI:109440"], symbols: ["Ly6g"], targets: ["Ly6g"], source: "UniProt + MGI", note: "" },
  P39689: { ids: ["MGI:104556"], symbols: ["Cdkn1a"], targets: ["p21"], source: "UniProt + MGI", note: "" },
  P43277: { ids: ["MGI:107502"], symbols: ["H1f3"], targets: ["H1.3/4"], source: "UniProt + MGI", note: "Target is H1.3/4 but the accession is H1.3 only; H1.4 (H1f4) would need a second accession" },
  P51480: { ids: ["MGI:104738"], symbols: ["Cdkn2a"], targets: ["p16"], source: "UniProt + MGI", note: "" },
  P56528: { ids: ["MGI:107474"], symbols: ["Cd38"], targets: ["CD38"], source: "UniProt + MGI", note: "" },
  P62806: { ids: ["MGI:2140113", "MGI:2448419", "MGI:2448420", "MGI:2448421", "MGI:2448423", "MGI:2448425", "MGI:2448427", "MGI:2448432", "MGI:2448436", "MGI:2448439", "MGI:2448441", "MGI:2448443"], symbols: ["H4c14", "H4c1", "H4c2", "H4c3", "H4c4", "H4c6", "H4c8", "H4c9", "H4c11", "H4c12", "H4c17", "H4c16"], targets: ["H4K16ac", "H4K20me3"], source: "UniProt + MGI", note: "" },
  P68433: { ids: ["MGI:2145541", "MGI:2448349", "MGI:2448350", "MGI:2668828"], symbols: ["H3c8", "H3c10", "H3c11", "H3c1"], targets: ["H3K27ac", "H3K36me3", "H3K4me3", "H3K9me3", "H3S10ph", "H3S28ph"], source: "UniProt + MGI", note: "" },
  P70399: { ids: ["MGI:1351320"], symbols: ["Trp53bp1"], targets: ["53BP1"], source: "UniProt + MGI", note: "" },
  Q04857: { ids: ["MGI:88459"], symbols: ["Col6a1"], targets: ["ER-TR7"], source: "UniProt + MGI", note: "ER-TR7 is reported to recognize collagen VI; following the UniProt accession given" },
  Q08481: { ids: ["MGI:97537"], symbols: ["Pecam1"], targets: ["CD31"], source: "UniProt + MGI", note: "" },
  Q61739: { ids: ["MGI:96605"], symbols: ["Itga6"], targets: ["CD49f"], source: "UniProt + MGI", note: "" },
  Q62230: { ids: ["MGI:99668"], symbols: ["Siglec1"], targets: ["CD169"], source: "UniProt + MGI", note: "" },
  Q62351: { ids: ["MGI:98822"], symbols: ["Tfrc"], targets: ["CD71"], source: "UniProt + MGI", note: "" },
  Q99JW5: { ids: ["MGI:106653"], symbols: ["Epcam"], targets: ["EpCAM"], source: "UniProt + MGI", note: "" },
  Q9QXH4: { ids: ["MGI:96609"], symbols: ["Itgax"], targets: ["CD11c"], source: "UniProt + MGI", note: "" },
};

function previewOmap43MgiIds() {
  runMgiIds_(false);
}

function applyOmap43MgiIds() {
  runMgiIds_(true);
}

// ============================================================================
// Pure logic (no Apps Script services: tested in Node)
// ============================================================================

/**
 * Work out the changes to make in the table.
 * @param {string[][]} values the sheet's display values
 * @returns {{ column: number, rows: object[], error?: string }} column is 0-based; each row has
 *   row (0-based), target, rrid, uniprot, oldValue, newValue, symbols, source, note and
 *   status: "change", "unchanged", "conflict" (some other value is there) or "error" (no mapping)
 */
function planMgiIds(values, map, config) {
  const headerRow = values.findIndex((r) => String(r[0]).trim() === "omap_id");
  if (headerRow === -1) {
    return { column: -1, rows: [], error: "no 'omap_id' header row" };
  }
  const header = values[headerRow].map((h) => String(h).trim());
  const col = (name) => header.indexOf(name);
  const missing = [config.column, "uniprot_accession_number", "rrid"].filter((name) => col(name) === -1);
  if (missing.length) {
    return { column: -1, rows: [], error: `missing column(s): ${missing.join(", ")}` };
  }
  const cell = (r, name) => (col(name) === -1 ? "" : String(values[r][col(name)] === undefined ? "" : values[r][col(name)]).trim());
  const rows = [];
  for (let r = headerRow + 1; r < values.length; r++) {
    if (!cell(r, "rrid")) {
      continue;
    }
    const uniprot = cell(r, "uniprot_accession_number");
    const oldValue = cell(r, config.column);
    const entry = map[uniprot];
    const base = { row: r, target: cell(r, "target_symbol"), rrid: cell(r, "rrid"), uniprot, oldValue };
    if (!entry) {
      rows.push({ ...base, newValue: "", symbols: "", source: "", note: "no MGI mapping for this accession", status: "error" });
      continue;
    }
    const newValue = entry.ids.join(config.separator);
    const same = sameIds_(oldValue, entry.ids);
    const status = same ? "unchanged" : config.placeholders.includes(oldValue.toLowerCase()) ? "change" : "conflict";
    rows.push({
      ...base,
      newValue,
      symbols: entry.symbols.join(config.separator),
      source: entry.source,
      note: entry.note,
      status,
    });
  }
  return { column: col(config.column), rows };
}

function sameIds_(value, ids) {
  const have = value.split(/[,;]/).map((s) => s.trim()).filter((s) => s).sort();
  const want = ids.slice().sort();
  return have.length === want.length && have.every((id, i) => id === want[i]);
}

/** Column number (0-based) to letters: 0 -> 'A', 26 -> 'AA' */
function mgiColumnLetter_(col) {
  let letters = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

// ============================================================================
// Sheets
// ============================================================================

/** The table's filename in the index listing (its tab with a 'file_id' column), or the DO name */
function mgiTableFilename_() {
  for (const sheet of SpreadsheetApp.getActiveSpreadsheet().getSheets()) {
    const values = sheet.getDataRange().getDisplayValues();
    const header = (values[0] || []).map((h) => String(h).trim());
    const idCol = header.indexOf("file_id");
    const nameCol = header.indexOf("filename");
    if (idCol !== -1 && nameCol !== -1) {
      const row = values.find((r) => String(r[idCol]).trim() === MGI_TABLE.fileId);
      if (row) {
        return String(row[nameCol]).trim();
      }
    }
  }
  return MGI_TABLE.name;
}

function runMgiIds_(apply) {
  const sheet = SpreadsheetApp.openById(MGI_TABLE.fileId)
    .getSheets()
    .find((s) => String(s.getSheetId()) === MGI_TABLE.gid);
  if (!sheet) {
    throw new Error(`no tab with gid ${MGI_TABLE.gid} in ${MGI_TABLE.fileId}`);
  }
  const values = sheet.getDataRange().getDisplayValues();
  const plan = planMgiIds(values, MGI_BY_UNIPROT, MGI_CONFIG);
  if (plan.error) {
    throw new Error(plan.error);
  }
  const filename = mgiTableFilename_();
  const run = {
    id: Utilities.formatDate(new Date(), "UTC", "yyyyMMdd-HHmmss") + "-mgi",
    time: new Date(),
    user: Session.getActiveUser().getEmail() || "unknown",
  };
  const letter = mgiColumnLetter_(plan.column);
  const link = (r) => {
    const a1 = letter + (r + 1);
    const url = `https://docs.google.com/spreadsheets/d/${MGI_TABLE.fileId}/edit#gid=${MGI_TABLE.gid}&range=${a1}`;
    return `=HYPERLINK("${url}", "${a1}")`;
  };

  const logRows = [];
  const report = plan.rows.map((p) => {
    let status = p.status;
    if (p.status === "change") {
      status = apply ? "applied" : "preview";
      if (apply) {
        sheet.getRange(p.row + 1, plan.column + 1).setValue(p.newValue);
        logRows.push([
          Utilities.formatDate(run.time, "UTC", "yyyy-MM-dd HH:mm:ss"),
          run.id,
          MGI_CONFIG.stage,
          filename,
          link(p.row),
          p.row + 1,
          MGI_CONFIG.column,
          [p.target, p.rrid].filter((v) => v).join(" / "),
          `MGI gene ID(s) for UniProt ${p.uniprot} (${p.symbols}); source: ${p.source}` + (p.note ? `; ${p.note}` : ""),
          p.oldValue === "" ? "" : "'" + p.oldValue,
          "'" + p.newValue,
          run.user,
          "",
          "",
        ]);
      }
    }
    return [link(p.row), p.target, p.rrid, p.uniprot, p.oldValue, p.newValue, p.symbols, p.source, p.note, status];
  });

  if (apply && logRows.length) {
    const log = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MGI_CONFIG.logSheetName);
    if (!log) {
      throw new Error(`IDs were written but there is no "${MGI_CONFIG.logSheetName}" tab to log them in`);
    }
    log.getRange(log.getLastRow() + 1, 1, logRows.length, logRows[0].length).setValues(logRows);
  }
  writeMgiReport_(report, apply, filename, logRows.length);
}

function writeMgiReport_(rows, apply, filename, logged) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(MGI_CONFIG.reportSheetName) || spreadsheet.insertSheet(MGI_CONFIG.reportSheetName);
  sheet.clear();
  const count = (status) => rows.filter((row) => row[9] === status).length;
  const summary = [
    `${apply ? "Applied" : "Preview"} - ${new Date().toISOString()}`,
    filename,
    `${count(apply ? "applied" : "preview")} ${apply ? "cells written" : "cells to write"}`,
    `${count("unchanged")} already set`,
    `${count("conflict")} conflicts (left alone)`,
    `${count("error")} errors`,
    apply ? `${logged} rows added to "${MGI_CONFIG.logSheetName}"` : "nothing was changed",
  ];
  const header = ["Cell", "Target", "RRID", "UniProt", "Old value", "MGI ID(s)", "Gene symbol(s)", "Source", "Note", "Status"];
  sheet.getRange(1, 1, 1, summary.length).setValues([summary]);
  sheet.getRange(2, 1, 1, header.length).setValues([header]).setFontWeight("bold");
  if (rows.length > 0) {
    sheet.getRange(3, 1, rows.length, header.length).setValues(rows);
  }
  sheet.setFrozenRows(2);
  spreadsheet.setActiveSheet(sheet);
}
