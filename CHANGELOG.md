# Changelog

## [1.1.1] - 2026-12-16

- Apply nested `.gitignore` rules within their own directories and skip excluded directories during traversal.
- Detect duplicate files beyond the first 1,000 files and exclude generated LocIO reports from counts.
- Preserve directives, line endings and file permissions when removing comments. Reject `--rm-comments` in watch mode.
- Refuse to write through symbolic links. Configured export paths must be relative and stay inside the project.
- Finish writing large stdout reports before exiting and correct escaping and column alignment in exported reports.
- Remove local usage tracking and update dependencies.
