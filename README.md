# Open Closet Standard (OCS)

A free, open, versioned file format for moving a digital closet between apps.

An OCS package is one zip file: a `manifest.json`, an `items.csv` with one row per garment, an
optional `outfits.csv`, and an `images/` folder with the pictures. Any app can write one, any app
can read one, and nobody needs an account anywhere to do either. The spec and the samples are
released under CC0 1.0 (public domain); the validator is MIT.

- Specification: [SPEC.md](SPEC.md) (version 1.0.0)
- Enum values: [enums.json](enums.json)
- JSON Schemas for one row of each CSV and for the manifest: [schema/](schema/)
- Sample packages: [samples/](samples/) (`minimal`, `typical`, `maximal`, with their unzipped
  sources under `samples/src/`)
- Validator (CLI and library): [validator/](validator/)
- Apps that read or write OCS: [SUPPORTED_APPS.md](SUPPORTED_APPS.md)

Editor: James Galitsis. Reference implementation: [JetKit](https://jetkit.ai) (export and import in
the web app's Settings page).

## Why

People put real work into digitizing a wardrobe: photographing every piece, cutting out backgrounds,
tagging colors and seasons. Today that work is locked to whichever app they used first. OCS gives it a
portable shape, the way a `.ics` file does for calendars, so switching apps, keeping a backup, or
running two apps side by side is a file copy, not a redo.

## Quick start for app developers

### Write a package

1. Make `items.csv` with at least the `id`, `category` and `name` columns. `id` is a UUID v4; if
   your ids are not UUIDs, derive one deterministically from your own id and keep yours in
   `source_id`. Add any other columns from the spec you have data for. Enum columns use the
   lowercase values in `enums.json`; put your original label in `<column>_raw` if you like.
2. Optionally make `outfits.csv`: `outfit_id`, `name`, `item_ids` (pipe separated ids from
   `items.csv`).
3. Put pictures under `images/` and reference them from `image_path`.
4. Write `manifest.json` with `spec_version`, `exported_at`, `source_app`, and the three counts.
5. Zip the four things at the root of the archive and name it `something.ocs.zip`.
6. Run the validator on the result before you ship.

### Read a package

1. Unzip. Refuse the package if `manifest.json` is missing or its major version is not one you know.
2. Parse `items.csv` as RFC 4180 CSV. Ignore columns you do not know. Tolerate missing optional
   columns. Treat an unknown enum value as `other` and keep the original.
3. Store `id`, `source_app` and `source_id` on each item you create so a later export carries them
   forward, and use them to detect duplicates on a re-import (see SPEC.md section 8).
4. Load the pictures from `image_path`, or from `image_url` when there is no file.

### Run the validator

```sh
npx ocs-validate my-closet.ocs.zip
npx ocs-validate my-closet.ocs.zip --json
```

Or from a checkout of this repository:

```sh
cd validator
npm ci
npm test
node bin/ocs-validate.js ../samples/typical.ocs.zip
```

As a library:

```js
import { validatePackage } from "ocs-validate";
const result = validatePackage(zipBytes); // Uint8Array or ArrayBuffer
// { ok, errors: [{ file, line, column, message }], warnings: [...], stats: { items, outfits, images, spec_version, source_app } }
```

The validator checks: the manifest is present and well formed, `items.csv` is present with the
required headers, every `id` is a UUID v4 and unique, enum values are valid (and each `subcategory`
belongs to its `category`), dates, booleans and numeric ranges are well formed, every `image_path`
exists in the zip, every outfit `item_id` is an item, and the manifest counts match the files.
Unknown columns and stray files are warnings, never errors.

## Make a file by hand

No app yet, or a closet that lives in a spreadsheet? [HOW_TO_MAKE_ONE.md](HOW_TO_MAKE_ONE.md) walks
through it without code: fill in [templates/items.template.csv](templates/items.template.csv) in
Excel or Google Sheets, put the photos in a folder, and either zip it yourself or let `make-ocs`
build and check the file:

```sh
node tools/make-ocs/make-ocs.mjs --items items.csv --outfits outfits.csv --images ./photos --out my-closet.ocs.zip --source-app "hand-made"
```

## Tools

| Tool | What it does | Where |
|---|---|---|
| `ocs-validate` | checks a package and prints every error with its file, line and column; also a library (`validatePackage`, `validateFiles`) | [validator/](validator/), `npx ocs-validate file.ocs.zip` once published |
| `make-ocs` | builds a package from a hand-made `items.csv`, an optional `outfits.csv` and a folder of photos: fills in missing ids, finds pictures by id or by name, writes `manifest.json`, validates, and refuses to write an invalid zip | [tools/make-ocs/](tools/make-ocs/), `node tools/make-ocs/make-ocs.mjs --help` |

Both run on Node 20 or newer with no build step. Each has its own `npm install` inside its folder.

## List your app

Open a pull request adding one row to [SUPPORTED_APPS.md](SUPPORTED_APPS.md): the app's name, whether
it exports, whether it imports, and a link. Please run the validator on a real export from your app
first and mention the result in the PR.

## Repository layout

```
SPEC.md                 the specification
enums.json              every enumeration, one JSON object
schema/                 JSON Schema (draft 2020-12) for one items.csv row, one outfits.csv row, and the manifest
samples/                minimal, typical and maximal packages, plus their sources under samples/src/
scripts/make-samples.mjs  rebuilds the samples deterministically
validator/              the ocs-validate npm package (MIT): CLI, library, vitest tests, broken fixtures
templates/              items.csv, outfits.csv and manifest.json to fill in by hand (HOW_TO_MAKE_ONE.md)
tools/make-ocs/         builds and validates a package from a hand-made CSV and a folder of photos
HOW_TO_MAKE_ONE.md      the guide for making a package without code
docs/NOTES.md           build notes for the tooling and documents
SUPPORTED_APPS.md       who reads and writes OCS
CHANGELOG.md            what changed in each version
CONTRIBUTING.md         how to propose a change
LICENSE                 CC0 1.0 for the spec, schemas and samples
validator/LICENSE       MIT for the validator code
```

## Licensing

Two licenses on purpose. The specification, the enum lists, the schemas and the sample packages are
dedicated to the public domain under CC0 1.0 ([LICENSE](LICENSE)) so any app, open or closed, can
implement OCS without asking. The validator is software and carries the MIT license
([validator/LICENSE](validator/LICENSE)) so it can be published to npm and reused with the usual
attribution.

## Style

Documents in this repository use American English spelling and no em dashes.
