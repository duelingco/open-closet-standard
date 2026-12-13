# How to make an OCS file by hand

You do not need to be a developer. You need a spreadsheet app and a folder of photos. At the end you
will have one file, `my-closet.ocs.zip`, that any app on the [supported apps list](SUPPORTED_APPS.md)
can import.

## 1. What you need

- A spreadsheet app: Excel, Google Sheets, Numbers or LibreOffice.
- A folder with a photo of each item you want to include. Photos are optional.
- The two templates in this repository: [templates/items.template.csv](templates/items.template.csv)
  and [templates/outfits.template.csv](templates/outfits.template.csv). Download them.

## 2. Fill in the template

Open `items.template.csv` in your spreadsheet app. The first row is the column names. Keep it as it is.
The next two rows are examples: a shirt with every column filled, and a pair of boots with only the
three required columns. Delete the examples or type over them.

One row per item. Only three columns are required:

| Column | What to put |
|---|---|
| `id` | a UUID (see below), different for every row |
| `category` | one of: `top`, `bottom`, `dress`, `outerwear`, `shoes`, `bag`, `accessory`, `swim`, `activewear`, `underwear`, `sleepwear`, `suit`, `jumpsuit`, `other` |
| `name` | what you call the item, for example `Blue oxford shirt` |

Every other column can stay empty. Fill the ones you know. Columns with a fixed list of values
(`color_primary`, `pattern`, `material`, `season`, `fit` and so on) accept only the words listed in
[enums.json](enums.json), in lowercase. For more than one value put a `|` between them, like
`spring|fall`.

### Getting an id

Every row needs a UUID version 4. It looks like `8c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f`: five groups of
letters and digits, with a `4` at the start of the third group and an `8`, `9`, `a` or `b` at the start
of the fourth.

You do not need to write code to get one:

- Open [uuidgenerator.net/version4](https://www.uuidgenerator.net/version4). Each visit shows a new
  one. Copy it into the `id` cell.
- Or leave the `id` cell empty and let the `make-ocs` tool (step 6) fill it in for you.

Any text works for a hand-made file as long as it is a valid UUID v4 and no two rows share one. If you
already number your items some other way (`shirt-1`, `A17`), put that in `source_id` and leave `id`
for the UUID.

## 3. Name your photos

Put every photo in one folder, for example `photos`. Then, for each row that has a photo, write the
path in the `image_path` column with `images/` in front:

```
images/blue-oxford-shirt.png
```

Use the photo's real file name. PNG and JPEG both work. Keep the long side at or under 2000 pixels so
the file stays small.

Shortcut: name the photo after the item's id (`8c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f.png`) or after the
item's name in lowercase with hyphens (`black-chelsea-boots.png`), leave `image_path` empty, and the
`make-ocs` tool will match them for you.

## 4. Outfits (optional)

Open `outfits.template.csv`. One row per outfit. Give it an `outfit_id` (another UUID, or leave it
empty for the tool), a `name`, and the ids of its items in `item_ids` with a `|` between them:

```
8c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f|2b7c9d0e-1f2a-4b3c-9d4e-5f6a7b8c9d0e
```

Every id in `item_ids` must be the `id` of a row in `items.csv`.

## 5. Export as CSV

Save each sheet as CSV with UTF-8 encoding:

- Excel: File, Save As, file type "CSV UTF-8 (Comma delimited)". Name them `items.csv` and `outfits.csv`.
- Google Sheets: File, Download, "Comma Separated Values (.csv)".
- Numbers: File, Export To, CSV, text encoding "Unicode (UTF-8)".

Excel adds an invisible marker at the start of the file. The `make-ocs` tool removes it. If you build
the zip by hand (step 7) and the validator complains about a "BOM", open the file in a text editor and
save it again as plain UTF-8.

## 6. Build the zip with the tool (recommended)

The tool fills in missing ids, matches photos, writes `manifest.json`, checks everything and writes
the zip. Nothing is written if something is wrong; it tells you what.

You need [Node.js](https://nodejs.org) 20 or newer, and a copy of this repository (the green "Code"
button, "Download ZIP", then unzip it). Then, in a terminal, from the repository folder:

```sh
cd tools/make-ocs
npm install
cd ../..
node tools/make-ocs/make-ocs.mjs --items items.csv --outfits outfits.csv --images ./photos --out my-closet.ocs.zip --source-app "hand-made"
```

Leave out `--outfits` if you have no outfits, and `--images` if you have no photos. The last line it
prints says how many items, outfits and pictures went in. If you see `Not written`, fix the lines it
lists and run it again.

## 7. Build the zip by hand (if you prefer)

Make a folder with exactly this inside:

```
my-closet/
  manifest.json
  items.csv
  outfits.csv        (only if you have outfits)
  images/
    blue-oxford-shirt.png
    black-chelsea-boots.png
```

`manifest.json` is a short text file. Copy
[templates/manifest.template.json](templates/manifest.template.json) and change the numbers:
`item_count` is the number of rows in `items.csv` (not counting the header), `outfit_count` the rows in
`outfits.csv` (`0` if you have none), `image_count` the number of files in `images/`. Set `exported_at`
to today, in the form `2026-01-31T12:00:00Z`.

Then zip the contents, not the folder:

- Windows: open `my-closet`, select everything inside it, right-click, "Send to", "Compressed
  (zipped) folder". Rename the result `my-closet.ocs.zip`.
- macOS: open `my-closet`, select everything inside it, right-click, "Compress". Rename
  `Archive.zip` to `my-closet.ocs.zip`.

The test: when you open the zip, `manifest.json` and `items.csv` are at the top level, not inside a
`my-closet` folder. If they are inside a folder, you zipped the folder instead of its contents.

## 8. Check it

From the repository folder:

```sh
cd validator
npm install
node bin/ocs-validate.js ../my-closet.ocs.zip
```

Or, once the validator is on npm, `npx ocs-validate my-closet.ocs.zip`. A good file prints `valid`.
Errors come with the file, the line and the column.

If you used `make-ocs` in step 6, the file was already checked.

## 9. Import it

Open an app from [SUPPORTED_APPS.md](SUPPORTED_APPS.md) and look for its import option. In JetKit it is
under Settings, "Your data". The app shows you what is in the file before it adds anything.
