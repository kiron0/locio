# LocIO

**A powerful CLI tool to count lines and files in directories with extensive filtering options.**

## Features

- **Count files and lines** recursively in directories
- **Multiple directories** - scan several paths in one command
- **Workspace support** - find and scan npm, Yarn and pnpm packages with `--workspaces`
- **Extensive filtering** - patterns, extensions, directories, file names
- **Multiple extensions** - comma-separated extension lists (e.g., `rs,ts,js`)
- **Size filtering** - exclude files by minimum/maximum size
- **Binary detection** - automatically exclude binary files
- **Comment analysis** - count comment lines separately (full-line and inline)
- **Remove comments** - strip comments from code files, leaving a file unchanged when it cannot be edited safely
- **Safe comment previews** - inspect comment removal with `--dry-run`
- **Pipe-friendly output** - stream any report format with `--stdout`
- **Explain exclusions** - see why candidate files were skipped
- **Config generator** - create `.lociorc.json` with `--init`
- **Gitignore control** - bypass `.gitignore` rules when needed
- **CI-ready exit codes** - distinguish success, fatal errors, and partial scans
- **Project type detection** - automatically detects project type (Node.js, Rust, Python, etc.)
- **Auto-excludes** - automatically applies common excludes based on detected project type
- **Export reports** - save results in multiple formats: `txt`, `json`, `csv`, `tsv`, `markdown`, `html`
- **Watch mode** - automatically rescan on file changes
- **Top files/dirs** - show largest files and directories with most files
- **Duplicate detection** - find files with identical content using `--duplicates`
- **Fast and efficient** - built with TypeScript
- **Rich statistics** - detailed breakdown by file extension and directory

## Quick Start

LocIO requires Node.js 22.12.0 or later.

### Run with npx (no global install)

```bash
npx locio@latest
```

### Install globally with npm

```bash
npm install -g locio
```

### Your First Count

```bash
# Count files and lines in current directory
locio

# Count in specific directory
locio /path/to/directory

# Count only TypeScript files (dot is optional: .ts or ts both work)
locio --include-ext ts,tsx --stats
```

## Documentation

**[Full Documentation Available Here](https://locio.js.org)**

The documentation includes:

- Complete CLI reference
- All filtering options and patterns
- Advanced examples and use cases
- Export format specifications (JSON, CSV, TSV, Markdown, HTML)
- Best practices and tips

## Basic CLI Usage

```bash
# Count files and lines
locio

# Count only files
locio --files-only

# Count only lines
locio --lines-only

# Exclude patterns
locio --exclude ".*\.log$" --exclude-dir node_modules

# Include only specific extensions (comma-separated, dots optional)
locio --include-ext rs,ts,js --stats

# Export report in JSON format
locio --stats --export json

# Comment counts are included by default
locio --stats

# Remove comments from TypeScript files
locio --rm-comments ts --dry-run
locio --rm-comments ts

# Pipe JSON directly to another command
locio --stdout json --no-progress | jq '.files'

# Explain exclusions
locio --explain

# Create a starter configuration
locio --init

# Watch directory for changes
locio --watch
```

## Quick Example

```bash
# Count TypeScript source files with statistics
locio --include-ext ts,tsx --stats

# Count TypeScript files excluding node_modules (multiple extensions supported)
locio --include-ext ts,tsx --exclude-dir node_modules

# Count with size limits and binary exclusion
locio --max-size 5MB --no-binary --stats

# Export JSON report (writes to reports/LocIO-report.json)
locio --stats --export json

# Count comments and show code vs comments ratio
locio --code-vs-comments --stats

# Remove comments from JavaScript and TypeScript files
locio --rm-comments js,ts --dry-run
locio --rm-comments js,ts

# Include files ignored by .gitignore
locio --no-gitignore --explain

# Show top 10 largest files
locio --stats --top-files 10

# Watch mode with statistics
locio --watch --stats
```

## Removing comments

`--rm-comments` edits files in place, so preview the changes first:

```bash
locio src --rm-comments ts,tsx --dry-run
```

Run the same command without `--dry-run` to apply them.

- **Strings stay intact.** Comment markers inside multi-line strings, heredocs, JSX text and raw strings are treated as code.
- **Unclear files are skipped.** If LocIO cannot tell comments from code, it leaves the file unchanged and says so. Go files that use cgo are always skipped.
- **Directives are kept**, including license headers, `eslint-disable`, `@ts-ignore` and `//go:build`.
- **Documents and config files are never edited**, including Markdown, JSON, YAML, TOML and HTML.

List each extension you want: `ts` does not include `tsx`. `--rm-comments` cannot be combined with `--watch`.

## Matching paths

`--exclude` takes a regular expression and matches it against each file's path inside the scanned directory. Parent folders are not considered. This skips the top-level `logs` folder:

```bash
locio --exclude "^logs/"
```

## Automation exit codes

- `0` — completed successfully
- `1` — fatal error; no usable scan completed
- `2` — partial result; one or more targets/files failed

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for what changed in each release.

---

_"LocIO: Count your code, not your worries."_
