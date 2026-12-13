import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync, strFromU8 } from "fflate";
import { validatePackage, UUID_V4 } from "ocs-validate";
import { assignItemIds, assignOutfitIds, buildPackage, main, orderColumns, readCsv, resolveImages, slug, writeCsv } from "../make-ocs.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..", "..");
const FIX = path.join(HERE, "fixtures");
const HAND = path.join(FIX, "hand");
const read = (p) => readFileSync(p, "utf8");

/** Deterministic ids for the tests: 1111..., 2222..., each a valid v4. */
function idMaker() {
  let n = 0;
  return () => {
    const d = String(++n).padStart(1, "0").slice(-1);
    return `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${d.repeat(12)}`;
  };
}

const parseZip = (bytes) => {
  const entries = unzipSync(bytes);
  return {
    names: Object.keys(entries).sort(),
    manifest: JSON.parse(strFromU8(entries["manifest.json"])),
    items: readCsv(strFromU8(entries["items.csv"])),
    outfits: entries["outfits.csv"] ? readCsv(strFromU8(entries["outfits.csv"])) : null,
    itemsText: strFromU8(entries["items.csv"]),
  };
};

describe("CSV helpers", () => {
  it("reads a BOM-prefixed Excel export and trims headers", () => {
    const rows = readCsv("﻿id , name\r\n1,Shirt\r\n");
    expect(rows).toEqual([{ id: "1", name: "Shirt" }]);
  });
  it("writes RFC 4180: CRLF rows, quotes only when needed, no BOM", () => {
    const text = writeCsv(["id", "name"], [{ id: "1", name: 'Fits, "long"' }]);
    expect(text).toBe('id,name\r\n1,"Fits, ""long"""\r\n');
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
  });
  it("orders known columns canonically and keeps unknown ones at the end", () => {
    expect(orderColumns([{ notes: "", name: "", id: "", mine: "" }], ["id", "category", "name", "notes"])).toEqual(["id", "name", "notes", "mine"]);
  });
  it("slugs names", () => {
    expect(slug("Black Chelsea boots")).toBe("black-chelsea-boots");
    expect(slug("  Café  Shirt! ")).toBe("cafe-shirt");
    expect(slug("")).toBe("");
  });
});

describe("ids", () => {
  it("keeps UUIDs (lower-cased), fills blanks, moves other ids to source_id", () => {
    const rows = [{ id: "4F8A1C2E-6B3D-4E5F-9A7B-1C2D3E4F5A6B", name: "a" }, { id: "", name: "b" }, { id: "my-7", name: "c", source_id: "" }, { id: "x9", name: "d", source_id: "keep" }];
    const { remap, log } = assignItemIds(rows, idMaker());
    expect(rows[0].id).toBe("4f8a1c2e-6b3d-4e5f-9a7b-1c2d3e4f5a6b");
    expect(rows[1].id).toMatch(UUID_V4);
    expect(rows[2].source_id).toBe("my-7");
    expect(rows[3].source_id).toBe("keep");
    expect(remap.get("my-7")).toBe(rows[2].id);
    expect(remap.get("x9")).toBe(rows[3].id);
    expect(remap.has("")).toBe(false);
    expect(log).toHaveLength(3);
  });
  it("outfits follow the remap, case-insensitively, and get ids of their own", () => {
    const remap = new Map([["my-7", "22222222-2222-4222-8222-222222222222"]]);
    const rows = [{ outfit_id: "", name: "o", item_ids: "4F8A1C2E-6B3D-4E5F-9A7B-1C2D3E4F5A6B | my-7" }, { outfit_id: "look-2", name: "p", item_ids: "MY-7" }];
    assignOutfitIds(rows, remap, idMaker());
    expect(rows[0].outfit_id).toMatch(UUID_V4);
    expect(rows[0].item_ids).toBe("4f8a1c2e-6b3d-4e5f-9a7b-1c2d3e4f5a6b|22222222-2222-4222-8222-222222222222");
    expect(rows[1].item_ids).toBe("22222222-2222-4222-8222-222222222222");
    expect(rows[1].source_id).toBe("look-2");
  });
});

describe("pictures", () => {
  it("finds a picture by id, by name slug, or by image_path, and reports a missing one", () => {
    const rows = [
      { id: "4f8a1c2e-6b3d-4e5f-9a7b-1c2d3e4f5a6b", name: "Blue oxford shirt", image_path: "" },
      { id: "11111111-1111-4111-8111-111111111111", name: "Black Chelsea boots", image_path: "" },
      { id: "22222222-2222-4222-8222-222222222222", name: "Trousers", image_path: "images/trousers.png" },
      { id: "33333333-3333-4333-8333-333333333333", name: "Hat", image_path: "" },
      { id: "44444444-4444-4444-8444-444444444444", name: "Gone", image_path: "images/nope.png" },
    ];
    const { files, missing } = resolveImages(rows, path.join(HAND, "photos"), HAND);
    expect(rows[0].image_path).toBe("images/4f8a1c2e-6b3d-4e5f-9a7b-1c2d3e4f5a6b.png");
    expect(rows[1].image_path).toBe("images/black-chelsea-boots.png");
    expect(rows[2].image_path).toBe("images/trousers.png");
    expect(rows[3].image_path).toBe("");
    expect([...files.keys()].sort()).toEqual(["images/4f8a1c2e-6b3d-4e5f-9a7b-1c2d3e4f5a6b.png", "images/black-chelsea-boots.png", "images/trousers.png"]);
    expect(missing).toEqual([{ name: "Gone", image_path: "images/nope.png" }]);
  });
  it("a bare file name in image_path is written under images/", () => {
    const rows = [{ id: "22222222-2222-4222-8222-222222222222", name: "T", image_path: "trousers.png" }];
    const { files } = resolveImages(rows, path.join(HAND, "photos"), HAND);
    expect(rows[0].image_path).toBe("images/trousers.png");
    expect(files.has("images/trousers.png")).toBe(true);
  });
});

describe("buildPackage", () => {
  it("builds a valid package from the hand fixture", () => {
    const result = buildPackage({
      itemsCsv: read(path.join(HAND, "items.csv")),
      outfitsCsv: read(path.join(HAND, "outfits.csv")),
      imagesDir: path.join(HAND, "photos"),
      csvDir: HAND,
      sourceApp: "hand-made",
      exportedAt: "2026-12-13T00:00:00Z",
      makeId: idMaker(),
    });
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    const check = validatePackage(result.zip);
    expect(check.errors).toEqual([]);
    expect(check.warnings).toEqual([]);
    const pkg = parseZip(result.zip);
    expect(pkg.manifest).toEqual({ spec_version: "1.0.0", exported_at: "2026-12-13T00:00:00Z", source_app: "hand-made", item_count: 3, outfit_count: 2, image_count: 3 });
    expect(pkg.names).toEqual(["images/4f8a1c2e-6b3d-4e5f-9a7b-1c2d3e4f5a6b.png", "images/black-chelsea-boots.png", "images/trousers.png", "items.csv", "manifest.json", "outfits.csv"]);
    // Every id is a UUID; the non-UUID one is kept in source_id; the outfit follows it.
    for (const row of pkg.items) expect(row.id).toMatch(UUID_V4);
    const trousers = pkg.items.find((r) => r.name === "Grey wool trousers");
    expect(trousers.source_id).toBe("my-7");
    expect(pkg.outfits[0].item_ids).toBe(`4f8a1c2e-6b3d-4e5f-9a7b-1c2d3e4f5a6b|${trousers.id}`);
    expect(pkg.outfits[1].source_id).toBe("look-2");
    // Pictures by id and by name slug were found and image_path filled in.
    expect(pkg.items[0].image_path).toBe("images/4f8a1c2e-6b3d-4e5f-9a7b-1c2d3e4f5a6b.png");
    expect(pkg.items[1].image_path).toBe("images/black-chelsea-boots.png");
    // Columns come out in the spec's order, source_id added; no BOM; CRLF.
    expect(pkg.itemsText.startsWith("id,category,name,subcategory,brand,source_id,color_primary,material,season,image_path,notes\r\n")).toBe(true);
    expect(pkg.items[0].notes).toBe('Fits long, "long" long');
    expect(result.log.some((l) => l.includes("found by name"))).toBe(true);
  });
  it("refuses an invalid package and writes nothing", () => {
    const result = buildPackage({ itemsCsv: read(path.join(FIX, "bad-enum", "items.csv")), exportedAt: "2026-12-13T00:00:00Z" });
    expect(result.ok).toBe(false);
    expect(result.zip).toBeNull();
    expect(result.errors.map((e) => e.column)).toEqual(["color_primary"]);
  });
  it("a referenced picture that is not in the folder is an error", () => {
    const result = buildPackage({ itemsCsv: read(path.join(FIX, "missing-image", "items.csv")), imagesDir: path.join(HAND, "photos"), exportedAt: "2026-12-13T00:00:00Z" });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.column === "image_path" && e.message.includes("nope.png"))).toBe(true);
  });
  it("the templates build into a valid package", () => {
    const T = path.join(ROOT, "templates");
    const result = buildPackage({ itemsCsv: read(path.join(T, "items.template.csv")), outfitsCsv: read(path.join(T, "outfits.template.csv")), imagesDir: path.join(T, "images"), csvDir: T, exportedAt: "2026-12-13T00:00:00Z" });
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    const pkg = parseZip(result.zip);
    expect(pkg.manifest.item_count).toBe(2);
    expect(pkg.manifest.outfit_count).toBe(1);
    expect(pkg.manifest.image_count).toBe(1);
    expect(pkg.itemsText.split("\r\n")[0].split(",")).toHaveLength(36);
  });
});

describe("the command line", () => {
  const run = (args) => {
    const out = [];
    const err = [];
    const code = main(args, { log: (s) => out.push(String(s)), error: (s) => err.push(String(s)) });
    return { code, out: out.join("\n"), err: err.join("\n") };
  };
  it("writes the zip and says what it wrote", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "make-ocs-"));
    try {
      const out = path.join(dir, "closet.ocs.zip");
      const r = run(["--items", path.join(HAND, "items.csv"), "--outfits", path.join(HAND, "outfits.csv"), "--images", path.join(HAND, "photos"), "--out", out, "--source-app", "hand-made"]);
      expect(r.code).toBe(0);
      expect(r.err).toBe("");
      expect(r.out).toMatch(/Wrote .*3 items, 2 outfits, 3 pictures/);
      expect(validatePackage(new Uint8Array(readFileSync(out))).ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("exits 1 and writes nothing when the package would be invalid", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "make-ocs-"));
    try {
      const out = path.join(dir, "bad.ocs.zip");
      const r = run(["--items", path.join(FIX, "bad-enum", "items.csv"), "--out", out]);
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/Not written: 1 error/);
      expect(r.err).toMatch(/color_primary/);
      expect(existsSync(out)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("exits 2 on usage errors", () => {
    expect(run([]).code).toBe(2);
    expect(run(["--items", "nope.csv", "--out", "x.zip"]).code).toBe(2);
    expect(run(["--items", path.join(HAND, "items.csv"), "--out", "x.zip", "--source-app", "Hand Made"]).code).toBe(2);
    expect(run(["--bogus"]).code).toBe(2);
    expect(run(["--help"]).code).toBe(0);
  });
});
