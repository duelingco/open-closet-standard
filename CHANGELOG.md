# Changelog

All notable changes to the Open Closet Standard. Versions follow the rules in SPEC.md section 9:
minor versions only add, major versions may rename or remove.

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
