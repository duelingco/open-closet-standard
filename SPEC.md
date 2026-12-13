# Open Closet Standard (OCS) 1.0.0

OCS is a package format for moving a digitized wardrobe between apps. A package is one zip file
holding a manifest, a CSV of items, an optional CSV of outfits and the item pictures. It is meant to
be written by one app and read by another without either knowing anything about the other.

This document is the normative specification. Enum values are also published in
[enums.json](enums.json), and one-row JSON Schemas in [schema/](schema/). A validator lives in
[validator/](validator/).

Status: 1.0.0, released 2026-12-12. Spec text and samples are CC0 1.0; the validator is MIT.

## 1. Package layout

A package is a zip file. The recommended file name ends in `.ocs.zip` (for example
`my-closet-2026-12-12.ocs.zip`); readers must accept any name. Inside the zip, at the root:

| Entry | Required | What it is |
|---|---|---|
| `manifest.json` | yes | who wrote the package, when, and how many of each thing it holds |
| `items.csv` | yes | one row per wardrobe item |
| `outfits.csv` | no | one row per saved outfit |
| `images/` | no | item and outfit pictures, referenced by relative path from the CSVs |

No other entries are defined. Readers must ignore entries they do not know. Entry names use `/` as
the separator and are case-sensitive.

## 2. manifest.json

A UTF-8 JSON object with these members:

| Member | Type | Required | Rules |
|---|---|---|---|
| `spec_version` | string | yes | `MAJOR.MINOR.PATCH`; `"1.0.0"` for this version |
| `exported_at` | string | yes | ISO 8601 date-time with a zone, for example `2026-12-12T12:00:00Z` |
| `source_app` | string | yes | a stable identifier of the writing app, lowercase, for example `jetkit` |
| `source_app_version` | string | no | the writing app's own version string |
| `item_count` | integer | yes | the number of data rows in `items.csv` |
| `outfit_count` | integer | yes | the number of data rows in `outfits.csv`, `0` when absent |
| `image_count` | integer | yes | the number of files under `images/` |

Unknown members must be ignored by readers. Counts must match the files; a mismatch is an error.

## 3. CSV rules

Every CSV in a package follows these rules:

- UTF-8, no byte order mark.
- RFC 4180: comma delimiter, fields that contain a comma, a double quote, CR or LF are enclosed in
  double quotes, and a double quote inside a quoted field is doubled. Either CRLF or LF line endings.
- The first row is the header. Header names are lowercase `snake_case` (`^[a-z][a-z0-9_]*$`) and
  unique within the file.
- Every row has the same number of fields as the header.
- An empty field means "not provided". Writers must not use `null`, `N/A`, `unknown` or similar.
- Dates are ISO 8601: a date (`2026-03-01`) or a date-time with a zone (`2026-03-01T10:00:00Z`).
  Date-only columns accept either form.
- Currency codes are ISO 4217, three uppercase letters (`USD`).
- Booleans are the literal strings `true` and `false`.
- Multi-value fields hold values separated by `|` with no spaces around it: `cotton|spandex`.
  Order carries no meaning except where a column says otherwise.
- Enum values are written exactly as listed in section 6, lowercase.
- Readers must ignore columns they do not know and must tolerate missing optional columns.
- Writers must write the required columns and should write the columns they have data for. A writer
  may include a column with every field empty.

## 4. items.csv

### 4.1 Required columns

| Column | Rules |
|---|---|
| `id` | UUID version 4, lowercase recommended, unique within the file. A writer that does not store UUIDs derives or generates one and keeps its own id in `source_id` |
| `category` | one of the `category` enum values |
| `name` | non-empty free text, the item's display name |

### 4.2 Optional columns

Identity

| Column | Rules |
|---|---|
| `subcategory` | one of the `subcategory` values listed for the row's `category` |
| `brand` | free text |
| `product_url` | http or https URL |
| `sku` | free text |
| `source_app` | the app the row came from, as in the manifest; lets a reader keep provenance when packages are merged |
| `source_id` | the item's id inside `source_app` |

Appearance

| Column | Rules |
|---|---|
| `color_primary` | one of the `color` values |
| `color_secondary` | one of the `color` values |
| `color_hex` | `#RRGGBB` |
| `pattern` | one of the `pattern` values |
| `material` | multi-value, each one of the `material` values; the first is the main material |

Fit

| Column | Rules |
|---|---|
| `size` | free text as printed on the label (`M`, `32x30`, `42`) |
| `size_system` | one of the `size_system` values |
| `fit` | one of the `fit` values |

Context

| Column | Rules |
|---|---|
| `season` | multi-value, each one of the `season` values; all four means year round |
| `formality` | integer 1 (most casual) to 5 (most formal) |
| `occasions` | multi-value, each one of the `occasions` values |
| `warmth` | integer 1 (lightest) to 5 (warmest) |
| `waterproof` | boolean |

Lifecycle

| Column | Rules |
|---|---|
| `purchase_date` | ISO 8601 date |
| `purchase_price` | non-negative decimal with `.` as the separator, no thousands separators |
| `currency` | ISO 4217 code for `purchase_price` |
| `condition` | one of the `condition` values |
| `status` | one of the `status` values; an absent value means `active` |
| `last_worn` | ISO 8601 date |
| `wear_count` | non-negative integer |

Images

| Column | Rules |
|---|---|
| `image_path` | relative path of the picture inside the zip, under `images/`, for example `images/3f2a....png`; the file must exist |
| `image_url` | http or https URL of the picture, for readers that prefer not to carry files; may be present with or without `image_path` |
| `image_bg_removed` | boolean: `true` when the picture in `image_path` (or at `image_url`) has its background removed (a transparent PNG or a flat white composite) |

Free text

| Column | Rules |
|---|---|
| `notes` | free text |
| `tags` | multi-value free text |

Housekeeping

| Column | Rules |
|---|---|
| `created_at` | ISO 8601 date-time |
| `updated_at` | ISO 8601 date-time |

### 4.3 Raw companion columns

Every enum column may be accompanied by a `<column>_raw` column (`category_raw`, `subcategory_raw`,
`color_primary_raw`, `pattern_raw`, `material_raw`, `fit_raw`, `season_raw`, `formality_raw`,
`occasions_raw`, `condition_raw`, `status_raw`, `size_system_raw`, `color_secondary_raw`) carrying
the writing app's original label as free text. The `_raw` value is informational: a reader may show
it, store it or use it to pick a better value than the enum offers, but the enum column stays the
value of record. Validators do not check `_raw` columns.

## 5. outfits.csv

| Column | Required | Rules |
|---|---|---|
| `outfit_id` | yes | UUID version 4, unique within the file |
| `name` | yes | non-empty free text |
| `item_ids` | yes | multi-value, each a UUID from `items.csv`'s `id` column; at least one |
| `occasion` | no | one of the `occasions` values |
| `season` | no | multi-value, each one of the `season` values |
| `notes` | no | free text |
| `image_path` | no | relative path of a picture of the outfit, under `images/` |
| `created_at` | no | ISO 8601 date-time |
| `source_app` | no | as in items.csv |
| `source_id` | no | as in items.csv |

`item_ids` is ordered as the writing app lists the items; readers may keep or ignore the order.

## 6. Enumerations

These lists are normative for 1.0.0 and are repeated in `enums.json`.

### category

`top`, `bottom`, `dress`, `outerwear`, `shoes`, `bag`, `accessory`, `swim`, `activewear`,
`underwear`, `sleepwear`, `suit`, `jumpsuit`, `other`

### subcategory, by category

| category | subcategory values |
|---|---|
| `top` | `t_shirt`, `shirt`, `blouse`, `sweater`, `sweatshirt`, `hoodie`, `tank`, `polo`, `cardigan`, `camisole`, `bodysuit`, `tunic`, `vest`, `jersey`, `strapless`, `shrug`, `other` |
| `bottom` | `jeans`, `pants`, `chinos`, `shorts`, `skirt`, `leggings`, `sweatpants`, `tights`, `overalls`, `other` |
| `dress` | `mini`, `midi`, `maxi`, `shirt_dress`, `wrap`, `slip`, `sundress`, `gown`, `other` |
| `outerwear` | `jacket`, `coat`, `blazer`, `trench`, `parka`, `puffer`, `raincoat`, `vest`, `windbreaker`, `other` |
| `shoes` | `sneakers`, `boots`, `loafers`, `flats`, `heels`, `sandals`, `oxford`, `derby`, `mules`, `clogs`, `wedges`, `slippers`, `other` |
| `bag` | `tote`, `backpack`, `crossbody`, `shoulder`, `clutch`, `duffel`, `briefcase`, `belt_bag`, `other` |
| `accessory` | `hat`, `belt`, `scarf`, `gloves`, `sunglasses`, `tie`, `pocket_square`, `socks`, `hair_accessory`, `watch`, `jewelry`, `necklace`, `bracelet`, `earrings`, `ring`, `brooch`, `other` |
| `swim` | `one_piece`, `bikini`, `two_piece`, `trunks`, `board_shorts`, `cover_up`, `rash_guard`, `other` |
| `activewear` | `sports_bra`, `leggings`, `shorts`, `tank`, `jacket`, `jersey`, `other` |
| `underwear` | `bra`, `briefs`, `boxers`, `undershirt`, `shapewear`, `socks`, `other` |
| `sleepwear` | `pajamas`, `robe`, `nightgown`, `loungewear`, `other` |
| `suit` | `two_piece`, `three_piece`, `tuxedo`, `suit_jacket`, `suit_pants`, `other` |
| `jumpsuit` | `jumpsuit`, `romper`, `overalls`, `other` |
| `other` | `other` |

### color (for color_primary and color_secondary)

`black`, `white`, `gray`, `navy`, `blue`, `light_blue`, `red`, `burgundy`, `pink`, `orange`,
`yellow`, `green`, `olive`, `teal`, `purple`, `brown`, `tan`, `beige`, `cream`, `gold`, `silver`,
`multicolor`, `other`

### pattern

`solid`, `stripe`, `check`, `plaid`, `floral`, `print`, `polka_dot`, `animal`, `colorblock`,
`abstract`, `argyle`, `camouflage`, `chevron`, `geometric`, `graphic`, `houndstooth`, `lace`,
`marl`, `paisley`, `sequin`, `textured`, `tie_dye`, `other`

### material

`cotton`, `linen`, `wool`, `cashmere`, `silk`, `polyester`, `nylon`, `denim`, `leather`, `suede`,
`rayon`, `viscose`, `spandex`, `fleece`, `down`, `canvas`, `rubber`, `acetate`, `acrylic`,
`chiffon`, `corduroy`, `crochet`, `cupro`, `faux_fur`, `faux_leather`, `flannel`, `jersey`, `jute`,
`lace`, `merino`, `microfiber`, `modal`, `satin`, `sequin`, `shearling`, `tencel`, `tweed`,
`velvet`, `other`

### size_system

`us`, `uk`, `eu`, `intl`, `jp`, `numeric`, `other`

### fit

`slim`, `regular`, `relaxed`, `oversized`

### season

`spring`, `summer`, `fall`, `winter`

### occasions

`casual`, `work`, `formal`, `athletic`, `beach`, `evening`, `outdoor`, `travel`, `lounge`

### condition

`new`, `good`, `worn`, `retire`

### status

`active`, `stored`, `lent`, `sold`, `donated`, `lost`

## 7. Images

- Pictures live under `images/`. Any file name is allowed; using the item's `id` plus the extension
  (`images/<id>.png`) avoids collisions.
- PNG, JPEG and WebP are the recommended formats. Readers should accept at least PNG and JPEG.
- A writer should include one picture per item when it has one. A background-removed picture is
  preferred when the writer has both; `image_bg_removed` says which kind it is.
- Writers should keep pictures at or below 2000 px on the long side so a 500-item closet stays
  portable.

## 8. Identity and merging

- `id` identifies the item within the package and across packages written by the same app for the
  same wardrobe. A writer should produce the same `id` for the same item every time it exports.
- A reader importing a package should treat a row as a duplicate of an item it already holds when
  (a) it stored that `id` from an earlier import, or (b) `source_app` and `source_id` both match, or
  (c) `name`, `brand` and `category` match case-insensitively. How duplicates are handled (skip,
  replace, keep both) is the reader's choice; skipping is the recommended default.
- A reader should store the `id`, `source_app` and `source_id` it imported so a later export can
  carry them forward.

## 9. Versioning

- `spec_version` is `MAJOR.MINOR.PATCH`.
- A minor version only adds optional columns, enum values or manifest members. A reader written for
  1.0 must accept any 1.x package: unknown columns and members are ignored, and an unknown enum value
  in a 1.x package should be treated as `other` with the value kept as `_raw`.
- A patch version only clarifies text.
- A major version may rename or remove columns, enum values or files. Readers must refuse a package
  whose major version they do not know.
- Validators check against the enum lists of the version they ship; a value added in a later minor
  version is reported as an error by an older validator, so writers should state their
  `spec_version` precisely.

## 10. Conformance

A writer conforms when every package it produces passes the validator for its `spec_version` with no
errors. A reader conforms when it imports every valid 1.x package without failing on unknown columns,
members, enum values or extra zip entries, and keeps `id`, `source_app` and `source_id`.
