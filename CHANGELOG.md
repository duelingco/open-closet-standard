# Changelog

All notable changes to the Open Closet Standard. Versions follow the rules in SPEC.md section 9:
minor versions only add, major versions may rename or remove.

## 1.0.1 (2026-12-13)

Documents and tools only. The specification is unchanged and `spec_version` stays `1.0.0`.

- `HOW_TO_MAKE_ONE.md`: a guide for making a package by hand with a spreadsheet and a folder of photos.
- `templates/`: `items.template.csv` (the full header in spec order, a shirt with every column and a
  pair of boots with only the required ones), `outfits.template.csv`, `manifest.template.json`, and a
  placeholder picture so the templates build into a valid package.
- `tools/make-ocs/`: a Node command that builds a package from a hand-made CSV: fills in missing ids,
  finds pictures by id or by name, writes the manifest, validates, and refuses to write an invalid zip.
- The workflow runs the `make-ocs` tests and builds and validates a package from the templates.
- Build notes for the tooling in `docs/NOTES.md`.

## 1.0.0 (2026-12-12)

First release.

- Package layout: `manifest.json`, `items.csv`, optional `outfits.csv`, optional `images/`.
- `items.csv` with three required columns (`id`, `category`, `name`) and 33 optional ones across
  identity, appearance, fit, context, lifecycle, images, free text and housekeeping, plus `_raw`
  companions for every enum column.
- `outfits.csv` with `outfit_id`, `name`, `item_ids` and seven optional columns.
- Enumerations for category (14), subcategory (per category), color (23), pattern (23), material
  (39), size_system, fit, season, occasions, condition and status.
- JSON Schemas for a manifest, an item row and an outfit row.
- Three sample packages and a validator with CLI and library forms.
