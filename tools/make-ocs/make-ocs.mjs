#!/usr/bin/env node
// make-ocs: build an Open Closet Standard package from a hand-made items.csv, an optional
// outfits.csv and a folder of photos. No build step; Node 20 or newer.
//
//   node tools/make-ocs/make-ocs.mjs --items items.csv [--outfits outfits.csv] [--images ./photos]
//        --out my-closet.ocs.zip [--source-app "hand-made"] [--source-app-version "1"]
//
// What it does, in order (see HOW_TO_MAKE_ONE.md for the person's view):
//   1. reads the CSVs (a UTF-8 BOM from Excel is accepted and dropped);
//   2. fills in missing ids with UUID v4; an id that is not a UUID moves to source_id (when that is
//      empty) and gets a fresh UUID, and outfits that named the old id are updated;
//   3. finds each row's picture: image_path when set, else a file in the images folder named
//      <id>.<ext> or <name slug>.<ext>, and sets image_path to images/<file name>;
//   4. writes manifest.json (spec_version, exported_at, source_app, the three counts);
//   5. runs the validator over the files it is about to zip and refuses to write anything if it
//      reports an error, printing the list; warnings are printed and the zip is still written.
// Exit codes: 0 written, 1 the package would be invalid, 2 usage or file error.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { parse } from "csv-parse/sync";
import { zipSync, strToU8 } from "fflate";
import { ITEM_COLUMNS, OUTFIT_COLUMNS, UUID_V4, enums, validateFiles } from "ocs-validate";

export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "heic", "heif", "avif"];
export const SPEC_VERSION = enums.spec_version;

// ---------- CSV ----------

/** Rows keyed by trimmed header; a UTF-8 BOM is accepted. Blank lines are skipped. */
export function readCsv(text) {
  const records = parse(text, { columns: (h) => h.map((c) => String(c).trim()), skip_empty_lines: true, bom: true, relax_column_count: true, trim: false });
  return records.map((r) => {
    const out = {};
    for (const [k, v] of Object.entries(r)) if (k) out[k] = v === undefined || v === null ? "" : String(v);
    return out;
  });
}

export function csvField(value) {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180: CRLF rows, UTF-8, no BOM. */
export function writeCsv(headers, rows) {
  const lines = [headers.map(csvField).join(",")];
  for (const row of rows) lines.push(headers.map((h) => csvField(row[h])).join(","));
  return lines.join("\r\n") + "\r\n";
}

/** Known columns in the spec's order, then any other column in the order it appeared. */
export function orderColumns(rows, canonical) {
  const present = new Set();
  for (const row of rows) for (const k of Object.keys(row)) present.add(k);
  const known = canonical.filter((c) => present.has(c));
  const rest = [...present].filter((c) => !canonical.includes(c));
  return [...known, ...rest];
}

// ---------- ids ----------

/** `Black Chelsea boots` to `black-chelsea-boots`. */
export function slug(name) {
  return String(name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Gives every row a UUID v4 `id`. A row whose id is not a UUID keeps it in `source_id` (unless
 * source_id is already set) and gets a fresh one. Returns the map from old id (lowercase) to new id,
 * which outfits use to follow along.
 */
export function assignItemIds(rows, makeId = randomUUID) {
  const remap = new Map();
  const log = [];
  for (const row of rows) {
    const old = String(row.id ?? "").trim();
    if (UUID_V4.test(old)) {
      row.id = old.toLowerCase();
      continue;
    }
    const fresh = makeId();
    if (old) {
      remap.set(old.toLowerCase(), fresh);
      if (!String(row.source_id ?? "").trim()) row.source_id = old;
      log.push(`row "${row.name ?? ""}": id "${old}" is not a UUID; moved to source_id, new id ${fresh}`);
    } else log.push(`row "${row.name ?? ""}": no id; new id ${fresh}`);
    row.id = fresh;
  }
  return { remap, log };
}

export function assignOutfitIds(rows, remap, makeId = randomUUID) {
  const log = [];
  for (const row of rows) {
    const old = String(row.outfit_id ?? "").trim();
    if (!UUID_V4.test(old)) {
      const fresh = makeId();
      if (old && !String(row.source_id ?? "").trim()) row.source_id = old;
      row.outfit_id = fresh;
      log.push(`outfit "${row.name ?? ""}": ${old ? `outfit_id "${old}" is not a UUID; moved to source_id, ` : "no outfit_id; "}new id ${fresh}`);
    } else row.outfit_id = old.toLowerCase();
    const ids = String(row.item_ids ?? "")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => remap.get(s.toLowerCase()) ?? s.toLowerCase());
    row.item_ids = ids.join("|");
  }
  return { log };
}

// ---------- images ----------

/** The files in the images folder, by lower-cased base name without extension. */
export function indexImages(dir) {
  const byStem = new Map();
  const byName = new Map();
  if (!dir || !existsSync(dir)) return { byStem, byName };
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (!statSync(full).isFile()) continue;
    const ext = path.extname(name).slice(1).toLowerCase();
    if (!IMAGE_EXTENSIONS.includes(ext)) continue;
    byName.set(name.toLowerCase(), full);
    const stem = path.basename(name, path.extname(name)).toLowerCase();
    if (!byStem.has(stem)) byStem.set(stem, full);
  }
  return { byStem, byName };
}

/**
 * Resolves each row's picture to a file on disk and fixes image_path. A set image_path is looked up
 * by its file name in the images folder (and as a path next to the CSV); an empty one is filled from
 * <id>.<ext> or <slug(name)>.<ext>. Returns { files: Map<zipPath, diskPath>, log, missing }.
 */
export function resolveImages(rows, imagesDir, csvDir, index = indexImages(imagesDir)) {
  const files = new Map();
  const log = [];
  const missing = [];
  for (const row of rows) {
    const current = String(row.image_path ?? "").trim();
    if (current) {
      const base = path.posix.basename(current.replace(/\\/g, "/"));
      const candidates = [
        index.byName.get(base.toLowerCase()),
        imagesDir ? path.join(imagesDir, current) : null,
        csvDir ? path.join(csvDir, current) : null,
      ].filter(Boolean);
      const found = candidates.find((p) => existsSync(p) && statSync(p).isFile());
      if (!found) {
        missing.push({ name: row.name ?? "", image_path: current });
        continue;
      }
      const zipPath = current.startsWith("images/") ? current : `images/${base}`;
      if (zipPath !== current) {
        log.push(`row "${row.name ?? ""}": image_path "${current}" written as "${zipPath}"`);
        row.image_path = zipPath;
      }
      files.set(zipPath, found);
      continue;
    }
    const id = String(row.id ?? "").toLowerCase();
    const found = index.byStem.get(id) ?? (slug(row.name) ? index.byStem.get(slug(row.name)) : undefined);
    if (found) {
      const zipPath = `images/${path.basename(found)}`;
      row.image_path = zipPath;
      files.set(zipPath, found);
      log.push(`row "${row.name ?? ""}": picture ${path.basename(found)} found by ${index.byStem.get(id) ? "id" : "name"}`);
    }
  }
  return { files, log, missing };
}

// ---------- the package ----------

export function buildManifest({ items, outfits, imageCount, sourceApp, sourceAppVersion, exportedAt }) {
  const m = {
    spec_version: SPEC_VERSION,
    exported_at: exportedAt,
    source_app: sourceApp,
  };
  if (sourceAppVersion) m.source_app_version = sourceAppVersion;
  m.item_count = items.length;
  m.outfit_count = outfits.length;
  m.image_count = imageCount;
  return m;
}

/**
 * The whole pipeline on in-memory inputs. Returns { ok, errors, warnings, log, zip, manifest, files }
 * where zip is the bytes (only when ok). Pure apart from reading the picture files it is pointed at.
 */
export function buildPackage({ itemsCsv, outfitsCsv = null, imagesDir = null, csvDir = null, sourceApp = "hand-made", sourceAppVersion = "", exportedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), makeId = randomUUID }) {
  const log = [];
  const items = readCsv(itemsCsv);
  const outfits = outfitsCsv ? readCsv(outfitsCsv) : [];
  const ids = assignItemIds(items, makeId);
  log.push(...ids.log);
  if (outfits.length) log.push(...assignOutfitIds(outfits, ids.remap, makeId).log);
  const pictures = resolveImages(items, imagesDir, csvDir);
  log.push(...pictures.log);
  const errors = pictures.missing.map((m) => ({ file: "items.csv", line: 0, column: "image_path", message: `"${m.name}": picture "${m.image_path}" was not found${imagesDir ? ` in ${imagesDir}` : " (no --images folder given)"}` }));

  const itemsText = writeCsv(orderColumns(items, ITEM_COLUMNS), items);
  const outfitsText = outfits.length ? writeCsv(orderColumns(outfits, OUTFIT_COLUMNS), outfits) : null;
  const manifest = buildManifest({ items, outfits, imageCount: pictures.files.size, sourceApp, sourceAppVersion, exportedAt });
  const manifestText = JSON.stringify(manifest, null, 2) + "\n";

  const files = { "manifest.json": manifestText, "items.csv": itemsText, imagePaths: [...pictures.files.keys()] };
  if (outfitsText) files["outfits.csv"] = outfitsText;
  const report = validateFiles(files);
  const allErrors = [...errors, ...report.errors];
  if (allErrors.length) return { ok: false, errors: allErrors, warnings: report.warnings, log, manifest, zip: null, files: pictures.files };

  const entries = {
    "manifest.json": [strToU8(manifestText), { level: 6 }],
    "items.csv": [strToU8(itemsText), { level: 6 }],
  };
  if (outfitsText) entries["outfits.csv"] = [strToU8(outfitsText), { level: 6 }];
  for (const [zipPath, disk] of pictures.files) entries[zipPath] = [new Uint8Array(readFileSync(disk)), { level: 0 }];
  return { ok: true, errors: [], warnings: report.warnings, log, manifest, zip: zipSync(entries), files: pictures.files };
}

// ---------- CLI ----------

const USAGE = `make-ocs: build an Open Closet Standard package from a hand-made CSV.

  node tools/make-ocs/make-ocs.mjs --items items.csv [--outfits outfits.csv] [--images ./photos]
       --out my-closet.ocs.zip [--source-app "hand-made"] [--source-app-version "1"] [--quiet]

Missing ids are filled in. Pictures are taken from image_path, or from the images folder by id or by
the item's name. The result is validated first; nothing is written if it would be invalid.`;

export function parseArgs(argv) {
  const opts = { items: null, outfits: null, images: null, out: null, sourceApp: "hand-made", sourceAppVersion: "", quiet: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--items") opts.items = next();
    else if (a === "--outfits") opts.outfits = next();
    else if (a === "--images") opts.images = next();
    else if (a === "--out") opts.out = next();
    else if (a === "--source-app") opts.sourceApp = next();
    else if (a === "--source-app-version") opts.sourceAppVersion = next();
    else if (a === "--quiet") opts.quiet = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new Error(`unknown option ${a}`);
  }
  return opts;
}

function formatIssue(i) {
  return `${i.file}${i.line ? `:${i.line}` : ""}${i.column ? ` (${i.column})` : ""}: ${i.message}`;
}

export function main(argv = process.argv.slice(2), io = { log: console.log, error: console.error }) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    io.error(e.message);
    io.error(USAGE);
    return 2;
  }
  if (opts.help) {
    io.log(USAGE);
    return 0;
  }
  if (!opts.items || !opts.out) {
    io.error("--items and --out are required.");
    io.error(USAGE);
    return 2;
  }
  if (!existsSync(opts.items)) {
    io.error(`items file not found: ${opts.items}`);
    return 2;
  }
  if (opts.outfits && !existsSync(opts.outfits)) {
    io.error(`outfits file not found: ${opts.outfits}`);
    return 2;
  }
  if (opts.images && !existsSync(opts.images)) {
    io.error(`images folder not found: ${opts.images}`);
    return 2;
  }
  if (!/^[a-z0-9][a-z0-9_.-]*$/.test(opts.sourceApp)) {
    io.error(`--source-app must be lowercase letters, digits, dot, underscore or hyphen: "${opts.sourceApp}"`);
    return 2;
  }
  const result = buildPackage({
    itemsCsv: readFileSync(opts.items, "utf8"),
    outfitsCsv: opts.outfits ? readFileSync(opts.outfits, "utf8") : null,
    imagesDir: opts.images,
    csvDir: path.dirname(path.resolve(opts.items)),
    sourceApp: opts.sourceApp,
    sourceAppVersion: opts.sourceAppVersion,
  });
  if (!opts.quiet) for (const line of result.log) io.log(`  ${line}`);
  for (const w of result.warnings) io.log(`warning: ${formatIssue(w)}`);
  if (!result.ok) {
    io.error(`Not written: ${result.errors.length} error${result.errors.length === 1 ? "" : "s"}.`);
    for (const e of result.errors) io.error(`  ${formatIssue(e)}`);
    return 1;
  }
  mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
  writeFileSync(opts.out, result.zip);
  const m = result.manifest;
  io.log(`Wrote ${opts.out}: ${m.item_count} item${m.item_count === 1 ? "" : "s"}, ${m.outfit_count} outfit${m.outfit_count === 1 ? "" : "s"}, ${m.image_count} picture${m.image_count === 1 ? "" : "s"} (${result.zip.byteLength} bytes).`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
