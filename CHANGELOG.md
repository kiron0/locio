# Changelog

Published versions link to their source on GitHub. Release dates use Dhaka time (UTC+6).

## [1.1.2] - 2026-12-24

- Fix `--rm-comments` deleting code. It now understands multi-line strings, heredocs, JSX text, raw strings and nested comments, and leaves a file unchanged when it cannot tell comments from code. Go files that use cgo are also left unchanged.
- Fix `dry_run` in the config file being ignored, which let `--rm-comments` change files when a preview was expected.
- Fix `--export` failing when no format is given. It now saves a text report.
- Fix `--watch --export` rescanning forever after a single change.
- Match `--exclude` patterns against paths inside the scanned directory, so a parent folder with the same name no longer hides every file.
- Verify the chart scripts loaded by HTML reports.
- Replace terminal control codes in displayed file names.
- Count files whose extension matches a built-in object name, such as `.constructor`.

## [1.1.1] - 2026-12-16

- Apply nested `.gitignore` rules within their own directories and skip excluded directories during traversal.
- Detect duplicate files beyond the first 1,000 files and exclude generated LocIO reports from counts.
- Preserve directives, line endings and file permissions when removing comments. Reject `--rm-comments` in watch mode.
- Refuse to write through symbolic links. Configured export paths must be relative and stay inside the project.
- Finish writing large stdout reports before exiting and correct escaping and column alignment in exported reports.
- Remove local usage tracking and update dependencies.

## [1.1.0] - 2026-07-30

- Preview comment removal with `--rm-comments --dry-run` before changing files.
- Pipe a report to another command with `--stdout`. Use `--explain` to see why files were excluded.
- Generate `.lociorc.json` with `--init`, overwrite it with `--force`, or bypass ignore rules with `--no-gitignore`.
- Return exit code `2` for partial results so scripts can distinguish them from successful scans (`0`) and fatal errors (`1`).
- Raise the minimum supported Node.js version to 22.12.0.

## [1.0.6] - 2026-03-23

- Reject invalid numeric options and unsupported export formats before scanning.
- Detect duplicates across scan targets and apply directory filters when scanning a single file.
- Save reports beside a scanned file and include all scan targets in multi-directory reports.
- Omit line metrics from files-only reports and print only the requested count in quiet mode.

## [1.0.5] - 2026-02-13

- Scan multiple directories in one command and discover npm, Yarn and pnpm workspace packages with `--workspaces`.
- Find duplicate files by content with `--duplicates` and group statistics by programming language.
- Load project settings from `.lociorc.json` or `locio.config.json`.

## [1.0.2] - 2025-12-31

- Stream large files when counting lines and cache file metadata during scans.
- Set the delay before rescanning changed files with `--watch-debounce`.
- Declare Node.js 18 as the minimum supported runtime.

## [1.0.1] - 2025-12-26

- Enable comment counting and progress output by default. Add `--no-comments` and `--no-progress` to disable them.
- Improve comment detection around regular expression literals.
- Suggest similar flags when a command contains an unknown option.

## [1.0.0] - 2025-12-25

- Count comment lines, compare code and comment totals, and remove comments from selected file types.
- Rescan on file changes with `--watch`. List the largest files and directories with the most files using `--top-files` and `--top-dirs`.
- Add HTML and Markdown reports, export several formats in one run, and choose the output directory with `--export-path`.

## [0.1.3] - 2025-12-25

- Rewrite the CLI in TypeScript and ship compiled JavaScript so users can run LocIO with Node.js without installing Rust.
- Remove the `lc` alias. Use `locio` to run the CLI.

## [0.1.2] - 2025-12-24

- Include the Rust source and Cargo lockfile in the npm package and build the CLI during installation.

## [0.1.1] - 2025-12-24

- Accept comma-separated lists in `--include-ext` and `--exclude-ext`.
- Save plain text, JSON, CSV and TSV reports with `--export`.
- Add the `lc` command alias and the `-v` shortcut for `--version`.

## [0.1.0] - 2025-12-24

- Publish the first Rust CLI on npm for recursively counting files and lines.
- Filter scans by name, extension, directory, size and depth. Show detailed statistics with `--stats`.

[1.1.0]: https://github.com/kiron0/locio/compare/7df370e50d2447c117918cd4d785607e2860604b...993d224ecfbe6d4b96c3e2eac6d650fd85294caa
[1.0.6]: https://github.com/kiron0/locio/compare/ff5bd3bc68d21cd54596fff872016b546876c54d...7df370e50d2447c117918cd4d785607e2860604b
[1.0.5]: https://github.com/kiron0/locio/compare/38d79350248f775d1b9e0801e9f14b003c6559d3...ff5bd3bc68d21cd54596fff872016b546876c54d
[1.0.2]: https://github.com/kiron0/locio/compare/6faffe93a8689a68a4027b3cb8f94d2f170d38f6...38d79350248f775d1b9e0801e9f14b003c6559d3
[1.0.1]: https://github.com/kiron0/locio/compare/8e47021e41e33142c72f65f02793e5e1482a3d1c...6faffe93a8689a68a4027b3cb8f94d2f170d38f6
[1.0.0]: https://github.com/kiron0/locio/compare/45d39321d900744078d2359c1625f44369d4c695...8e47021e41e33142c72f65f02793e5e1482a3d1c
[0.1.3]: https://github.com/kiron0/locio/compare/5edfa4387d26ff23ee005b6e401c62f30bc11b9d...45d39321d900744078d2359c1625f44369d4c695
[0.1.2]: https://github.com/kiron0/locio/compare/b53e5737646b39722ad72d6f420cc9120c363cfc...5edfa4387d26ff23ee005b6e401c62f30bc11b9d
[0.1.1]: https://github.com/kiron0/locio/compare/2069db396cc9b8d618cec40e6903d0fd63efb767...b53e5737646b39722ad72d6f420cc9120c363cfc
[0.1.0]: https://github.com/kiron0/locio/tree/2069db396cc9b8d618cec40e6903d0fd63efb767
