// Builds samples/src/<name>/ (diffable files) and samples/<name>.ocs.zip for the three sample
// packages. Deterministic: fixed ids, fixed dates, fixed zip timestamps, so a rebuild changes nothing
// unless the content did. Run from the repo root: node scripts/make-samples.mjs
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync, strToU8 } from "fflate";
import enums from "../enums.json" with { type: "json" };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "samples", "src");
const OUT = path.join(ROOT, "samples");
const EXPORTED_AT = "2026-12-12T12:00:00Z";
const ZIP_MTIME = new Date("2026-12-12T12:00:00Z");

/** A UUID v4-shaped id from a seed, so the samples never change between runs. */
export function seededUuid(seed) {
  const h = createHash("sha256").update(seed).digest("hex").slice(0, 32).split("");
  h[12] = "4";
  h[16] = ["8", "9", "a", "b"][parseInt(h[16], 16) % 4];
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/** RFC 4180: quote a field that holds a comma, a quote, CR or LF; double the quotes inside. */
export function csvField(value) {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers, rows) {
  const lines = [headers.map(csvField).join(",")];
  for (const row of rows) lines.push(headers.map((h) => csvField(row[h])).join(","));
  return lines.join("\r\n") + "\r\n";
}

// --- A tiny PNG encoder: one solid color, 16 x 16, so sample images are real PNGs of ~100 bytes. ---
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBytes = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([len, typeBytes, data, crc]);
}
export function solidPng(r, g, b, size = 16) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export const ITEM_HEADERS = [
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
export const OUTFIT_HEADERS = ["outfit_id", "name", "item_ids", "occasion", "season", "notes", "image_path", "created_at", "source_app", "source_id"];

const NAMES = {
  top: ["White oxford shirt", "Navy crew sweater", "Gray t-shirt", "Striped linen shirt", "Black turtleneck"],
  bottom: ["Dark wash jeans", "Olive chinos", "Black trousers", "Khaki shorts", "Pleated skirt"],
  dress: ["Black midi dress", "Floral sundress", "Wrap dress"],
  outerwear: ["Camel wool coat", "Navy blazer", "Rain shell", "Down puffer"],
  shoes: ["White sneakers", "Brown leather boots", "Black loafers", "Running shoes", "Tan sandals"],
  bag: ["Leather tote", "Canvas backpack", "Crossbody bag"],
  accessory: ["Brown leather belt", "Wool scarf", "Aviator sunglasses", "Silver watch", "Wool beanie"],
  swim: ["Navy swim trunks", "Black one piece"],
  activewear: ["Running tights", "Sports bra", "Training tank"],
  underwear: ["Cotton briefs", "Undershirt"],
  sleepwear: ["Flannel pajamas", "Cotton robe"],
  suit: ["Charcoal two piece suit"],
  jumpsuit: ["Denim jumpsuit"],
  other: ["Travel umbrella"],
};
const SUBS = {
  top: ["shirt", "sweater", "t_shirt", "shirt", "sweater"],
  bottom: ["jeans", "chinos", "pants", "shorts", "skirt"],
  dress: ["midi", "sundress", "wrap"],
  outerwear: ["coat", "blazer", "raincoat", "puffer"],
  shoes: ["sneakers", "boots", "loafers", "sneakers", "sandals"],
  bag: ["tote", "backpack", "crossbody"],
  accessory: ["belt", "scarf", "sunglasses", "watch", "hat"],
  swim: ["trunks", "one_piece"],
  activewear: ["leggings", "sports_bra", "tank"],
  underwear: ["briefs", "undershirt"],
  sleepwear: ["pajamas", "robe"],
  suit: ["two_piece"],
  jumpsuit: ["jumpsuit"],
  other: ["other"],
};
const COLORS = ["white", "navy", "gray", "black", "olive", "brown", "tan", "blue", "burgundy", "beige", "green", "cream"];
const HEX = { white: "#F5F2ED", navy: "#1F2A44", gray: "#8A8F98", black: "#111111", olive: "#6B7A3A", brown: "#5C3B1E", tan: "#C8A165", blue: "#2E6BD6", burgundy: "#6E1B2B", beige: "#D9C7A8", green: "#2F7D4A", cream: "#F2E8D5" };
const RGB = { white: [245, 242, 237], navy: [31, 42, 68], gray: [138, 143, 152], black: [17, 17, 17], olive: [107, 122, 58], brown: [92, 59, 30], tan: [200, 161, 101], blue: [46, 107, 214], burgundy: [110, 27, 43], beige: [217, 199, 168], green: [47, 125, 74], cream: [242, 232, 213] };
const MATERIALS = ["cotton", "wool", "linen", "denim", "leather", "polyester", "nylon", "cashmere|wool", "cotton|spandex", "silk"];
const PATTERNS = ["solid", "solid", "stripe", "solid", "check", "solid", "floral", "solid"];
const OCCASIONS = ["casual", "work", "casual|travel", "formal|evening", "athletic", "beach", "outdoor|travel", "lounge", "work|travel"];
const SEASONS = ["spring|summer|fall|winter", "fall|winter", "spring|summer", "summer", "winter", "spring|fall"];
const BRANDS = ["Uniqlo", "Everlane", "Patagonia", "Levi's", "COS", "Arc'teryx", "J.Crew", "Madewell", "Nike", "Allbirds"];

function pick(list, i) {
  return list[i % list.length];
}

function* itemSequence() {
  const cats = enums.category;
  let n = 0;
  for (let round = 0; ; round++) {
    for (const cat of cats) {
      const names = NAMES[cat];
      const subs = SUBS[cat];
      const k = round % names.length;
      yield { n, category: cat, name: round >= names.length ? `${names[k]} ${round + 1}` : names[k], subcategory: subs[k] };
      n++;
    }
  }
}

function buildItems(count, sample, mode) {
  const items = [];
  const seq = itemSequence();
  for (let i = 0; i < count; i++) {
    const base = seq.next().value;
    const id = seededUuid(`${sample}:item:${i}`);
    const color = pick(COLORS, i);
    const created = new Date(Date.UTC(2026, (i * 3) % 12, 1 + (i % 27), 9, 0, 0)).toISOString();
    const row = { id, category: base.category, name: base.name };
    if (mode === "minimal") {
      items.push(row);
      continue;
    }
    const full = mode === "maximal";
    const withImage = full || i % 5 === 0;
    Object.assign(row, {
      subcategory: base.subcategory,
      brand: full || i % 2 === 0 ? pick(BRANDS, i) : "",
      product_url: full ? `https://example.com/products/${sample}-${i}` : "",
      sku: full ? `SKU-${String(i).padStart(4, "0")}` : "",
      source_app: "ocs_samples",
      source_id: `${sample}-${i}`,
      color_primary: color,
      color_secondary: full ? pick(COLORS, i + 3) : "",
      color_hex: full || i % 3 === 0 ? HEX[color] : "",
      pattern: full || i % 2 === 0 ? pick(PATTERNS, i) : "",
      material: full || i % 2 === 1 ? pick(MATERIALS, i) : "",
      size: full ? pick(["S", "M", "L", "32", "10", "42"], i) : "",
      size_system: full ? pick(["us", "us", "us", "numeric", "us", "eu"], i) : "",
      fit: full || i % 4 === 0 ? pick(enums.fit, i) : "",
      season: full || i % 2 === 0 ? pick(SEASONS, i) : "",
      formality: full || i % 3 === 0 ? String(1 + (i % 5)) : "",
      occasions: full || i % 2 === 1 ? pick(OCCASIONS, i) : "",
      warmth: full ? String(1 + ((i + 2) % 5)) : "",
      waterproof: full ? (i % 7 === 0 ? "true" : "false") : "",
      purchase_date: full ? `2025-${String(1 + (i % 12)).padStart(2, "0")}-15` : "",
      purchase_price: full ? `${20 + (i * 7) % 180}.00` : "",
      currency: full ? pick(["USD", "USD", "EUR", "GBP"], i) : "",
      condition: full ? pick(enums.condition, i) : "",
      status: full ? pick(["active", "active", "active", "stored", "active", "lent"], i) : "",
      last_worn: full ? `2026-${String(1 + (i % 12)).padStart(2, "0")}-0${1 + (i % 9)}` : "",
      wear_count: full ? String((i * 3) % 40) : "",
      image_path: withImage ? `images/${id}.png` : "",
      image_url: full ? `https://example.com/images/${id}.png` : "",
      image_bg_removed: withImage ? (i % 2 === 0 ? "true" : "false") : "",
      notes: full ? `Sample note for item ${i}, with a comma and "quotes".` : i % 6 === 0 ? "Goes with everything" : "",
      tags: full || i % 2 === 0 ? pick(["favorite|capsule", "travel", "work|layering", "summer|beach", "basics"], i) : "",
      created_at: created,
      updated_at: created,
    });
    items.push(row);
  }
  return items;
}

function buildOutfits(count, items, sample) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const picks = [];
    for (const cat of ["top", "bottom", "shoes", "outerwear"]) {
      const options = items.filter((it) => it.category === cat);
      if (options.length) picks.push(options[(i * 2 + picks.length) % options.length].id);
    }
    if (picks.length === 0) picks.push(items[i % items.length].id);
    rows.push({
      outfit_id: seededUuid(`${sample}:outfit:${i}`),
      name: pick(["Weekday uniform", "Weekend walk", "Dinner out", "Travel day", "Rainy commute"], i),
      item_ids: picks.join("|"),
      occasion: pick(["work", "casual", "evening", "travel", "outdoor"], i),
      season: pick(SEASONS, i),
      notes: i === 0 ? "The go-to look" : "",
      image_path: "",
      created_at: EXPORTED_AT,
      source_app: "ocs_samples",
      source_id: `${sample}-outfit-${i}`,
    });
  }
  return rows;
}

function writeSample(name, { items, outfits, headers }) {
  const dir = path.join(SRC, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.join(dir, "images"), { recursive: true });
  const files = {};
  const itemsCsv = toCsv(headers, items);
  files["items.csv"] = strToU8(itemsCsv);
  writeFileSync(path.join(dir, "items.csv"), itemsCsv);
  let imageCount = 0;
  for (const it of items) {
    if (!it.image_path) continue;
    const [r, g, b] = RGB[it.color_primary] ?? [200, 200, 200];
    const png = solidPng(r, g, b);
    files[it.image_path] = new Uint8Array(png);
    writeFileSync(path.join(dir, it.image_path), png);
    imageCount++;
  }
  if (imageCount === 0) rmSync(path.join(dir, "images"), { recursive: true, force: true });
  if (outfits) {
    const outfitsCsv = toCsv(OUTFIT_HEADERS, outfits);
    files["outfits.csv"] = strToU8(outfitsCsv);
    writeFileSync(path.join(dir, "outfits.csv"), outfitsCsv);
  }
  const manifest = {
    spec_version: enums.spec_version,
    exported_at: EXPORTED_AT,
    source_app: "ocs_samples",
    source_app_version: "1.0.0",
    item_count: items.length,
    outfit_count: outfits ? outfits.length : 0,
    image_count: imageCount,
  };
  const manifestText = JSON.stringify(manifest, null, 2) + "\n";
  files["manifest.json"] = strToU8(manifestText);
  writeFileSync(path.join(dir, "manifest.json"), manifestText);
  const ordered = {};
  for (const key of Object.keys(files).sort()) ordered[key] = [files[key], { mtime: ZIP_MTIME }];
  const zip = zipSync(ordered, { level: 6, mtime: ZIP_MTIME });
  writeFileSync(path.join(OUT, `${name}.ocs.zip`), zip);
  return { manifest, bytes: zip.length };
}

export function buildAll() {
  mkdirSync(SRC, { recursive: true });
  const minimalItems = buildItems(3, "minimal", "minimal");
  const typicalItems = buildItems(25, "typical", "typical");
  const maximalItems = buildItems(50, "maximal", "maximal");
  const results = {
    minimal: writeSample("minimal", { items: minimalItems, outfits: null, headers: ["id", "category", "name"] }),
    typical: writeSample("typical", { items: typicalItems, outfits: buildOutfits(4, typicalItems, "typical"), headers: ITEM_HEADERS }),
    maximal: writeSample("maximal", { items: maximalItems, outfits: buildOutfits(5, maximalItems, "maximal"), headers: ITEM_HEADERS }),
  };
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const results = buildAll();
  for (const [name, r] of Object.entries(results)) console.log(`${name}.ocs.zip: ${r.manifest.item_count} items, ${r.manifest.outfit_count} outfits, ${r.manifest.image_count} images, ${r.bytes} bytes`);
}
