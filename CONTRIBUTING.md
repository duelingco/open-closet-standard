# Contributing

Thank you for helping make wardrobes portable.

## Proposing a change to the standard

1. Open a GitHub issue first. Say what you want to add or change, which apps need it, and show an
   example row. Discussion happens there.
2. Minor versions only add: a new optional column, a new enum value, a new manifest member. If your
   proposal renames or removes anything, it is a major version and needs a stronger case.
3. Once an issue has agreement, open a pull request that updates, together: `SPEC.md`,
   `enums.json`, `validator/src/enums.json` (a copy; a test checks they match), the JSON Schemas,
   `CHANGELOG.md`, and a sample or fixture that exercises the change. Bump `spec_version` in
   `enums.json` and in `scripts/make-samples.mjs`, then run `npm run samples` so the samples carry the
   new version.
4. Run `cd validator && npm test` and `npm run validate:samples` before pushing. The workflow runs
   both on every push and pull request.

## Listing an app

Open a pull request adding one row to `SUPPORTED_APPS.md`. Run the validator on a real export from
your app first and mention the result.

## Validator bugs and fixes

Pull requests welcome without an issue. Add a fixture under `validator/test/fixtures/` for the case
you fix.

## Style

American English spelling. No em dashes anywhere in the repository (the workflow checks). Keep the
spec text plain and short; examples beat adjectives.

## Maintainers

- James Galitsis (editor), via the JetKit project (jetkit.ai)

## License of contributions

By contributing to `SPEC.md`, `enums.json`, `schema/`, `samples/` and the other documents you agree to
dedicate your contribution to the public domain under CC0 1.0. By contributing to `validator/` you
agree to license your contribution under MIT.
