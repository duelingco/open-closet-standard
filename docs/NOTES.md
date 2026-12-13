# Build notes

Decisions and assumptions made while building this repository, newest first. The spec itself is in
`SPEC.md`; this file is about the tooling and the documents around it.

## Hand-authoring kit (2026-12-13, version 1.0.1)

Added: `templates/`, `HOW_TO_MAKE_ONE.md`, `tools/make-ocs/`, README sections, CI steps. No spec
change: `spec_version` in `enums.json` and the samples stays `1.0.0`; `1.0.1` is the repository and
tool version in `CHANGELOG.md` and the two `package.json` files.

Assumptions:

1. **The templates must validate as a package.** CI builds a zip from them, so the shirt row's
   `image_path` points at a real file, `templates/images/blue-oxford-shirt.png` (a 1 x 1 placeholder).
   The shoes row has only the three required columns and nothing else, as asked; its 33 empty
   fields are written as empty cells.
2. **"Every column" for the shirt row** means every one of the 36 spec columns, `image_url` included
   (an example.com address). The `_raw` companions are not in the template: they are for apps that
   carry a native label, which a hand-made file does not have.
3. **Line endings.** `.gitattributes` already stores every `*.csv` byte for byte (`-text`) because the
   samples use CRLF as RFC 4180 does. The templates are stored with LF, as the brief asked, via a
   later, more specific `templates/*.csv text eol=lf` line (last match wins). The validator accepts
   both; `make-ocs` writes CRLF into the zip as the samples do.
4. **`make-ocs` is its own small npm package** (`tools/make-ocs/package.json`) with `ocs-validate` as a
   `file:../../validator` dependency, so it reuses the validator in this repository without a copy
   and without a build step. `npm install` in `tools/make-ocs` is the one setup step; the guide says so.
5. **Non-UUID ids are kept, not rejected.** The spec says a writer that does not store UUIDs derives
   or generates one and keeps its own id in `source_id`. `make-ocs` does exactly that for a row whose
   `id` is not a UUID v4 (when `source_id` is empty), generates a fresh UUID, and rewrites outfits
   that named the old id. A blank id just gets a fresh UUID.
6. **Picture matching** when `image_path` is empty: a file in the images folder named `<id>.<ext>`,
   else `<slug(name)>.<ext>` where the slug is lowercase ASCII with hyphens. A set `image_path` is
   looked up by its file name in the images folder, then as a path under the images folder, then as
   a path next to the CSV; a bare file name is rewritten under `images/`. A referenced picture that
   is not found is an error (the validator would say the same), so the zip is not written.
7. **Pictures nobody references** are not copied into the zip, so `image_count` stays equal to the
   files under `images/` and the validator has nothing to warn about.
8. **Excel's BOM** is accepted on input (`csv-parse` with `bom: true`) and never written, because the
   validator refuses a BOM inside the package.
9. **Column order in the written CSV** is the spec's order for known columns, then any unknown
   column in the order it appeared. Unknown columns are kept (the validator warns, readers ignore).
10. **Exit codes**: 0 written, 1 the package would be invalid (errors printed, nothing written),
    2 usage or file error. Warnings are printed and do not stop the write.
11. **UUID generator link** in the guide: uuidgenerator.net/version4, a plain site that needs no
    account. Any other v4 generator is fine; the guide says any unique valid v4 text works.
12. **`npx ocs-validate`** is still not published to npm. The guide gives the checkout path first and
    mentions `npx` as the future form, so it does not promise what does not exist yet.
13. **CI** builds the templates into a zip under the runner's temp folder and validates it with the
    repository's validator, after running the `make-ocs` tests. The samples step is unchanged.
