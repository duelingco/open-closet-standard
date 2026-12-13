// Fails when any tracked text file holds U+2014. The character is built from its code point here so
// this script never contains it itself. Run from the repo root: node scripts/check-no-em-dash.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const EM_DASH = String.fromCharCode(0x2014);
const SKIP_DIRS = new Set(["node_modules", ".git"]);
const TEXT = /\.(md|json|js|mjs|cjs|ts|yml|yaml|csv|txt)$/i;

const found = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (TEXT.test(name) || name === "LICENSE") {
      if (readFileSync(full, "utf8").includes(EM_DASH)) found.push(path.relative(process.cwd(), full));
    }
  }
}
walk(process.cwd());
if (found.length) {
  console.error("em dash found in:\n  " + found.join("\n  "));
  process.exit(1);
}
console.log("no em dashes");
