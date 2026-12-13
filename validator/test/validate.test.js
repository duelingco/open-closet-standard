import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync, strToU8 } from "fflate";
import { validatePackage, validateFiles, filesFromZipEntries, enums } from "../src/validate.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const SAMPLES = path.join(ROOT, "samples");
const FIXTURES = path.join(HERE, "fixtures");

function zipFolder(dir) {
  const files = {};
  const walk = (base, rel) => {
    for (const name of readdirSync(base)) {
      const full = path.join(base, name);
      const relName = rel ? `${rel}/${name}` : name;
      if (statSync(full).isDirectory()) walk(full, relName);
      else files[relName] = new Uint8Array(readFileSync(full));
    }
  };
  walk(dir, "");
  return zipSync(files);
}

function fixture(name) {
  return validatePackage(zipFolder(path.join(FIXTURES, name)));
}

const messages = (result) => result.errors.map((e) => `${e.file}:${e.line}:${e.column}: ${e.message}`);

describe("samples", () => {
  for (const name of ["minimal", "typical", "maximal"]) {
    it(`${name}.ocs.zip is valid with no warnings`, () => {
      const result = validatePackage(new Uint8Array(readFileSync(path.join(SAMPLES, `${name}.ocs.zip`))));
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.ok).toBe(true);
      expect(result.stats.spec_version).toBe("1.0.0");
    });
  }
  it("typical reports its counts", () => {
    const result = validatePackage(new Uint8Array(readFileSync(path.join(SAMPLES, "typical.ocs.zip"))));
    expect(result.stats).toMatchObject({ items: 25, outfits: 4, images: 5, source_app: "ocs_samples" });
  });
  it("the unzipped source folders match the zips", () => {
    for (const name of ["minimal", "typical", "maximal"]) {
      const fromSrc = validatePackage(zipFolder(path.join(SAMPLES, "src", name)));
      expect(fromSrc.ok).toBe(true);
    }
  });
});

describe("the enums copy", () => {
  it("equals the repository's enums.json", () => {
    const root = JSON.parse(readFileSync(path.join(ROOT, "enums.json"), "utf8"));
    expect(enums).toEqual(root);
  });
  it("every category has a subcategory list that ends with other", () => {
    for (const cat of enums.category) {
      expect(enums.subcategory[cat]).toBeDefined();
      expect(enums.subcategory[cat].at(-1)).toBe("other");
    }
  });
});

describe("broken packages", () => {
  it("not a zip", () => {
    const result = validatePackage(strToU8("hello"));
    expect(result.ok).toBe(false);
    expect(result.errors[0].message).toMatch(/not a zip/);
  });

  it("missing manifest", () => {
    const result = fixture("missing-manifest");
    expect(result.ok).toBe(false);
    expect(messages(result)).toContain("manifest.json:0:: manifest.json is missing");
  });

  it("bad manifest fields", () => {
    const result = fixture("bad-manifest");
    const cols = result.errors.filter((e) => e.file === "manifest.json").map((e) => e.column).sort();
    expect(cols).toEqual(["exported_at", "item_count", "source_app", "spec_version"]);
    expect(messages(result).some((m) => m.includes("major version 2"))).toBe(true);
  });

  it("enum values, subcategory of the wrong category, multi-value lists", () => {
    const result = fixture("bad-enum");
    const m = messages(result);
    expect(m).toContain('items.csv:2:category: "shirt" is not a category value');
    expect(m).toContain('items.csv:2:color_primary: "lime" is not a color_primary value');
    expect(m).toContain('items.csv:3:subcategory: "jeans" is not a subcategory of top');
    expect(m).toContain('items.csv:3:material: "plastic" is not a material value');
    expect(m).toContain('items.csv:3:season: "monsoon" is not a season value');
    expect(result.errors).toHaveLength(5);
  });

  it("ids: UUID v4 format and uniqueness", () => {
    const result = fixture("bad-ids");
    const m = messages(result);
    expect(m).toContain('items.csv:2:id: "not-a-uuid" is not a UUID v4');
    expect(m).toContain('items.csv:4:id: "11111111-1111-4111-8111-111111111111" appears twice');
    expect(result.errors).toHaveLength(2);
  });

  it("image_path must exist in the zip", () => {
    const result = fixture("missing-image");
    expect(messages(result)).toEqual(['items.csv:2:image_path: "images/nope.png" is not in the zip']);
  });

  it("outfit item ids must be items", () => {
    const result = fixture("outfit-unknown-item");
    expect(messages(result)).toEqual(['outfits.csv:2:item_ids: "44444444-4444-4444-8444-444444444444" is not an item in items.csv']);
  });

  it("numeric ranges, booleans, dates, prices, currency, hex", () => {
    const result = fixture("bad-values");
    const cols = result.errors.map((e) => e.column).sort();
    expect(cols).toEqual(["color_hex", "created_at", "currency", "formality", "purchase_price", "warmth", "waterproof", "wear_count"]);
  });

  it("manifest counts must match the files", () => {
    const result = fixture("count-mismatch");
    const cols = result.errors.map((e) => e.column).sort();
    expect(cols).toEqual(["image_count", "item_count"]);
  });

  it("required headers and header case", () => {
    const result = fixture("missing-header");
    const m = messages(result);
    expect(m).toContain('items.csv:1:category: required column "category" is missing');
    expect(m).toContain('items.csv:1:Color: header "Color" is not lowercase snake_case');
  });

  it("a UTF-8 BOM is refused", () => {
    const items = new Uint8Array([0xef, 0xbb, 0xbf, ...strToU8("id,category,name\r\n11111111-1111-4111-8111-111111111111,top,Shirt\r\n")]);
    const manifest = strToU8(JSON.stringify({ spec_version: "1.0.0", exported_at: "2026-12-12T12:00:00Z", source_app: "x", item_count: 1, outfit_count: 0, image_count: 0 }));
    const result = validatePackage(zipSync({ "items.csv": items, "manifest.json": manifest }));
    expect(messages(result)).toContain("items.csv:0:: file starts with a UTF-8 BOM; OCS files have none");
  });
});

describe("tolerance", () => {
  it("unknown columns, _raw columns, stray files and a newer minor version are warnings or nothing", () => {
    const result = fixture("unknown-column");
    expect(result.ok).toBe(true);
    const warnings = result.warnings.map((w) => `${w.file}:${w.column}: ${w.message}`);
    expect(warnings).toContain('items.csv:mood: unknown column "mood" is ignored');
    expect(warnings).toContain("images/stray.png:: image is not referenced by any row");
    expect(warnings).toContain("README.txt:: file is not part of the standard and is ignored");
    expect(warnings.some((w) => w.includes("category_raw"))).toBe(false);
  });

  it("missing optional columns are tolerated", () => {
    const result = validateFiles({
      "manifest.json": JSON.stringify({ spec_version: "1.0.0", exported_at: "2026-12-12T12:00:00Z", source_app: "x", item_count: 1, outfit_count: 0, image_count: 0 }),
      "items.csv": "id,category,name\r\n11111111-1111-4111-8111-111111111111,top,Shirt\r\n",
    });
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it("filesFromZipEntries sorts entries", () => {
    const files = filesFromZipEntries({ "manifest.json": strToU8("{}"), "items.csv": strToU8(""), "images/a.png": strToU8("x"), "images/": new Uint8Array(0), "notes.txt": strToU8("x") });
    expect(files.imagePaths).toEqual(["images/a.png"]);
    expect(files.otherPaths).toEqual(["notes.txt"]);
  });
});
