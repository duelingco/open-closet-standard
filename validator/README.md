# ocs-validate

Validator for [Open Closet Standard](https://github.com/duelingco/open-closet-standard) packages.
MIT licensed. Two runtime dependencies: `fflate` (zip) and `csv-parse` (CSV).

```sh
npx ocs-validate my-closet.ocs.zip          # human readable, exit 1 on errors
npx ocs-validate a.ocs.zip b.ocs.zip --json # machine readable
```

```js
import { validatePackage, validateFiles } from "ocs-validate";

validatePackage(zipBytes);
// { ok, errors: [{ file, line, column, message }], warnings, stats: { items, outfits, images, spec_version, source_app } }

validateFiles({ "manifest.json": text, "items.csv": text, "outfits.csv": text, imagePaths: ["images/a.png"] });
```

`line` is the 1-based line in the CSV (header is line 1) or 0 for a whole-file problem; `column` is
the header name or `""`.

Tests: `npm test` (vitest) runs the three sample packages and the broken fixtures in `test/fixtures/`.
