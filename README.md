<div align="center">

<img src="https://raw.githubusercontent.com/kiron0/locio/main/images/icon.svg" alt="" width="96" height="96">

# LocIO

See what your project is made of. LocIO counts files and lines by language, separates code from comments and blank lines, and saves the result as a report you can share.

[Website](https://locio.js.org) · [Get started](https://locio.js.org/get-started) · [CLI reference](https://locio.js.org/usage) · [Changelog](https://github.com/kiron0/locio/blob/main/CHANGELOG.md)

[![npm version](https://img.shields.io/npm/v/locio.svg)](https://www.npmjs.com/package/locio)
[![MIT license](https://img.shields.io/npm/l/locio.svg)](https://github.com/kiron0/locio/blob/main/LICENSE)

</div>

## Count a project in one command

Run it in any folder. LocIO works out the project type, follows your `.gitignore` and skips build folders, so the numbers are about your code.

<img src="https://raw.githubusercontent.com/kiron0/locio/main/images/count.png" alt="LocIO counts 86 files and 10,750 lines in a Next.js project, with files, lines and size for each language" width="800">

## Share it as a report

`npx locio --stats --export html` saves a page with charts, tables, a folder graph and a treemap you can zoom. You can also export JSON, CSV, TSV, Markdown or plain text.

<img src="https://raw.githubusercontent.com/kiron0/locio/main/images/report.png" alt="Part of the HTML report: a bar chart and a table of files, lines, code, comments and size by language" width="800">

## Clear out old comments

`--rm-comments` removes comments from your code. Add `--dry-run` to see which files would change before anything is written.

<img src="https://raw.githubusercontent.com/kiron0/locio/main/images/comments.png" alt="A dry run lists four files that would have their comments removed" width="800">

Text that only looks like a comment, such as a URL in a string or `//` in JSX, stays. So do license headers and directives like `eslint-disable`, `@ts-ignore` and `//go:build`. If LocIO cannot tell comments from code, it leaves the file alone and says so.

## And the rest

| Feature             | Details                                                                         |
| ------------------- | ------------------------------------------------------------------------------- |
| **Filters**         | Choose files by extension, name, folder, path, size or depth                    |
| **Monorepos**       | Finds and scans npm, Yarn, pnpm and Lerna packages with `--workspaces`          |
| **Several folders** | Pass more than one path and get a combined report                               |
| **Duplicates**      | Finds files with the same content                                               |
| **Largest files**   | Lists the biggest files, and the folders with the most files                    |
| **Watch mode**      | Counts again when a file changes                                                |
| **Skipped files**   | `--explain` tells you why a file was left out                                   |
| **Scripts**         | `--stdout` prints clean JSON or CSV, and exit codes tell you when a scan failed |

## Quick start

You need Node.js 22.12 or newer.

```bash
npx locio@latest
```

To keep the command around:

```bash
npm install -g locio
```

## Commands

| Command                                | What it does                                    |
| -------------------------------------- | ----------------------------------------------- |
| `locio`                                | Count the current folder                        |
| `locio src tests`                      | Count several folders together                  |
| `locio --stats`                        | Add details by extension and folder             |
| `locio --include-ext ts,tsx`           | Count only some file types                      |
| `locio --exclude-dir fixtures`         | Leave out a folder                              |
| `locio --exclude "^logs/"`             | Leave out paths that match a regular expression |
| `locio --top-files 10`                 | Show the ten largest files                      |
| `locio --code-vs-comments`             | Show the ratio of code to comments              |
| `locio --duplicates`                   | Find files with the same content                |
| `locio --workspaces`                   | Scan every package in a monorepo                |
| `locio --export json,html`             | Save reports in the `reports` folder            |
| `locio --stdout json --no-progress`    | Print JSON for another command                  |
| `locio --rm-comments ts,tsx --dry-run` | Preview comment removal                         |
| `locio --watch`                        | Count again on every change                     |

`--exclude` looks at the path inside the folder you scan, so `^logs/` matches only the top-level `logs` folder. [All options](https://locio.js.org/usage)

## Settings

`locio --init` creates `.lociorc.json`. Options you type on the command line win over the file.

| Setting              | Same as         | Purpose                                 |
| -------------------- | --------------- | --------------------------------------- |
| `include_extensions` | `--include-ext` | Count only these file types             |
| `exclude_extensions` | `--exclude-ext` | Leave these file types out              |
| `exclude_dirs`       | `--exclude-dir` | Leave these folders out                 |
| `exclude_patterns`   | `--exclude`     | Leave out paths that match              |
| `max_size`           | `--max-size`    | Skip files over a size, such as `"5MB"` |
| `stats`              | `--stats`       | Always show the details                 |
| `export`             | `--export`      | Always save a report, such as `"json"`  |
| `dry_run`            | `--dry-run`     | Make `--rm-comments` a preview only     |
| `export_path`        | `--export-path` | Folder for reports, inside the project  |

## Exit codes

| Code | Meaning                                         |
| ---- | ----------------------------------------------- |
| `0`  | Everything was counted                          |
| `1`  | Nothing usable was counted                      |
| `2`  | Some folders or files failed, the rest are fine |

## Before you rely on it

- `--rm-comments` changes your files in place. Commit first, so you can undo it.
- List every extension you want: `ts` does not include `tsx`.
- Markdown, JSON, YAML, TOML, HTML and other document or config files never lose their comments. Go files that use cgo are skipped too.
- A line with both code and a comment counts as code and as an inline comment, but only once in the total.
- The HTML report loads its chart scripts from jsDelivr, so the charts need a connection.

## Links

[Website](https://locio.js.org) · [Report a bug](https://github.com/kiron0/locio/issues) · [Changelog](https://github.com/kiron0/locio/blob/main/CHANGELOG.md) · [MIT license](https://github.com/kiron0/locio/blob/main/LICENSE)
