#!/usr/bin/env node
// ocs-validate <file.ocs.zip> [more files] [--json]
// Exit 0 when every file is valid, 1 when any has errors, 2 for usage or read problems.
import { readFile } from "node:fs/promises";
import { validatePackage } from "../src/validate.js";

const args = process.argv.slice(2);
const json = args.includes("--json");
const files = args.filter((a) => !a.startsWith("--"));

if (files.length === 0) {
  console.error("usage: ocs-validate <file.ocs.zip> [more files] [--json]");
  process.exit(2);
}

let failed = false;
const results = [];
for (const file of files) {
  let bytes;
  try {
    bytes = await readFile(file);
  } catch (e) {
    console.error(`${file}: cannot read (${e instanceof Error ? e.message : String(e)})`);
    process.exit(2);
  }
  const result = validatePackage(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  results.push({ file, ...result });
  if (!result.ok) failed = true;
  if (!json) {
    const s = result.stats;
    console.log(`${file}: ${result.ok ? "valid" : "INVALID"} (spec ${s.spec_version ?? "?"}, ${s.items} items, ${s.outfits} outfits, ${s.images} images, ${result.errors.length} errors, ${result.warnings.length} warnings)`);
    for (const e of result.errors) console.log(`  error   ${e.file}${e.line ? `:${e.line}` : ""}${e.column ? ` [${e.column}]` : ""} ${e.message}`);
    for (const w of result.warnings) console.log(`  warning ${w.file}${w.line ? `:${w.line}` : ""}${w.column ? ` [${w.column}]` : ""} ${w.message}`);
  }
}
if (json) console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
process.exit(failed ? 1 : 0);
