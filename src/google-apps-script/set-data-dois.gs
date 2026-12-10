/**
 * Fill in the "Data DOI:" row of the HRA v2.6 draft tables (ASCT+B, cell type annotation crosswalks and OMAPs)
 * with the HuBMAP DOIs reserved for them (hra-kg: scratch/reserved-dois.json, and each digital object's
 * metadata.yaml).
 *
 * Install it in each of the three draft index sheets (Extensions > Apps Script, add a file, paste, save, reload):
 *   - ASCT+B drafts: https://docs.google.com/spreadsheets/d/1ER90abGCF84MVdIFl51KEawfuuM5YhUbLCgt2i50nHg
 *   - CTann drafts:  https://docs.google.com/spreadsheets/d/1W2n4XtAClpr0hrpMMKHT15gqGJzX5nsmqtN1rfw6W90
 *   - OMAP drafts:   https://docs.google.com/spreadsheets/d/1M2K3cgv4O0IaXjIPa8UaQ227n7VhAoovlEU2dOJB8nw
 * It adds an "HRA DOIs" menu:
 *   - Preview Data DOIs: lists what would change in the "DOI Report" tab; changes nothing.
 *   - Apply Data DOIs: writes the DOIs, then rewrites the report.
 *
 * Only the tables listed in the current index sheet (its tab with a 'file_id' column) are touched, so the same
 * script works in all three. In the OMAP index, every change is also appended to the "Change Log" tab (the one
 * omap-draft-fixes.gs keeps), so jobs/pull-omap-drafts.sh imports it as an apps-script change.
 *
 * The DOI goes in column B of the first row (within the top 15) whose column A starts with "Data DOI". A cell that
 * already holds the right DOI is left alone; a different DOI (e.g. one copied from the previous version) is replaced.
 */

/** One entry per draft table: the sheet (file id, tab gid; blank gid = first tab) and its reserved DOI */
const DOI_TABLES = [
  { type: "asct-b", name: "anatomical-systems", fileId: "1mRwvNYecTVaZDsg_UYBbOHr9GmKPKqLOTjHUeFdj25U", gid: "2028977062", doi: "https://doi.org/10.48539/HBM756.FGZV.879" },
  { type: "asct-b", name: "blood-vasculature", fileId: "1Au9YFwb7LHRq1ILh2CRwMqmdDTerPdphhJtSjbdkZPI", gid: "13168960", doi: "https://doi.org/10.48539/HBM837.SFMZ.439" },
  { type: "asct-b", name: "bone-marrow", fileId: "1eJQ4x4_p7DREDVf6K81v8_ZRbxM-2Y8i5vd7yOyxcDA", gid: "771476671", doi: "https://doi.org/10.48539/HBM723.VJXT.964" },
  { type: "asct-b", name: "allen-brain", fileId: "1Gi9Wkosk7W7DWr0SeLCskeTEkUWUkd_qjjT2CzJywWM", gid: "458370545", doi: "https://doi.org/10.48539/HBM557.CQWB.632" },
  { type: "asct-b", name: "eye", fileId: "1HZ2r1a6HdfZr7gzmI9xqK-f7L4mix3fSoJ47iIe7nEI", gid: "695483621", doi: "https://doi.org/10.48539/HBM964.GNNS.876" },
  { type: "asct-b", name: "fallopian-tube", fileId: "1e2EJPg4RxWSqnCvRIoBlX79LvtdT73VoBerUfHK1aos", gid: "991519552", doi: "https://doi.org/10.48539/HBM963.WXPM.625" },
  { type: "asct-b", name: "kidney", fileId: "1FUM5KcZyC1JC8_Z5ztugnF8MTPbpa5Vin73WdmqtCJI", gid: "988119286", doi: "https://doi.org/10.48539/HBM743.MJQV.789" },
  { type: "asct-b", name: "liver", fileId: "1bjM4AGvuow7uVXCoiX3PLd1QVfMRo8JJaEqKTv36hAk", gid: "1506616348", doi: "https://doi.org/10.48539/HBM836.NQLW.556" },
  { type: "asct-b", name: "lymph-vasculature", fileId: "1eAD6TwI0r1wctnEl-i_cUOJRk84B48HOkn6_jSChSaM", gid: "2087685463", doi: "https://doi.org/10.48539/HBM456.NQPQ.293" },
  { type: "asct-b", name: "mouth", fileId: "1ZkqakhVKIZ-xkM1N-oOu9QNPt5GBDnguLoX9QQSZXEo", gid: "1319158447", doi: "https://doi.org/10.48539/HBM432.DZSS.392" },
  { type: "asct-b", name: "ovary", fileId: "1zcuApn1qXYYgQxxPA4D3_TVEbbSa8xh6RuMCKzC9goQ", gid: "756296951", doi: "https://doi.org/10.48539/HBM856.RQZX.823" },
  { type: "asct-b", name: "pancreas", fileId: "1imreRDq20sjgyz5HrdxDxFKxrcFp23iDVZZarx1j1fI", gid: "1475310058", doi: "https://doi.org/10.48539/HBM432.QVVS.288" },
  { type: "asct-b", name: "peripheral-nervous-system", fileId: "1VYN--9H8tiQLUoYCWHhPUff5ZzvzpVL6kvNGJgOl2rU", gid: "917578386", doi: "https://doi.org/10.48539/HBM522.KSSW.474" },
  { type: "asct-b", name: "placenta", fileId: "1G3_SLCL4Om6AKPj1oFbLzqkw1K6T0VDNXRtr_QOg3ak", gid: "231591207", doi: "https://doi.org/10.48539/HBM527.HMVD.247" },
  { type: "asct-b", name: "skeleton", fileId: "19ZNaCguc1kRv5OFg0bwm3NO2WizvjeecazGoVv7pJKw", gid: "0", doi: "https://doi.org/10.48539/HBM245.LZZW.537" },
  { type: "asct-b", name: "small-intestine", fileId: "1zYuWvou6o629M6CS5bx3L2Kp3qvTbHG9pcWT3EsqbdU", gid: "664239882", doi: "https://doi.org/10.48539/HBM476.NBVL.432" },
  { type: "asct-b", name: "spleen", fileId: "1H6ffZSKjPGd1JR0G5Y8_zb2XfDY1OyJAuVUtf-IJ5s0", gid: "69626346", doi: "https://doi.org/10.48539/HBM576.DRDG.669" },
  { type: "asct-b", name: "ureter", fileId: "1ur0EBDbzTWfy1ArfRolLmPDoDnaazvki_xqPUDT8Q5o", gid: "903779672", doi: "https://doi.org/10.48539/HBM549.WMDV.824" },
  { type: "asct-b", name: "urinary-bladder", fileId: "1HYO0AOkRUjFOS5FPH15VjQ_T7k1_rJsD-PVVHdQR_U8", gid: "1124920209", doi: "https://doi.org/10.48539/HBM654.HFWG.638" },
  { type: "asct-b", name: "uterus", fileId: "1brrwDjaA8DmXBb0pyIF6sCbdEQrj17fl2BY5vcxTAvc", gid: "603441642", doi: "https://doi.org/10.48539/HBM654.KDKV.576" },
  { type: "asct-b", name: "prostate", fileId: "1eDAPn1mi1QdwPB8H11um2b0FKiVi5A9fxlVO1AKizkw", gid: "1738147233", doi: "https://doi.org/10.48539/HBM588.GQZX.995" },
  { type: "asct-b", name: "prostate-female", fileId: "1SQZe4d24Zs9AFHwvqVoxVpqcexye3FqhF473HRVKZww", gid: "1733406032", doi: "https://doi.org/10.48539/HBM347.LQPD.594" },
  { type: "asct-b", name: "urethra-female", fileId: "17NSzcMILHJU54LmCRnEmvQ7UBuolbpHlHFkDop4p5qg", gid: "598979875", doi: "https://doi.org/10.48539/HBM322.QLLX.556" },
  { type: "asct-b", name: "urethra-male", fileId: "1KU0t9C_geFC2QZLuPkR_-JWvpEBMABkG-y0EQ-nTBfc", gid: "740094065", doi: "https://doi.org/10.48539/HBM626.ZGZQ.547" },
  { type: "ctann", name: "celltypist", fileId: "1NYuawhaHIfuvQH99jlWb1C_iat9ig-o-0yRuOMkzwJ0", gid: "", doi: "https://doi.org/10.48539/HBM799.WSHD.289" },
  { type: "ctann", name: "deepcelltypes", fileId: "1xDIMyrsV1QrynKzeYEA0Xbpb6caGiPSNNvAom7DM1NY", gid: "", doi: "https://doi.org/10.48539/HBM337.GFXS.839" },
  { type: "ctann", name: "deepcelltypes-hubmap", fileId: "1_YZy_0qfgI5VWIA0Z1nRt5ZhW1v3XDSBsac_WonlE84", gid: "", doi: "https://doi.org/10.48539/HBM553.LDRW.363" },
  { type: "ctann", name: "frmatch", fileId: "1A7k9LfU7LEZsiRvOXegschSTXxOvuLzl5wX5vfXgHnU", gid: "", doi: "https://doi.org/10.48539/HBM478.TTXG.666" },
  { type: "ctann", name: "pan-human-azimuth", fileId: "1qndA6XH4BVSdyYcCCtpQVpJHV0YuiwCBPQdBPNa6p3I", gid: "", doi: "https://doi.org/10.48539/HBM923.NBSN.553" },
  { type: "ctann", name: "popv", fileId: "1fd_E_Ji1lDMp9jryMjDMQ9ms8Rk30ORon6XQvNMPcT8", gid: "", doi: "https://doi.org/10.48539/HBM674.ZGMJ.643" },
  { type: "ctann", name: "stellar", fileId: "1aCibjUFSMts8Z1N093X-lA-z22RREEuQzm6RkGZmaoY", gid: "", doi: "https://doi.org/10.48539/HBM439.GVCB.382" },
  { type: "ctann", name: "vccf", fileId: "1HopH2HHewNDlLoX-tMi3jlcd2agf9Ybe1gJLXaflLS0", gid: "", doi: "https://doi.org/10.48539/HBM589.NGNC.989" },
  { type: "omap", name: "42-skin-comet", fileId: "1r6Uq1W1lrUvV8UMqATlD7KD1Vm8Ae-hrJ-chgG8tJ1g", gid: "799295493", doi: "https://doi.org/10.48539/HBM273.XNZM.474" },
  { type: "omap", name: "41-skin-lung-ffpe", fileId: "1th0lk3W4GiwcjOTW0RTy41Kvf59jeJYNvWvA_dcpvE8", gid: "90005213", doi: "https://doi.org/10.48539/HBM357.JHWP.424" },
  { type: "omap", name: "40-lung-ffpe", fileId: "1ERXr7k3ZPjMAD0sVMzbAfUwmn_NhZLaCNv0j3i2mXXY", gid: "209093831", doi: "https://doi.org/10.48539/HBM286.GBMQ.323" },
  { type: "omap", name: "39-large-intestine-ffpe", fileId: "1EqVEegLb-uNciS3s-BKEEQzTukINyxJBC13CNF5fk9I", gid: "144991431", doi: "https://doi.org/10.48539/HBM884.NWDF.254" }];

const DOI_CONFIG = {
  reportSheetName: "DOI Report",
  /** OMAP index only: the append-only log kept by omap-draft-fixes.gs */
  logSheetName: "Change Log",
  stage: "release metadata",
  rule: "Data DOI set to the reserved HuBMAP DOI",
  /** How far down to look for the "Data DOI:" row */
  maxMetadataRows: 15,
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("HRA DOIs")
    .addItem("Preview Data DOIs", "previewDataDois")
    .addItem("Apply Data DOIs", "applyDataDois")
    .addToUi();
}

function previewDataDois() {
  runDataDois_(false);
}

function applyDataDois() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert(
    "Apply Data DOIs",
    "Write the reserved DOIs into the 'Data DOI:' row of every table this index lists?",
    ui.ButtonSet.OK_CANCEL
  );
  if (answer === ui.Button.OK) {
    runDataDois_(true);
  }
}

// ============================================================================
// Pure logic (no Apps Script services: tested in Node)
// ============================================================================

/**
 * Work out the change to make in one table.
 * @param {string[][]} values the table's display values (at least the top rows)
 * @param {string} doi the DOI to write
 * @returns {{ row: number, col: number, oldValue: string, newValue: string, status: string }}
 *   row/col are 0-based; status is "change", "replace" (a different DOI was there), "unchanged" or "error"
 */
function planDataDoi(values, doi, maxRows) {
  const limit = Math.min(values.length, maxRows || 15);
  for (let row = 0; row < limit; row++) {
    if (/^\s*data\s+doi/i.test(String(values[row][0] || ""))) {
      const oldValue = String(values[row][1] === undefined ? "" : values[row][1]).trim();
      const status = oldValue === doi ? "unchanged" : oldValue === "" ? "change" : "replace";
      return { row, col: 1, oldValue, newValue: doi, status };
    }
  }
  return { row: -1, col: -1, oldValue: "", newValue: doi, status: "error" };
}

/** Column number (0-based) to letters: 0 -> 'A', 26 -> 'AA' */
function doiColumnLetter_(col) {
  let letters = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

// ============================================================================
// Sheets
// ============================================================================

/** file_id -> filename for the tables the active index sheet lists (null if it has no listing tab) */
function readListing_() {
  for (const sheet of SpreadsheetApp.getActiveSpreadsheet().getSheets()) {
    const values = sheet.getDataRange().getDisplayValues();
    const header = (values[0] || []).map((h) => String(h).trim());
    const idCol = header.indexOf("file_id");
    if (idCol !== -1) {
      const nameCol = header.indexOf("filename");
      const listing = {};
      values.slice(1).forEach((row) => {
        const id = String(row[idCol] || "").trim();
        if (id) {
          listing[id] = nameCol === -1 ? "" : String(row[nameCol] || "").trim();
        }
      });
      return listing;
    }
  }
  return null;
}

function openTableSheet_(table) {
  const spreadsheet = SpreadsheetApp.openById(table.fileId);
  const sheet = table.gid
    ? spreadsheet.getSheets().find((s) => String(s.getSheetId()) === table.gid)
    : spreadsheet.getSheets()[0];
  if (!sheet) {
    throw new Error(`no tab with gid ${table.gid}`);
  }
  return sheet;
}

function runDataDois_(apply) {
  const listing = readListing_();
  const tables = DOI_TABLES.filter((t) => !listing || t.fileId in listing);
  const run = {
    id: Utilities.formatDate(new Date(), "UTC", "yyyyMMdd-HHmmss") + "-dois",
    time: new Date(),
    user: Session.getActiveUser().getEmail() || "unknown",
  };
  const report = [];
  const logRows = [];

  tables.forEach((table) => {
    const filename = (listing && listing[table.fileId]) || table.name;
    let plan;
    try {
      const sheet = openTableSheet_(table);
      const rows = Math.min(sheet.getLastRow(), DOI_CONFIG.maxMetadataRows);
      const values = sheet.getRange(1, 1, Math.max(rows, 1), 2).getDisplayValues();
      plan = planDataDoi(values, table.doi, DOI_CONFIG.maxMetadataRows);
      if (plan.status === "error") {
        report.push([table.type, filename, "", "", table.doi, "error: no 'Data DOI' row in the top rows"]);
        return;
      }
      const a1 = doiColumnLetter_(plan.col) + (plan.row + 1);
      const url = `https://docs.google.com/spreadsheets/d/${table.fileId}/edit#gid=${sheet.getSheetId()}&range=${a1}`;
      const link = `=HYPERLINK("${url}", "${a1}")`;
      let status = plan.status === "unchanged" ? "unchanged" : apply ? "applied" : "preview";
      if (plan.status === "replace") {
        status += " (replaces a different DOI)";
      }
      if (apply && plan.status !== "unchanged") {
        sheet.getRange(plan.row + 1, plan.col + 1).setValue(table.doi);
        logRows.push([
          Utilities.formatDate(run.time, "UTC", "yyyy-MM-dd HH:mm:ss"),
          run.id,
          DOI_CONFIG.stage,
          filename,
          link,
          plan.row + 1,
          "Data DOI:",
          "",
          DOI_CONFIG.rule,
          plan.oldValue === "" ? "" : "'" + plan.oldValue,
          "'" + table.doi,
          run.user,
          "",
          "",
        ]);
      }
      report.push([table.type, filename, link, plan.oldValue, table.doi, status]);
    } catch (error) {
      report.push([table.type, filename, "", "", table.doi, `error: ${error.message}`]);
    }
  });

  const logged = apply && tables.some((t) => t.type === "omap") ? appendDoiLog_(logRows) : 0;
  writeDoiReport_(report, apply, tables.length, logged, listing === null);
}

/** OMAP index: append the applied changes to the Change Log tab (same columns as omap-draft-fixes.gs) */
function appendDoiLog_(rows) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(DOI_CONFIG.logSheetName);
  if (!sheet || rows.length === 0) {
    return 0;
  }
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  return rows.length;
}

function writeDoiReport_(rows, apply, tableCount, logged, noListing) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(DOI_CONFIG.reportSheetName) || spreadsheet.insertSheet(DOI_CONFIG.reportSheetName);
  sheet.clear();
  const count = (prefix) => rows.filter((row) => String(row[5]).startsWith(prefix)).length;
  const summary = [
    `${apply ? "Applied" : "Preview"} - ${new Date().toISOString()}`,
    `${tableCount} tables${noListing ? " (no listing tab found: all tables)" : ""}`,
    `${count(apply ? "applied" : "preview")} ${apply ? "DOIs written" : "DOIs to write"}`,
    `${count("unchanged")} already set`,
    `${count("error")} errors`,
    apply ? `${logged} rows added to "${DOI_CONFIG.logSheetName}"` : "nothing was changed",
  ];
  const header = ["Type", "Table", "Cell", "Old value", "New value", "Status"];
  sheet.getRange(1, 1, 1, summary.length).setValues([summary]);
  sheet.getRange(2, 1, 1, header.length).setValues([header]).setFontWeight("bold");
  if (rows.length > 0) {
    sheet.getRange(3, 1, rows.length, header.length).setValues(rows);
  }
  sheet.setFrozenRows(2);
  spreadsheet.setActiveSheet(sheet);
}
