// Open Closet Standard validator (spec 1.x). One function for a package (the zip's bytes), one for
// its files when a caller has already unzipped them. No network, no filesystem: the CLI in
// ../bin/ocs-validate.js reads the file and prints the result.
//
//   validatePackage(bytes)        -> { ok, errors, warnings, stats }
//   validateFiles(files)          -> the same, for { "manifest.json", "items.csv", "outfits.csv"?, imagePaths }
//
// Errors carry { file, line, column, message }. `line` is the 1-based line in the CSV (the header is
// line 1), or 0 when the problem is the file as a whole. `column` is the header name, or "" for the
// row or the file.

import { unzipSync, strFromU8 } from "fflate";
import { parse } from "csv-parse/sync";
import enums from "./enums.json" with { type: "json" };

export const SPEC_MAJOR = 1;

export const ITEM_REQUIRED_COLUMNS = ["id", "category", "name"];
export const OUTFIT_REQUIRED_COLUMNS = ["outfit_id", "name", "item_ids"];

/** Every items.csv column the spec defines (unknown columns are ignored, not errors). */
export const ITEM_COLUMNS = [
  "id", "category", "name",
  "subcategory", "brand", "product_url", "sku", "source_app", "source_id",
  "color_primary", "color_secondary", "color_hex", "pattern", "material",
  "size", "size_system", "fit",
  "season", "formality", "occasions", "warmth", "waterproof",
  "purchase_date", "purchase_price", "currency", "condition", "status", "last_worn", "wear_count",
  "image_path", "image_url", "image_bg_removed",
  "notes", "tags",
  "created_at", "updated_at",
];

export const OUTFIT_COLUMNS = [
  "outfit_id", "name", "item_ids", "occasion", "season", "notes", "image_path", "created_at", "source_app", "source_id",
];

/** The enum columns of items.csv and the enum list each one is checked against. */
const ITEM_ENUM_COLUMNS = {
  category: { list: enums.category, multi: false },
  color_primary: { list: enums.color, multi: false },
  color_secondary: { list: enums.color, multi: false },
  pattern: { list: enums.pattern, multi: false },
  material: { list: enums.material, multi: true },
  size_system: { list: enums.size_system, multi: false },
  fit: { list: enums.fit, multi: false },
  season: { list: enums.season, multi: true },
  occasions: { list: enums.occasions, multi: true },
  condition: { list: enums.condition, multi: false },
  status: { list: enums.status, multi: false },
};

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SNAKE_HEADER = /^[a-z][a-z0-9_]*$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const CURRENCY = /^[A-Z]{3}$/;
const INTEGER = /^(0|[1-9]\d*)$/;
const DECIMAL = /^(0|[1-9]\d*)(\.\d+)?$/;
const SPEC_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

function isIsoDate(value) {
  if (!DATE_ONLY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isIsoDateTime(value) {
  return DATE_TIME.test(value) && !Number.isNaN(new Date(value).getTime());
}

/** A date column accepts a date (2026-03-01) or a full timestamp (2026-03-01T10:00:00Z). */
function isIsoDateOrDateTime(value) {
  return isIsoDate(value) || isIsoDateTime(value);
}

function splitMulti(value) {
  return value.split("|").map((v) => v.trim()).filter((v) => v.length > 0);
}

function hasBom(bytes) {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

class Report {
  constructor() {
    this.errors = [];
    this.warnings = [];
  }
  error(file, line, column, message) {
    this.errors.push({ file, line, column, message });
  }
  warn(file, line, column, message) {
    this.warnings.push({ file, line, column, message });
  }
}

/**
 * Parses a CSV text into { headers, rows } where each row is { values: object, line: number }.
 * Returns null after reporting when the file cannot be read as RFC 4180.
 */
function parseCsv(report, file, text) {
  let records;
  try {
    records = parse(text, {
      bom: false,
      columns: false,
      relax_quotes: false,
      relax_column_count: false,
      skip_empty_lines: true,
      trim: false,
      info: true,
    });
  } catch (e) {
    const msg = e && typeof e === "object" && "message" in e ? String(e.message) : String(e);
    const line = e && typeof e === "object" && "lines" in e ? Number(e.lines) || 0 : 0;
    report.error(file, line, "", `CSV cannot be parsed: ${msg}`);
    return null;
  }
  if (records.length === 0) {
    report.error(file, 0, "", "file is empty; a header row is required");
    return null;
  }
  const headers = records[0].record.map((h) => String(h));
  const seen = new Set();
  for (const h of headers) {
    if (!SNAKE_HEADER.test(h)) report.error(file, 1, h, `header "${h}" is not lowercase snake_case`);
    if (seen.has(h)) report.error(file, 1, h, `header "${h}" appears twice`);
    seen.add(h);
  }
  const rows = records.slice(1).map((r) => {
    const values = {};
    headers.forEach((h, i) => {
      values[h] = r.record[i] === undefined ? "" : String(r.record[i]);
    });
    return { values, line: r.info.lines };
  });
  return { headers, rows };
}

function checkEnum(report, file, line, column, value, list, multi) {
  if (value === "") return;
  const values = multi ? splitMulti(value) : [value];
  if (multi && values.length === 0) {
    report.error(file, line, column, `"${value}" holds no value`);
    return;
  }
  for (const v of values) {
    if (!list.includes(v)) report.error(file, line, column, `"${v}" is not a ${column} value`);
  }
}

function checkBoolean(report, file, line, column, value) {
  if (value !== "" && value !== "true" && value !== "false") report.error(file, line, column, `"${value}" is not true or false`);
}

function checkRange(report, file, line, column, value, min, max) {
  if (value === "") return;
  if (!INTEGER.test(value) || Number(value) < min || Number(value) > max) {
    report.error(file, line, column, `"${value}" is not an integer from ${min} to ${max}`);
  }
}

function checkUrl(report, file, line, column, value) {
  if (value === "") return;
  let ok = false;
  try {
    const u = new URL(value);
    ok = u.protocol === "http:" || u.protocol === "https:";
  } catch {
    ok = false;
  }
  if (!ok) report.error(file, line, column, `"${value}" is not an http or https URL`);
}

function checkImagePath(report, file, line, column, value, imagePaths) {
  if (value === "") return;
  if (value.startsWith("/") || value.includes("..") || value.includes("\\")) {
    report.error(file, line, column, `"${value}" must be a relative path inside the zip using "/"`);
    return;
  }
  if (!value.startsWith("images/")) {
    report.error(file, line, column, `"${value}" must be under images/`);
    return;
  }
  if (!imagePaths.has(value)) report.error(file, line, column, `"${value}" is not in the zip`);
}

function validateManifest(report, text) {
  const file = "manifest.json";
  let m;
  try {
    m = JSON.parse(text);
  } catch (e) {
    report.error(file, 0, "", `not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
  if (!m || typeof m !== "object" || Array.isArray(m)) {
    report.error(file, 0, "", "must be a JSON object");
    return null;
  }
  const version = typeof m.spec_version === "string" ? m.spec_version : "";
  const vm = SPEC_VERSION.exec(version);
  if (!vm) report.error(file, 0, "spec_version", `"${version}" is not MAJOR.MINOR.PATCH`);
  else if (Number(vm[1]) !== SPEC_MAJOR) report.error(file, 0, "spec_version", `major version ${vm[1]} is not supported by this validator (${SPEC_MAJOR}.x)`);
  if (typeof m.exported_at !== "string" || !isIsoDateTime(m.exported_at)) report.error(file, 0, "exported_at", "must be an ISO 8601 date-time with a zone");
  if (typeof m.source_app !== "string" || m.source_app.trim() === "") report.error(file, 0, "source_app", "must be a non-empty string");
  if (m.source_app_version !== undefined && typeof m.source_app_version !== "string") report.error(file, 0, "source_app_version", "must be a string when present");
  for (const key of ["item_count", "outfit_count", "image_count"]) {
    const v = m[key];
    if (!Number.isInteger(v) || v < 0) report.error(file, 0, key, "must be a non-negative integer");
  }
  return m;
}

function validateItems(report, text, imagePaths) {
  const file = "items.csv";
  const parsed = parseCsv(report, file, text);
  if (!parsed) return { ids: new Set(), count: 0, referencedImages: new Set() };
  const { headers, rows } = parsed;
  for (const col of ITEM_REQUIRED_COLUMNS) {
    if (!headers.includes(col)) report.error(file, 1, col, `required column "${col}" is missing`);
  }
  const known = new Set(ITEM_COLUMNS);
  for (const h of headers) {
    if (!known.has(h) && !h.endsWith("_raw")) report.warn(file, 1, h, `unknown column "${h}" is ignored`);
  }
  const ids = new Set();
  const referencedImages = new Set();
  const has = (col) => headers.includes(col);
  for (const { values: v, line } of rows) {
    if (has("id")) {
      const id = v.id;
      if (!UUID_V4.test(id)) report.error(file, line, "id", `"${id}" is not a UUID v4`);
      else if (ids.has(id.toLowerCase())) report.error(file, line, "id", `"${id}" appears twice`);
      else ids.add(id.toLowerCase());
    }
    if (has("name") && v.name.trim() === "") report.error(file, line, "name", "name is required");
    if (has("category") && v.category === "") report.error(file, line, "category", "category is required");
    for (const [col, def] of Object.entries(ITEM_ENUM_COLUMNS)) {
      if (has(col)) checkEnum(report, file, line, col, v[col], def.list, def.multi);
    }
    if (has("subcategory") && v.subcategory !== "") {
      const list = enums.subcategory[v.category];
      if (list && !list.includes(v.subcategory)) report.error(file, line, "subcategory", `"${v.subcategory}" is not a subcategory of ${v.category}`);
    }
    if (has("color_hex") && v.color_hex !== "" && !HEX_COLOR.test(v.color_hex)) report.error(file, line, "color_hex", `"${v.color_hex}" is not #RRGGBB`);
    if (has("formality")) checkRange(report, file, line, "formality", v.formality, 1, 5);
    if (has("warmth")) checkRange(report, file, line, "warmth", v.warmth, 1, 5);
    if (has("waterproof")) checkBoolean(report, file, line, "waterproof", v.waterproof);
    if (has("image_bg_removed")) checkBoolean(report, file, line, "image_bg_removed", v.image_bg_removed);
    if (has("purchase_date") && v.purchase_date !== "" && !isIsoDateOrDateTime(v.purchase_date)) report.error(file, line, "purchase_date", `"${v.purchase_date}" is not an ISO 8601 date`);
    if (has("last_worn") && v.last_worn !== "" && !isIsoDateOrDateTime(v.last_worn)) report.error(file, line, "last_worn", `"${v.last_worn}" is not an ISO 8601 date`);
    if (has("created_at") && v.created_at !== "" && !isIsoDateOrDateTime(v.created_at)) report.error(file, line, "created_at", `"${v.created_at}" is not an ISO 8601 date-time`);
    if (has("updated_at") && v.updated_at !== "" && !isIsoDateOrDateTime(v.updated_at)) report.error(file, line, "updated_at", `"${v.updated_at}" is not an ISO 8601 date-time`);
    if (has("purchase_price") && v.purchase_price !== "" && !DECIMAL.test(v.purchase_price)) report.error(file, line, "purchase_price", `"${v.purchase_price}" is not a non-negative decimal`);
    if (has("currency") && v.currency !== "" && !CURRENCY.test(v.currency)) report.error(file, line, "currency", `"${v.currency}" is not an ISO 4217 code (three uppercase letters)`);
    if (has("wear_count") && v.wear_count !== "" && !INTEGER.test(v.wear_count)) report.error(file, line, "wear_count", `"${v.wear_count}" is not a non-negative integer`);
    if (has("product_url")) checkUrl(report, file, line, "product_url", v.product_url);
    if (has("image_url")) checkUrl(report, file, line, "image_url", v.image_url);
    if (has("image_path")) {
      checkImagePath(report, file, line, "image_path", v.image_path, imagePaths);
      if (v.image_path !== "") referencedImages.add(v.image_path);
    }
  }
  return { ids, count: rows.length, referencedImages };
}

function validateOutfits(report, text, itemIds, imagePaths) {
  const file = "outfits.csv";
  const parsed = parseCsv(report, file, text);
  if (!parsed) return { count: 0, referencedImages: new Set() };
  const { headers, rows } = parsed;
  for (const col of OUTFIT_REQUIRED_COLUMNS) {
    if (!headers.includes(col)) report.error(file, 1, col, `required column "${col}" is missing`);
  }
  const known = new Set(OUTFIT_COLUMNS);
  for (const h of headers) {
    if (!known.has(h) && !h.endsWith("_raw")) report.warn(file, 1, h, `unknown column "${h}" is ignored`);
  }
  const has = (col) => headers.includes(col);
  const ids = new Set();
  const referencedImages = new Set();
  for (const { values: v, line } of rows) {
    if (has("outfit_id")) {
      if (!UUID_V4.test(v.outfit_id)) report.error(file, line, "outfit_id", `"${v.outfit_id}" is not a UUID v4`);
      else if (ids.has(v.outfit_id.toLowerCase())) report.error(file, line, "outfit_id", `"${v.outfit_id}" appears twice`);
      else ids.add(v.outfit_id.toLowerCase());
    }
    if (has("name") && v.name.trim() === "") report.error(file, line, "name", "name is required");
    if (has("item_ids")) {
      const list = splitMulti(v.item_ids);
      if (list.length === 0) report.error(file, line, "item_ids", "an outfit needs at least one item id");
      for (const id of list) {
        if (!UUID_V4.test(id)) report.error(file, line, "item_ids", `"${id}" is not a UUID v4`);
        else if (!itemIds.has(id.toLowerCase())) report.error(file, line, "item_ids", `"${id}" is not an item in items.csv`);
      }
    }
    if (has("occasion")) checkEnum(report, file, line, "occasion", v.occasion, enums.occasions, false);
    if (has("season")) checkEnum(report, file, line, "season", v.season, enums.season, true);
    if (has("created_at") && v.created_at !== "" && !isIsoDateOrDateTime(v.created_at)) report.error(file, line, "created_at", `"${v.created_at}" is not an ISO 8601 date-time`);
    if (has("image_path")) {
      checkImagePath(report, file, line, "image_path", v.image_path, imagePaths);
      if (v.image_path !== "") referencedImages.add(v.image_path);
    }
  }
  return { count: rows.length, referencedImages };
}

/**
 * Validates the files of a package that is already unzipped.
 * @param {{ "manifest.json"?: string | Uint8Array, "items.csv"?: string | Uint8Array, "outfits.csv"?: string | Uint8Array, imagePaths?: Iterable<string>, otherPaths?: Iterable<string> }} files
 */
export function validateFiles(files) {
  const report = new Report();
  const imagePaths = new Set(files.imagePaths ?? []);
  const asText = (name) => {
    const v = files[name];
    if (v === undefined || v === null) return null;
    if (typeof v === "string") return v;
    if (hasBom(v)) report.error(name, 0, "", "file starts with a UTF-8 BOM; OCS files have none");
    return strFromU8(v);
  };

  const manifestText = asText("manifest.json");
  const manifest = manifestText === null ? (report.error("manifest.json", 0, "", "manifest.json is missing"), null) : validateManifest(report, manifestText);

  const itemsText = asText("items.csv");
  let items = { ids: new Set(), count: 0, referencedImages: new Set() };
  if (itemsText === null) report.error("items.csv", 0, "", "items.csv is missing");
  else items = validateItems(report, itemsText, imagePaths);

  const outfitsText = asText("outfits.csv");
  let outfits = { count: 0, referencedImages: new Set() };
  if (outfitsText !== null) outfits = validateOutfits(report, outfitsText, items.ids, imagePaths);

  if (manifest) {
    if (Number.isInteger(manifest.item_count) && manifest.item_count !== items.count) report.error("manifest.json", 0, "item_count", `says ${manifest.item_count} but items.csv has ${items.count} rows`);
    if (Number.isInteger(manifest.outfit_count) && manifest.outfit_count !== outfits.count) report.error("manifest.json", 0, "outfit_count", `says ${manifest.outfit_count} but outfits.csv has ${outfits.count} rows`);
    if (Number.isInteger(manifest.image_count) && manifest.image_count !== imagePaths.size) report.error("manifest.json", 0, "image_count", `says ${manifest.image_count} but the zip holds ${imagePaths.size} files under images/`);
  }
  const referenced = new Set([...items.referencedImages, ...outfits.referencedImages]);
  for (const p of imagePaths) {
    if (!referenced.has(p)) report.warn(p, 0, "", "image is not referenced by any row");
  }
  for (const p of files.otherPaths ?? []) report.warn(p, 0, "", "file is not part of the standard and is ignored");

  return {
    ok: report.errors.length === 0,
    errors: report.errors,
    warnings: report.warnings,
    stats: {
      spec_version: manifest && typeof manifest.spec_version === "string" ? manifest.spec_version : null,
      source_app: manifest && typeof manifest.source_app === "string" ? manifest.source_app : null,
      items: items.count,
      outfits: outfits.count,
      images: imagePaths.size,
    },
  };
}

/**
 * Splits a zip's entries into the standard's files. Directory entries and empty folder markers are
 * skipped; anything else that is not one of the three files or under images/ is listed in otherPaths.
 * @param {Record<string, Uint8Array>} entries
 */
export function filesFromZipEntries(entries) {
  const files = { imagePaths: [], otherPaths: [] };
  for (const [name, data] of Object.entries(entries)) {
    if (name.endsWith("/")) continue;
    if (name === "manifest.json" || name === "items.csv" || name === "outfits.csv") files[name] = data;
    else if (name.startsWith("images/")) files.imagePaths.push(name);
    else files.otherPaths.push(name);
  }
  return files;
}

/**
 * Validates a whole package from its bytes.
 * @param {Uint8Array | ArrayBuffer} bytes
 */
export function validatePackage(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let entries;
  try {
    entries = unzipSync(data);
  } catch (e) {
    return {
      ok: false,
      errors: [{ file: "", line: 0, column: "", message: `not a zip file: ${e instanceof Error ? e.message : String(e)}` }],
      warnings: [],
      stats: { spec_version: null, source_app: null, items: 0, outfits: 0, images: 0 },
    };
  }
  return validateFiles(filesFromZipEntries(entries));
}

export { enums };
