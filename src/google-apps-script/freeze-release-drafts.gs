/**
 * Freeze the HRA v2.6 draft sheets and start the next ASCT+B / CTann drafts.
 *
 * For every digital object that is new or updated in HRA v2.6 (the v2.6 vs v2.5 diff of
 * digital-objects/collection/hra) this script:
 *   - Freezes the sheet: every tab is protected (whole sheet, no unprotected ranges) so only FREEZE_CONFIG.owner can
 *     edit it. Drive sharing is left alone. (The spreadsheet's Drive owner can always edit protected ranges.)
 *   - ASCT+B tables and CTann crosswalks only:
 *       1. Copies the sheet, before protecting it, to `<name>_v<X.Y+1>_DRAFT` in the same Drive folder. The
 *          copy's "Version Number:" is bumped, and its "Data DOI:" and "Date:" are cleared. It is shared as
 *          "anyone with the link can edit", and every editor of the old draft (plus its owner) is added as an editor.
 *       2. Renames the frozen original `<name>_vX.Y_DRAFT` -> `<name>_vX.Y` (the Drive file, and any tab with that
 *          name).
 *       3. Points the draft index row (filename, file_id and, in the ASCT+B index, gid) at the new draft.
 *   - OMAPs are only frozen.
 *
 * Install it in each of the three draft index sheets, as its own file in the index's Apps Script project:
 *   - ASCT+B drafts: https://docs.google.com/spreadsheets/d/1ER90abGCF84MVdIFl51KEawfuuM5YhUbLCgt2i50nHg
 *   - CTann drafts:  https://docs.google.com/spreadsheets/d/1W2n4XtAClpr0hrpMMKHT15gqGJzX5nsmqtN1rfw6W90
 *   - OMAP drafts:   https://docs.google.com/spreadsheets/d/1M2K3cgv4O0IaXjIPa8UaQ227n7VhAoovlEU2dOJB8nw
 * In the editor, add the Drive API under Services (identifier "Drive"). It is used to add editors without
 * sending them emails. Then save and reload the sheet.
 *
 * The other HRA scripts also define onOpen(), and a project can have only one. If this project already has one,
 * delete the onOpen() below and call addFreezeMenu_() from the existing one.
 *
 * Menu "HRA Release Freeze":
 *   - Preview: writes the "Freeze Report" tab (names, owners, editors to copy, cells to change) and changes nothing.
 *   - Freeze and start next drafts: applies the changes, then rewrites the report.
 *
 * Only the tables the current index lists are touched, so the same file works in all three indexes. Progress is
 * recorded per table in the "Freeze Log" tab, so a run that stops partway (errors, or the 6-minute Apps Script limit)
 * can simply be run again: finished steps are skipped and no second copy is made.
 */

const FREEZE_CONFIG = {
  release: "v2.6",
  /** The only account that may run this script, and the only editor of the frozen sheets */
  owner: "bherr@iu.edu",
  /** Send "shared with you" emails to the old draft's editors when they're added to the new draft */
  notifyEditors: false,
  reportSheetName: "Freeze Report",
  logSheetName: "Freeze Log",
  /** How far down to look for the Version / Data DOI / Date rows */
  maxMetadataRows: 15,
  /** Stop starting new tables after this long; Apps Script kills a run at 6 minutes */
  timeBudgetMs: 4.5 * 60 * 1000,
};

const FREEZE_DESCRIPTION = `Frozen: HRA ${FREEZE_CONFIG.release} release`;

/**
 * The digital objects that are new or updated in HRA v2.6, with the version each was released as and its sheet
 * (file id, table tab gid; blank gid = first tab). Same sheets as set-data-dois.gs, plus OMAP-43.
 */
const FREEZE_TABLES = [
  { type: "asct-b", name: "anatomical-systems", version: "v1.3", fileId: "1mRwvNYecTVaZDsg_UYBbOHr9GmKPKqLOTjHUeFdj25U", gid: "2028977062" },
  { type: "asct-b", name: "blood-vasculature", version: "v1.11", fileId: "1Au9YFwb7LHRq1ILh2CRwMqmdDTerPdphhJtSjbdkZPI", gid: "13168960" },
  { type: "asct-b", name: "bone-marrow", version: "v1.7", fileId: "1eJQ4x4_p7DREDVf6K81v8_ZRbxM-2Y8i5vd7yOyxcDA", gid: "771476671" },
  { type: "asct-b", name: "allen-brain", version: "v1.10", fileId: "1Gi9Wkosk7W7DWr0SeLCskeTEkUWUkd_qjjT2CzJywWM", gid: "458370545" },
  { type: "asct-b", name: "eye", version: "v1.6", fileId: "1HZ2r1a6HdfZr7gzmI9xqK-f7L4mix3fSoJ47iIe7nEI", gid: "695483621" },
  { type: "asct-b", name: "fallopian-tube", version: "v1.6", fileId: "1e2EJPg4RxWSqnCvRIoBlX79LvtdT73VoBerUfHK1aos", gid: "991519552" },
  { type: "asct-b", name: "kidney", version: "v1.9", fileId: "1FUM5KcZyC1JC8_Z5ztugnF8MTPbpa5Vin73WdmqtCJI", gid: "988119286" },
  { type: "asct-b", name: "liver", version: "v1.6", fileId: "1bjM4AGvuow7uVXCoiX3PLd1QVfMRo8JJaEqKTv36hAk", gid: "1506616348" },
  { type: "asct-b", name: "lymph-vasculature", version: "v1.6", fileId: "1eAD6TwI0r1wctnEl-i_cUOJRk84B48HOkn6_jSChSaM", gid: "2087685463" },
  { type: "asct-b", name: "mouth", version: "v1.3", fileId: "1ZkqakhVKIZ-xkM1N-oOu9QNPt5GBDnguLoX9QQSZXEo", gid: "1319158447" },
  { type: "asct-b", name: "ovary", version: "v1.5", fileId: "1zcuApn1qXYYgQxxPA4D3_TVEbbSa8xh6RuMCKzC9goQ", gid: "756296951" },
  { type: "asct-b", name: "pancreas", version: "v1.5", fileId: "1imreRDq20sjgyz5HrdxDxFKxrcFp23iDVZZarx1j1fI", gid: "1475310058" },
  { type: "asct-b", name: "peripheral-nervous-system", version: "v1.4", fileId: "1VYN--9H8tiQLUoYCWHhPUff5ZzvzpVL6kvNGJgOl2rU", gid: "917578386" },
  { type: "asct-b", name: "placenta", version: "v1.4", fileId: "1G3_SLCL4Om6AKPj1oFbLzqkw1K6T0VDNXRtr_QOg3ak", gid: "231591207" },
  { type: "asct-b", name: "skeleton", version: "v1.4", fileId: "19ZNaCguc1kRv5OFg0bwm3NO2WizvjeecazGoVv7pJKw", gid: "0" },
  { type: "asct-b", name: "small-intestine", version: "v1.5", fileId: "1zYuWvou6o629M6CS5bx3L2Kp3qvTbHG9pcWT3EsqbdU", gid: "664239882" },
  { type: "asct-b", name: "spleen", version: "v1.7", fileId: "1H6ffZSKjPGd1JR0G5Y8_zb2XfDY1OyJAuVUtf-IJ5s0", gid: "69626346" },
  { type: "asct-b", name: "ureter", version: "v1.1", fileId: "1ur0EBDbzTWfy1ArfRolLmPDoDnaazvki_xqPUDT8Q5o", gid: "903779672" },
  { type: "asct-b", name: "urinary-bladder", version: "v1.1", fileId: "1HYO0AOkRUjFOS5FPH15VjQ_T7k1_rJsD-PVVHdQR_U8", gid: "1124920209" },
  { type: "asct-b", name: "uterus", version: "v1.4", fileId: "1brrwDjaA8DmXBb0pyIF6sCbdEQrj17fl2BY5vcxTAvc", gid: "603441642" },
  { type: "asct-b", name: "prostate", version: "v1.2", fileId: "1eDAPn1mi1QdwPB8H11um2b0FKiVi5A9fxlVO1AKizkw", gid: "1738147233" },
  { type: "asct-b", name: "prostate-female", version: "v1.0", fileId: "1SQZe4d24Zs9AFHwvqVoxVpqcexye3FqhF473HRVKZww", gid: "1733406032" },
  { type: "asct-b", name: "urethra-female", version: "v1.0", fileId: "17NSzcMILHJU54LmCRnEmvQ7UBuolbpHlHFkDop4p5qg", gid: "598979875" },
  { type: "asct-b", name: "urethra-male", version: "v1.0", fileId: "1KU0t9C_geFC2QZLuPkR_-JWvpEBMABkG-y0EQ-nTBfc", gid: "740094065" },
  { type: "ctann", name: "celltypist", version: "v1.4", fileId: "1NYuawhaHIfuvQH99jlWb1C_iat9ig-o-0yRuOMkzwJ0", gid: "" },
  { type: "ctann", name: "deepcelltypes", version: "v1.3", fileId: "1xDIMyrsV1QrynKzeYEA0Xbpb6caGiPSNNvAom7DM1NY", gid: "" },
  { type: "ctann", name: "deepcelltypes-hubmap", version: "v1.3", fileId: "1_YZy_0qfgI5VWIA0Z1nRt5ZhW1v3XDSBsac_WonlE84", gid: "" },
  { type: "ctann", name: "frmatch", version: "v1.1", fileId: "1A7k9LfU7LEZsiRvOXegschSTXxOvuLzl5wX5vfXgHnU", gid: "" },
  { type: "ctann", name: "pan-human-azimuth", version: "v1.3", fileId: "1qndA6XH4BVSdyYcCCtpQVpJHV0YuiwCBPQdBPNa6p3I", gid: "" },
  { type: "ctann", name: "popv", version: "v1.5", fileId: "1fd_E_Ji1lDMp9jryMjDMQ9ms8Rk30ORon6XQvNMPcT8", gid: "" },
  { type: "ctann", name: "stellar", version: "v1.1", fileId: "1aCibjUFSMts8Z1N093X-lA-z22RREEuQzm6RkGZmaoY", gid: "" },
  { type: "ctann", name: "vccf", version: "v1.3", fileId: "1HopH2HHewNDlLoX-tMi3jlcd2agf9Ybe1gJLXaflLS0", gid: "" },
  { type: "omap", name: "43-murine-immune-codex", version: "v1.0", fileId: "1vBtOKylaTSW1tdjnmVk1_dSeUllN0zFAkdD03f2u3gQ", gid: "915679111" },
  { type: "omap", name: "42-skin-comet", version: "v1.0", fileId: "1r6Uq1W1lrUvV8UMqATlD7KD1Vm8Ae-hrJ-chgG8tJ1g", gid: "799295493" },
  { type: "omap", name: "41-skin-lung-ffpe", version: "v1.0", fileId: "1th0lk3W4GiwcjOTW0RTy41Kvf59jeJYNvWvA_dcpvE8", gid: "90005213" },
  { type: "omap", name: "40-lung-ffpe", version: "v1.0", fileId: "1ERXr7k3ZPjMAD0sVMzbAfUwmn_NhZLaCNv0j3i2mXXY", gid: "209093831" },
  { type: "omap", name: "39-large-intestine-ffpe", version: "v1.0", fileId: "1EqVEegLb-uNciS3s-BKEEQzTukINyxJBC13CNF5fk9I", gid: "144991431" },
];

/** Steps of one table, in the order they run; the Freeze Log records which are done */
const FREEZE_STEPS = ["copy", "edit-copy", "share-copy", "copy-editors", "protect", "rename", "index"];

function onOpen() {
  addFreezeMenu_();
}

function addFreezeMenu_() {
  SpreadsheetApp.getUi()
    .createMenu("HRA Release Freeze")
    .addItem("Preview", "previewReleaseFreeze")
    .addItem("Freeze and start next drafts", "applyReleaseFreeze")
    .addSeparator()
    .addItem("Check / fix new draft sharing", "fixNewDraftSharing")
    .addItem("Invite editors who need an email invitation", "inviteEditorsByEmail")
    .addToUi();
}

function previewReleaseFreeze() {
  runReleaseFreeze_(false);
}

function applyReleaseFreeze() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert(
    "Freeze and start next drafts",
    `Protect every ${FREEZE_CONFIG.release} table this index lists so only ${FREEZE_CONFIG.owner} can edit it. ` +
      "For ASCT+B and CTann tables, also rename them (drop _DRAFT), create the next _DRAFT copies (anyone with " +
      "the link can edit, old editors re-added) and point this index at them. Continue?",
    ui.ButtonSet.OK_CANCEL
  );
  if (answer === ui.Button.OK) {
    runReleaseFreeze_(true);
  }
}

// ============================================================================
// Pure logic (no Apps Script services: tested in Node)
// ============================================================================

/** `<base><sep>vX.Y<sep>DRAFT`, e.g. 'kidney_v1.9_DRAFT', 'Kidney v1.9 DRAFT' */
const DRAFT_NAME_RE = /^(.*?)([_\s-]+)(v\d+\.\d+)([_\s-]+)(draft)\s*$/i;

/**
 * Split a draft name into its parts.
 * @returns {{ base: string, version: string, sep1: string, sep2: string, draft: string } | null}
 *   version is lower-cased ('V1.9' -> 'v1.9'); null if the name doesn't end in a version and DRAFT
 */
function parseDraftName(name) {
  const match = DRAFT_NAME_RE.exec(String(name || "").trim());
  if (!match || !match[1]) {
    return null;
  }
  return { base: match[1], sep1: match[2], version: match[3].toLowerCase(), sep2: match[4], draft: match[5] };
}

/** 'v1.9' -> 'v1.10' */
function bumpMinor(version) {
  const match = /^v?(\d+)\.(\d+)$/i.exec(String(version || "").trim());
  if (!match) {
    throw new Error(`not a vX.Y version: '${version}'`);
  }
  return `v${match[1]}.${Number(match[2]) + 1}`;
}

/** 'kidney_v1.9_DRAFT' -> 'kidney_v1.9' (null if not a draft name) */
function frozenName(name) {
  const parts = parseDraftName(name);
  return parts ? parts.base + parts.sep1 + parts.version : null;
}

/** 'kidney_v1.9_DRAFT' -> 'kidney_v1.10_DRAFT' (null if not a draft name) */
function nextDraftName(name) {
  const parts = parseDraftName(name);
  return parts ? parts.base + parts.sep1 + bumpMinor(parts.version) + parts.sep2 + parts.draft : null;
}

/** Metadata rows changed in the next draft: the first row in the top rows whose column A matches */
const DRAFT_EDIT_RULES = [
  { field: "Version", pattern: /^\s*version(\s+number)?\b/i, value: (next) => next },
  { field: "Data DOI", pattern: /^\s*data\s+doi\b/i, value: () => "" },
  { field: "Date", pattern: /^\s*date\b/i, value: () => "" },
];

/**
 * Plan the metadata changes for the next draft.
 * @param {string[][]} values the table's display values (at least the top rows, columns A:B)
 * @param {string} nextVersion e.g. 'v1.10'
 * @returns {{ edits: { field: string, row: number, col: number, oldValue: string, newValue: string }[],
 *   missing: string[] }} row/col are 0-based; edits whose cell already holds newValue are left out
 */
function planDraftEdits(values, nextVersion, maxRows) {
  const limit = Math.min(values.length, maxRows || 15);
  const edits = [];
  const missing = [];
  DRAFT_EDIT_RULES.forEach((rule) => {
    for (let row = 0; row < limit; row++) {
      if (rule.pattern.test(String(values[row][0] || ""))) {
        const oldValue = String(values[row][1] === undefined ? "" : values[row][1]).trim();
        const newValue = rule.value(nextVersion);
        if (oldValue !== newValue) {
          edits.push({ field: rule.field, row, col: 1, oldValue, newValue });
        }
        return;
      }
    }
    missing.push(rule.field);
  });
  return { edits, missing };
}

/**
 * Check a table against its index row and Drive file name, and work out the new names.
 * @param {{ type: string, version: string }} table
 * @param {string} indexFilename the index's filename column
 * @param {string} driveName the spreadsheet's Drive file name
 * @returns {{ ok: boolean, error?: string, frozenDriveName?: string, nextDriveName?: string,
 *   nextIndexFilename?: string, nextVersion?: string }}
 */
function planNames(table, indexFilename, driveName) {
  if (table.type === "omap") {
    return { ok: true };
  }
  const index = parseDraftName(indexFilename);
  if (!index) {
    return { ok: false, error: `index filename '${indexFilename}' is not <name>_vX.Y_DRAFT` };
  }
  if (index.version !== table.version) {
    return { ok: false, error: `index filename '${indexFilename}' is not the released ${table.version}` };
  }
  const drive = parseDraftName(driveName);
  if (!drive) {
    return { ok: false, error: `Drive file name '${driveName}' is not <name>_vX.Y_DRAFT` };
  }
  if (drive.version !== table.version) {
    return { ok: false, error: `Drive file name '${driveName}' is not the released ${table.version}` };
  }
  return {
    ok: true,
    frozenDriveName: frozenName(driveName),
    nextDriveName: nextDraftName(driveName),
    nextIndexFilename: nextDraftName(indexFilename),
    nextVersion: bumpMinor(table.version),
  };
}

/** Tab renames for a draft: tabs named like a draft of the released version. mode 'frozen' or 'next' */
function planTabRenames(tabNames, version, mode) {
  return tabNames
    .filter((name) => {
      const parts = parseDraftName(name);
      return parts && parts.version === version;
    })
    .map((name) => ({ from: name, to: mode === "frozen" ? frozenName(name) : nextDraftName(name) }));
}

// ============================================================================
// Sheets and Drive
// ============================================================================

/**
 * The index tab of the active spreadsheet (the one with a 'file_id' column).
 * @returns {{ sheet, cols: { filename: number, fileId: number, gid: number }, rows: { row: number,
 *   filename: string, fileId: string, gid: string }[] } | null} cols are 0-based (-1 if absent), row is 1-based
 */
function readFreezeIndex_() {
  for (const sheet of SpreadsheetApp.getActiveSpreadsheet().getSheets()) {
    const values = sheet.getDataRange().getDisplayValues();
    const header = (values[0] || []).map((h) => String(h).trim());
    const cols = { filename: header.indexOf("filename"), fileId: header.indexOf("file_id"), gid: header.indexOf("gid") };
    if (cols.fileId === -1) {
      continue;
    }
    const rows = [];
    values.slice(1).forEach((row, i) => {
      const fileId = String(row[cols.fileId] || "").trim();
      if (fileId) {
        rows.push({
          row: i + 2,
          fileId,
          filename: cols.filename === -1 ? "" : String(row[cols.filename] || "").trim(),
          gid: cols.gid === -1 ? "" : String(row[cols.gid] || "").trim(),
        });
      }
    });
    return { sheet, cols, rows };
  }
  return null;
}

/** 'copy-editors: not added: x\nshare-copy: FAILED ...' -> { 'copy-editors': 'not added: x', ... } */
function parseLogNotes_(text) {
  const notes = {};
  String(text || "").split("\n").forEach((line) => {
    const match = /^([a-z-]+): (.*)$/.exec(line.trim());
    if (match) {
      notes[match[1]] = match[2];
    }
  });
  return notes;
}

/** Freeze Log: original file id -> { row, newId, steps: Set, notes: { step: note } } */
function readFreezeLog_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(FREEZE_CONFIG.logSheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(FREEZE_CONFIG.logSheetName);
    sheet.setFrozenRows(1);
  }
  const header = [["Original file id", "Type", "Name", "New draft id", "Steps done", "Updated", "Notes (step: note, one per line)"]];
  if (sheet.getRange(1, 7).getDisplayValue() === "") {
    sheet.getRange(1, 1, 1, 7).setValues(header).setFontWeight("bold");
  }
  const entries = {};
  const values = sheet.getDataRange().getDisplayValues();
  values.slice(1).forEach((row, i) => {
    if (row[0]) {
      entries[row[0]] = {
        row: i + 2,
        newId: row[3],
        steps: new Set(String(row[4]).split(",").map((s) => s.trim()).filter(Boolean)),
        notes: parseLogNotes_(row[6]),
      };
    }
  });
  return { sheet, entries };
}

function saveFreezeLog_(log, table, entry) {
  const steps = FREEZE_STEPS.filter((s) => entry.steps.has(s)).join(", ");
  const notes = Object.keys(entry.notes).map((step) => `${step}: ${entry.notes[step]}`).join("\n");
  if (!entry.row) {
    entry.row = Math.max(log.sheet.getLastRow(), 1) + 1;
  }
  log.sheet.getRange(entry.row, 1, 1, 7).setValues([[table.fileId, table.type, table.name, entry.newId || "", steps, new Date(), notes]]);
}

function tableTab_(spreadsheet, gid) {
  const sheet = gid ? spreadsheet.getSheets().find((s) => String(s.getSheetId()) === String(gid)) : spreadsheet.getSheets()[0];
  if (!sheet) {
    throw new Error(`no tab with gid ${gid}`);
  }
  return sheet;
}

function emailOf_(user) {
  return user ? String(user.getEmail() || "").toLowerCase() : "";
}

/** Editors of the old draft to add to the new one: its editors plus its owner, without the script's user */
function editorsToCopy_(file) {
  const me = FREEZE_CONFIG.owner.toLowerCase();
  const emails = new Set(file.getEditors().map(emailOf_));
  emails.add(emailOf_(file.getOwner()));
  emails.delete(me);
  emails.delete("");
  return Array.from(emails).sort();
}

/** Add one editor without (by default) an email; needs the Drive advanced service */
function addEditor_(fileId, email) {
  if (typeof Drive === "undefined" || !Drive.Permissions) {
    if (FREEZE_CONFIG.notifyEditors) {
      DriveApp.getFileById(fileId).addEditor(email);
      return;
    }
    throw new Error(`${FREEZE_SETUP_ERROR}turn on the Drive API under Services (or set notifyEditors: true), then run again`);
  }
  if (Drive.Permissions.create) {
    // Drive API v3
    Drive.Permissions.create({ role: "writer", type: "user", emailAddress: email }, fileId, {
      sendNotificationEmail: FREEZE_CONFIG.notifyEditors,
      supportsAllDrives: true,
    });
  } else {
    // Drive API v2
    Drive.Permissions.insert({ role: "writer", type: "user", value: email }, fileId, {
      sendNotificationEmails: FREEZE_CONFIG.notifyEditors,
      supportsAllDrives: true,
    });
  }
}

/** Emails that already have edit access to a file (one Drive call) */
function existingEditors_(fileId) {
  const emails = new Set();
  if (typeof Drive !== "undefined" && Drive.Permissions) {
    if (Drive.Permissions.create) {
      // Drive API v3
      let pageToken;
      do {
        const page = Drive.Permissions.list(fileId, {
          fields: "nextPageToken,permissions(emailAddress,role)",
          supportsAllDrives: true,
          pageToken,
        });
        (page.permissions || [])
          .filter((p) => p.emailAddress && ["writer", "owner", "organizer", "fileOrganizer"].includes(p.role))
          .forEach((p) => emails.add(p.emailAddress.toLowerCase()));
        pageToken = page.nextPageToken;
      } while (pageToken);
    } else {
      // Drive API v2
      (Drive.Permissions.list(fileId, { supportsAllDrives: true }).items || [])
        .filter((p) => p.emailAddress && ["writer", "owner", "organizer", "fileOrganizer"].includes(p.role))
        .forEach((p) => emails.add(p.emailAddress.toLowerCase()));
    }
  } else if (FREEZE_CONFIG.notifyEditors) {
    const file = DriveApp.getFileById(fileId);
    file.getEditors().concat([file.getOwner()]).forEach((user) => emails.add(emailOf_(user)));
  } else {
    throw new Error(`${FREEZE_SETUP_ERROR}turn on the Drive API under Services (or set notifyEditors: true), then run again`);
  }
  return emails;
}

/** Protect every tab so only the owner can edit (all cells: unprotected ranges are cleared). Safe to rerun. */
function protectAllTabs_(spreadsheet, checkTime) {
  const me = FREEZE_CONFIG.owner.toLowerCase();
  spreadsheet.getSheets().forEach((sheet) => {
    if (checkTime) {
      checkTime();
    }
    const protection = sheet.protect().setDescription(FREEZE_DESCRIPTION);
    protection.setUnprotectedRanges([]);
    protection.addEditor(FREEZE_CONFIG.owner);
    const others = protection.getEditors().filter((user) => emailOf_(user) !== me);
    if (others.length > 0) {
      protection.removeEditors(others);
    }
    if (protection.canDomainEdit()) {
      protection.setDomainEdit(false);
    }
  });
}

/** Remove protections this script added (a copy made after a partial run could carry them) */
function removeFreezeProtections_(spreadsheet) {
  spreadsheet.getSheets().forEach((sheet) => {
    sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET)
      .filter((p) => p.getDescription() === FREEZE_DESCRIPTION)
      .forEach((p) => p.remove());
  });
}

function renameTabs_(spreadsheet, renames) {
  renames.forEach(({ from, to }) => {
    const sheet = spreadsheet.getSheetByName(from);
    if (sheet && !spreadsheet.getSheetByName(to)) {
      sheet.setName(to);
    }
  });
}

function fileLink_(id, label, gid) {
  if (!id) {
    return "";
  }
  const url = `https://docs.google.com/spreadsheets/d/${id}/edit${gid ? `#gid=${gid}` : ""}`;
  return `=HYPERLINK("${url}", "${String(label || id).replace(/"/g, '""')}")`;
}

// ============================================================================
// Run
// ============================================================================

/** Thrown to stop a run cleanly before Apps Script's 6-minute limit kills it */
const FREEZE_TIME_UP = "time limit reached";

/** Thrown for problems that affect every table (stops the run) */
const FREEZE_SETUP_ERROR = "setup: ";

/** Run fn once, on first use */
function lazy_(fn) {
  let value;
  let loaded = false;
  return () => {
    if (!loaded) {
      value = fn();
      loaded = true;
    }
    return value;
  };
}

function runReleaseFreeze_(apply) {
  const ui = SpreadsheetApp.getUi();
  const user = String(Session.getEffectiveUser().getEmail() || "").toLowerCase();
  if (user !== FREEZE_CONFIG.owner.toLowerCase()) {
    ui.alert(`Run this as ${FREEZE_CONFIG.owner} (you are '${user || "unknown"}').`);
    return;
  }
  // Two runs at once could each make a copy of the same table
  const lock = LockService.getDocumentLock();
  if (apply && !lock.tryLock(5000)) {
    ui.alert("Another freeze run is still going in this index. Wait for it to finish, then run again.");
    return;
  }
  try {
    const deadline = Date.now() + FREEZE_CONFIG.timeBudgetMs;
    const index = readFreezeIndex_();
    if (!index) {
      ui.alert("This spreadsheet has no tab with a 'file_id' column (is it a draft index?)");
      return;
    }
    const log = readFreezeLog_();
    const byFileId = {};
    index.rows.forEach((row) => (byFileId[row.fileId] = row));

    // A table is in this index if its original is listed, or (after a run) the new draft it was rolled over to
    const tables = FREEZE_TABLES.filter((t) => byFileId[t.fileId] || (log.entries[t.fileId] && byFileId[log.entries[t.fileId].newId]));
    const report = [];
    let stoppedEarly = 0;
    let setupError = "";

    tables.forEach((table) => {
      const entry = log.entries[table.fileId];
      if (stoppedEarly || setupError || (apply && Date.now() > deadline)) {
        // Finished tables cost nothing to report; the rest wait for the next run
        if (entry && freezeStepsFor_(table).every((s) => entry.steps.has(s))) {
          report.push(doneRow_(table, entry));
        } else {
          stoppedEarly++;
          report.push(reportRow_(table, setupError ? "not started (setup error)" : "not started: time limit, run again", {}));
        }
        return;
      }
      try {
        report.push(freezeTable_(table, index, byFileId, log, apply, deadline));
      } catch (error) {
        if (error.message === FREEZE_TIME_UP) {
          stoppedEarly++;
          report.push(reportRow_(table, "partly applied: time limit, run again", { newId: (log.entries[table.fileId] || {}).newId }));
        } else if (error.message.startsWith(FREEZE_SETUP_ERROR)) {
          setupError = error.message;
          report.push(reportRow_(table, `error: ${error.message}`, {}));
        } else {
          report.push(reportRow_(table, `error: ${error.message}`, {}));
        }
      }
    });

    writeFreezeReport_(report, apply, tables.length, stoppedEarly);
    if (setupError) {
      ui.alert(setupError);
    }
  } finally {
    lock.releaseLock();
  }
}

function freezeStepsFor_(table) {
  return table.type === "omap" ? ["protect"] : FREEZE_STEPS;
}

function doneRow_(table, entry) {
  const notes = Object.keys(entry.notes).map((step) => `${step}: ${entry.notes[step]}`);
  return reportRow_(table, notes.length > 0 ? "done (see notes)" : "done", { newId: entry.newId, notes });
}

/**
 * Plan (and, with apply, run) the remaining steps for one table. Only what the remaining steps need is opened or
 * read, so a rerun costs little for tables that are nearly done. Each step is tried once: a step that fails for
 * reasons a rerun won't fix (sharing blocked by policy, an editor that can't be added) is marked done with a note
 * in the Freeze Log. To retry such a step, remove it from the log's "Steps done" cell.
 * @returns {any[]} its Freeze Report row
 */
function freezeTable_(table, index, byFileId, log, apply, deadline) {
  const entry = log.entries[table.fileId] || { steps: new Set(), newId: "", notes: {} };
  const done = (step) => entry.steps.has(step);
  const mark = (step, note) => {
    entry.steps.add(step);
    if (note) {
      entry.notes[step] = note;
    }
    saveFreezeLog_(log, table, entry);
    log.entries[table.fileId] = entry;
  };
  const checkTime = () => {
    if (apply && Date.now() > deadline) {
      throw new Error(FREEZE_TIME_UP);
    }
  };
  const pending = freezeStepsFor_(table).filter((s) => !done(s));
  if (pending.length === 0) {
    return doneRow_(table, entry);
  }
  const needs = (...steps) => !apply || steps.some((s) => pending.includes(s));

  const file = lazy_(() => DriveApp.getFileById(table.fileId));
  const original = lazy_(() => SpreadsheetApp.openById(table.fileId));
  const next = lazy_(() => SpreadsheetApp.openById(entry.newId));
  const tabs = lazy_(() => original().getSheets().map((s) => s.getName()));
  const tableTabName = lazy_(() => tableTab_(original(), table.gid).getName());
  const info = { newId: entry.newId, notes: Object.keys(entry.notes).map((step) => `${step}: ${entry.notes[step]}`) };

  if (table.type === "omap") {
    if (!apply) {
      return reportRow_(table, "preview: freeze", Object.assign(info, { owner: emailOf_(file().getOwner()), tabs: tabs() }));
    }
    protectAllTabs_(original(), checkTime);
    mark("protect");
    return reportRow_(table, "frozen", info);
  }

  const indexRow = byFileId[table.fileId] || byFileId[entry.newId];
  const nextVersion = bumpMinor(table.version);

  // Names: only read from Drive / the index while a step that uses them is left
  const placeholder = `${table.name}_${table.version}_DRAFT`;
  let names = { ok: true, nextVersion };
  if (needs("copy", "rename", "index")) {
    names = planNames(
      table,
      done("index") ? placeholder : indexRow.filename,
      done("rename") ? placeholder : file().getName()
    );
    if (!names.ok) {
      return reportRow_(table, `${done("copy") ? "error" : "skipped"}: ${names.error}`, info);
    }
  }
  Object.assign(info, names);

  // The copy's cell changes: only needed until the copy is edited
  let plan = { edits: [], missing: [] };
  if (needs("edit-copy")) {
    const tab = tableTab_(original(), table.gid);
    const metaRows = Math.min(FREEZE_CONFIG.maxMetadataRows, tab.getMaxRows());
    plan = planDraftEdits(tab.getRange(1, 1, metaRows, 2).getDisplayValues(), nextVersion, FREEZE_CONFIG.maxMetadataRows);
    info.edits = plan.edits;
    if (plan.missing.length > 0) {
      info.notes.push(`no ${plan.missing.join(" / ")} row in the top ${FREEZE_CONFIG.maxMetadataRows} rows`);
    }
  }
  const nextTabRenames = lazy_(() => planTabRenames(tabs(), table.version, "next"));
  const frozenTabRenames = lazy_(() => planTabRenames(tabs(), table.version, "frozen"));

  if (!apply) {
    info.owner = emailOf_(file().getOwner());
    info.tabs = tabs();
    info.editors = editorsToCopy_(file());
    if (nextTabRenames().length > 0) {
      info.notes.push(`tabs renamed: ${frozenTabRenames().map((r) => `${r.from} -> ${r.to} / ${nextDraftName(r.from)}`).join("; ")}`);
    }
    return reportRow_(table, "preview: freeze, rename, new draft", info);
  }

  // 1. Copy (before protecting, so the copy has no freeze protections)
  if (!done("copy")) {
    checkTime();
    const parents = file().getParents();
    let copy;
    let note = "";
    if (parents.hasNext()) {
      try {
        copy = file().makeCopy(names.nextDriveName, parents.next());
      } catch (error) {
        note = `copied to My Drive (could not copy into the original's folder: ${error.message})`;
      }
    }
    if (!copy) {
      copy = file().makeCopy(names.nextDriveName);
    }
    entry.newId = copy.getId();
    info.newId = entry.newId;
    mark("copy", note);
  }

  // 2. Bump the copy's metadata and tab names
  if (!done("edit-copy")) {
    checkTime();
    removeFreezeProtections_(next());
    const tab = next().getSheetByName(tableTabName());
    if (!tab) {
      throw new Error(`new draft has no tab '${tableTabName()}'`);
    }
    plan.edits.forEach((edit) => tab.getRange(edit.row + 1, edit.col + 1).setValue(edit.newValue));
    renameTabs_(next(), nextTabRenames());
    mark("edit-copy");
  }

  // 3. Anyone with the link can edit
  if (!done("share-copy")) {
    checkTime();
    try {
      DriveApp.getFileById(entry.newId).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.EDIT);
      mark("share-copy");
    } catch (error) {
      mark("share-copy", `FAILED, share by hand: ${error.message}`);
    }
  }

  // 4. Re-add the old draft's editors: only those the copy doesn't have yet (a timed-out run resumes cheaply)
  if (!done("copy-editors")) {
    checkTime();
    const have = existingEditors_(entry.newId);
    const failed = [];
    editorsToCopy_(file())
      .filter((email) => !have.has(email))
      .forEach((email) => {
        checkTime();
        try {
          addEditor_(entry.newId, email);
        } catch (error) {
          if (error.message.startsWith(FREEZE_SETUP_ERROR)) {
            throw error;
          }
          failed.push(`${email} (${error.message})`);
        }
      });
    mark("copy-editors", failed.length > 0 ? `not added: ${failed.join("; ")}` : "");
  }

  // 5. Freeze the original
  if (!done("protect")) {
    checkTime();
    protectAllTabs_(original(), checkTime);
    mark("protect");
  }

  // 6. Drop _DRAFT from the original's name and tabs
  if (!done("rename")) {
    checkTime();
    renameTabs_(original(), frozenTabRenames());
    file().setName(names.frozenDriveName);
    mark("rename");
  }

  // 7. Point the index at the new draft
  if (!done("index")) {
    checkTime();
    const sheet = index.sheet;
    if (index.cols.gid !== -1) {
      // Copies keep their tabs' ids; fall back to the tab name
      const newTab =
        next().getSheets().find((s) => table.gid && String(s.getSheetId()) === String(table.gid)) ||
        next().getSheetByName(nextTabRenames().find((r) => r.from === tableTabName())?.to || tableTabName());
      if (newTab) {
        sheet.getRange(indexRow.row, index.cols.gid + 1).setValue(String(newTab.getSheetId()));
      }
    }
    if (index.cols.filename !== -1) {
      sheet.getRange(indexRow.row, index.cols.filename + 1).setValue(names.nextIndexFilename);
    }
    sheet.getRange(indexRow.row, index.cols.fileId + 1).setValue(entry.newId);
    mark("index");
  }

  const result = doneRow_(table, entry);
  result[2] = result[2].replace(/^done/, "applied");
  return result;
}

// ============================================================================
// Follow-ups for the notes a freeze run leaves in the Freeze Log
// ============================================================================

/**
 * For every new draft in the Freeze Log: report its link sharing and, if it isn't "anyone with the link can edit"
 * yet, try to set that through the Drive API (which gives a clearer error than DriveApp's "Access denied").
 * Writes the "Sharing Report" tab. Drafts that end up shared get their share-copy note cleared.
 */
function fixNewDraftSharing() {
  const log = readFreezeLog_();
  const rows = [];
  FREEZE_TABLES.filter((t) => t.type !== "omap" && log.entries[t.fileId] && log.entries[t.fileId].newId).forEach((table) => {
    const entry = log.entries[table.fileId];
    let status;
    let before = "";
    try {
      const file = DriveApp.getFileById(entry.newId);
      before = `${file.getSharingAccess()} / ${file.getSharingPermission()}`;
      if (isLinkEditable_(file)) {
        status = "ok (already anyone with the link can edit)";
      } else {
        Drive.Permissions[Drive.Permissions.create ? "create" : "insert"](
          Drive.Permissions.create ? { type: "anyone", role: "writer", allowFileDiscovery: false } : { type: "anyone", role: "writer", withLink: true, value: "" },
          entry.newId,
          { supportsAllDrives: true }
        );
        status = isLinkEditable_(DriveApp.getFileById(entry.newId)) ? "fixed" : "still not link-editable";
      }
      if (status.startsWith("ok") || status === "fixed") {
        delete entry.notes["share-copy"];
        saveFreezeLog_(log, table, entry);
      }
    } catch (error) {
      status = `FAILED: ${error.message}`;
    }
    rows.push([`${table.name} ${table.version}`, fileLink_(entry.newId, DriveApp.getFileById(entry.newId).getName()), before, status]);
  });
  writeSimpleReport_("Sharing Report", ["Table", "New draft", "Sharing before (access / permission)", "Result"], rows);
}

function isLinkEditable_(file) {
  const access = file.getSharingAccess();
  return (access === DriveApp.Access.ANYONE_WITH_LINK || access === DriveApp.Access.ANYONE) && file.getSharingPermission() === DriveApp.Permission.EDIT;
}

/**
 * Re-add the editors the freeze couldn't add without an email: addresses with no Google account can only be invited
 * by email (Google sends them an invitation). Addresses whose organization blocks outside sharing are left out:
 * no setting on our side changes that. Writes the "Invite Report" tab.
 */
function inviteEditorsByEmail() {
  const ui = SpreadsheetApp.getUi();
  const log = readFreezeLog_();
  const pending = [];
  FREEZE_TABLES.forEach((table) => {
    const entry = log.entries[table.fileId];
    const note = entry && entry.notes["copy-editors"];
    if (!note) {
      return;
    }
    failedEditors(note).forEach((item) => pending.push({ table, entry, ...item }));
  });
  const invitable = pending.filter((p) => p.needsInvite);
  if (invitable.length === 0) {
    ui.alert("No editors waiting for an email invitation.");
    return;
  }
  const answer = ui.alert(
    "Invite editors by email",
    `Send Google's "shared with you" invitation to ${invitable.length} editor(s) of the new drafts? ` +
      `(${pending.length - invitable.length} blocked by their own organization are skipped.)`,
    ui.ButtonSet.OK_CANCEL
  );
  if (answer !== ui.Button.OK) {
    return;
  }
  const rows = [];
  pending.forEach((p) => {
    let status = "skipped: their organization blocks outside sharing";
    if (p.needsInvite) {
      try {
        DriveApp.getFileById(p.entry.newId).addEditor(p.email); // DriveApp always sends the invitation
        status = "invited";
      } catch (error) {
        status = `FAILED: ${error.message}`;
      }
    }
    rows.push([`${p.table.name} ${p.table.version}`, fileLink_(p.entry.newId), p.email, status]);
  });
  // Keep only what still failed in the log notes
  FREEZE_TABLES.forEach((table) => {
    const entry = log.entries[table.fileId];
    if (!entry || !entry.notes["copy-editors"]) {
      return;
    }
    const left = rows.filter((r) => r[0] === `${table.name} ${table.version}` && r[3] !== "invited").map((r) => `${r[2]} (${r[3]})`);
    if (left.length > 0) {
      entry.notes["copy-editors"] = `not added: ${left.join("; ")}`;
    } else {
      delete entry.notes["copy-editors"];
    }
    saveFreezeLog_(log, table, entry);
  });
  writeSimpleReport_("Invite Report", ["Table", "New draft", "Editor", "Result"], rows);
}

/**
 * Parse a copy-editors note ('not added: a@x (reason); b@y (reason)') into the editors and whether an email
 * invitation would fix it (no Google account) or not (their organization blocks outside sharing).
 */
function failedEditors(note) {
  const items = [];
  const re = /([^\s;(]+@[^\s;(]+) \(([\s\S]*?)\)(?=; [^\s;(]+@|$)/g;
  let match;
  while ((match = re.exec(String(note).replace(/^not added: /, "")))) {
    const reason = match[2];
    items.push({ email: match[1], reason, needsInvite: /no Google account|Notify people/i.test(reason) });
  }
  return items;
}

function writeSimpleReport_(name, header, rows) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
  sheet.clear();
  sheet.getRange(1, 1, 1, 2).setValues([[new Date().toISOString(), `${rows.length} rows`]]);
  sheet.getRange(2, 1, 1, header.length).setValues([header]).setFontWeight("bold");
  if (rows.length > 0) {
    sheet.getRange(3, 1, rows.length, header.length).setValues(rows);
  }
  sheet.setFrozenRows(2);
  spreadsheet.setActiveSheet(sheet);
}

const FREEZE_REPORT_HEADER = [
  "Type", "Name", "Status", "Owner", "Original", "Frozen name", "New draft", "Next draft name",
  "Draft cell changes", "Editors added to new draft", "Tabs", "Notes",
];

function reportRow_(table, status, info) {
  const edits = (info.edits || []).map((e) => `${e.field}: '${e.oldValue}' -> '${e.newValue}'`).join("; ");
  return [
    table.type,
    `${table.name} ${table.version}`,
    status,
    info.owner || "",
    fileLink_(table.fileId, table.name, table.gid),
    info.frozenDriveName || "",
    fileLink_(info.newId, info.nextDriveName),
    info.nextDriveName || "",
    edits,
    (info.editors || []).join(", "),
    (info.tabs || []).join(", "),
    (info.notes || []).join("; "),
  ];
}

function writeFreezeReport_(rows, apply, tableCount, stoppedEarly) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(FREEZE_CONFIG.reportSheetName) || spreadsheet.insertSheet(FREEZE_CONFIG.reportSheetName);
  sheet.clear();
  const count = (prefix) => rows.filter((row) => String(row[2]).startsWith(prefix)).length;
  const summary = [
    `${apply ? "Applied" : "Preview"} - ${new Date().toISOString()}`,
    `${tableCount} ${FREEZE_CONFIG.release} tables in this index`,
    apply ? `${count("applied") + count("frozen")} finished now, ${count("done")} already done` : `${count("preview")} to freeze`,
    `${count("partly")} partly applied, ${count("done (see")} done with notes`,
    `${count("skipped") + count("error")} skipped / errors`,
    stoppedEarly ? `${stoppedEarly} not started (time limit): run again` : apply ? "" : "nothing was changed",
  ];
  sheet.getRange(1, 1, 1, summary.length).setValues([summary]);
  sheet.getRange(2, 1, 1, FREEZE_REPORT_HEADER.length).setValues([FREEZE_REPORT_HEADER]).setFontWeight("bold");
  if (rows.length > 0) {
    sheet.getRange(3, 1, rows.length, FREEZE_REPORT_HEADER.length).setValues(rows);
  }
  sheet.setFrozenRows(2);
  spreadsheet.setActiveSheet(sheet);
}

if (typeof module !== "undefined") {
  module.exports = { failedEditors, parseDraftName, bumpMinor, frozenName, nextDraftName, planDraftEdits, planNames, planTabRenames, FREEZE_TABLES };
}
