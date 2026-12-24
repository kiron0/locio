import * as fs from "fs";
import * as path from "path";
import type { Args } from "../../cli/args.js";
import { parseCommaSeparated } from "../../cli/utils.js";
import { isBinaryFile, parseSize } from "../../utils/files.js";
import {
  detectProjectType,
  getProjectExcludes,
  type ProjectType,
} from "../detection/index.js";
import { LineCounterError } from "../errors.js";
import type { ExclusionReason } from "../types.js";
import {
  DEFAULT_IGNORED_EXTENSIONS,
  DEFAULT_RM_COMMENTS_IGNORED_EXTENSIONS,
} from "./ignored.js";

function loadDefaultIgnoredExtensions(): string[] {
  return DEFAULT_IGNORED_EXTENSIONS.map((ext) => ext.toLowerCase());
}

const DEFAULT_COMMENT_IGNORED_EXTENSIONS = new Set(
  DEFAULT_RM_COMMENTS_IGNORED_EXTENSIONS.map((ext) => ext.toLowerCase()),
);

const REPORT_FILE_NAME = /^LocIO-report\.(?:txt|json|csv|tsv|md|html)$/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function globToRegExpSource(glob: string): string {
  let source = "";
  for (const char of glob) {
    if (char === "*") source += ".*";
    else if (char === "?") source += ".";
    else source += escapeRegExp(char);
  }
  return `^${source}$`;
}

function compilePattern(pattern: string, ignoreCase: boolean): RegExp {
  const flags = ignoreCase ? "i" : undefined;
  try {
    return new RegExp(pattern, flags);
  } catch (error) {
    if (/[*?]/.test(pattern)) {
      try {
        return new RegExp(globToRegExpSource(pattern), flags);
      } catch {}
    }
    throw LineCounterError.invalidRegex(
      pattern,
      error instanceof Error ? error : undefined,
    );
  }
}

function compileSegmentPattern(pattern: string, ignoreCase: boolean): RegExp {
  return new RegExp(
    `(?:^|/)(?:${pattern})(?:/|$)`,
    ignoreCase ? "i" : undefined,
  );
}

function compileExactPattern(pattern: string, ignoreCase: boolean): RegExp {
  return new RegExp(`^(?:${pattern})$`, ignoreCase ? "i" : undefined);
}

function combinePatterns(
  patterns: RegExp[],
  ignoreCase: boolean,
): RegExp | null {
  if (patterns.length === 0) return null;
  return new RegExp(
    patterns.map((pattern) => `(?:${pattern.source})`).join("|"),
    ignoreCase ? "i" : undefined,
  );
}

function toPosixPath(value: string): string {
  return value.replace(/\\/g, "/");
}

export function getMatchDirectory(
  filePath: string,
  matchRoot: string | undefined,
): string {
  const parentDir = path.dirname(filePath);
  if (!matchRoot) return toPosixPath(parentDir);

  const relative = path.relative(matchRoot, parentDir);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return toPosixPath(parentDir);
  }
  return toPosixPath(relative);
}

function matchesPath(
  pattern: RegExp,
  filePath: string,
  matchRoot: string | undefined,
): boolean {
  if (!matchRoot) return pattern.test(filePath);
  const relative = path.relative(matchRoot, filePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return pattern.test(filePath);
  }
  const posixPath = toPosixPath(relative);
  return pattern.test(posixPath) || pattern.test(`/${posixPath}`);
}

export interface FilterPatterns {
  exclude_patterns: RegExp[];
  exclude_extensions: string[];
  include_extensions: string[];
  exclude_dirs: RegExp[];
  include_dirs: RegExp[];
  exclude_names: RegExp[];
  include_names: RegExp[];
  detected_project_type?: ProjectType;

  exclude_extensions_set?: Set<string>;
  include_extensions_set?: Set<string>;

  combined_exclude_patterns?: RegExp | null;
  combined_exclude_dirs?: RegExp | null;
  combined_exclude_names?: RegExp | null;
  max_size_bytes?: number;
  min_size_bytes?: number;
  prunable_dirs?: RegExp | null;
  match_root?: string;
  ignored_comment_extensions_set: Set<string>;
  rm_comment_extensions_set?: Set<string>;
  rm_comments_all_files: boolean;
}

export function createFilterPatterns(
  args: Args,
): FilterPatterns | LineCounterError {
  try {
    let maxSizeBytes: number | undefined;
    if (args.max_size) {
      const maxSize = parseSize(args.max_size);
      if (maxSize instanceof LineCounterError) {
        return maxSize;
      }
      maxSizeBytes = maxSize;
    }

    let minSizeBytes: number | undefined;
    if (args.min_size) {
      const minSize = parseSize(args.min_size);
      if (minSize instanceof LineCounterError) {
        return minSize;
      }
      minSizeBytes = minSize;
    }

    const detectedProjectType = detectProjectType(args.directory);
    const projectExcludes = getProjectExcludes(detectedProjectType);

    const ignoreCase = args.ignore_case;
    const exclude_patterns: RegExp[] = args.exclude_patterns.map((p) =>
      compilePattern(p, ignoreCase),
    );

    const exclude_extensions: string[] = [
      ...args.exclude_extensions.map((e) => e.replace(/^\./, "").toLowerCase()),
      ...projectExcludes.exclude_extensions.map((e) => e.toLowerCase()),
      ...loadDefaultIgnoredExtensions(),
    ];
    const uniqueExcludeExt = Array.from(new Set(exclude_extensions)).sort();
    const excludeExtensionsSet = new Set(uniqueExcludeExt);

    const include_extensions: string[] = args.include_extensions.map((e) =>
      e.replace(/^\./, "").toLowerCase(),
    );
    const includeExtensionsSet = new Set(include_extensions);

    const projectExcludeDirs = projectExcludes.exclude_dirs.map((p) =>
      compileSegmentPattern(p, ignoreCase),
    );
    const exclude_dirs: RegExp[] = [
      ...args.exclude_dirs.map((p) => compilePattern(p, ignoreCase)),
      ...projectExcludeDirs,
    ];

    const include_dirs: RegExp[] = args.include_dirs.map((p) =>
      compilePattern(p, ignoreCase),
    );

    const exclude_names: RegExp[] = [
      ...args.exclude_names.map((p) => compilePattern(p, ignoreCase)),
      ...projectExcludes.exclude_names.map((p) =>
        compileExactPattern(p, ignoreCase),
      ),
    ];

    const include_names: RegExp[] = args.include_names.map((p) =>
      compilePattern(p, ignoreCase),
    );

    const combinedExcludePatterns = combinePatterns(
      exclude_patterns,
      ignoreCase,
    );
    const combinedExcludeDirs = combinePatterns(exclude_dirs, ignoreCase);
    const combinedExcludeNames = combinePatterns(exclude_names, ignoreCase);
    const prunableDirs = combinePatterns(projectExcludeDirs, ignoreCase);

    const rmCommentsAllFiles = args.rm_comments === true;
    const rmCommentExtensionsSet =
      typeof args.rm_comments === "string"
        ? new Set(
            parseCommaSeparated(args.rm_comments).map((ext) =>
              ext.toLowerCase().replace(/^\./, ""),
            ),
          )
        : undefined;

    return {
      exclude_patterns,
      exclude_extensions: uniqueExcludeExt,
      include_extensions,
      exclude_dirs,
      include_dirs,
      exclude_names,
      include_names,
      detected_project_type: detectedProjectType,

      exclude_extensions_set: excludeExtensionsSet,
      include_extensions_set: includeExtensionsSet,
      combined_exclude_patterns: combinedExcludePatterns,
      combined_exclude_dirs: combinedExcludeDirs,
      combined_exclude_names: combinedExcludeNames,
      prunable_dirs: prunableDirs,
      max_size_bytes: maxSizeBytes,
      min_size_bytes: minSizeBytes,
      ignored_comment_extensions_set: DEFAULT_COMMENT_IGNORED_EXTENSIONS,
      rm_comment_extensions_set: rmCommentExtensionsSet,
      rm_comments_all_files: rmCommentsAllFiles,
    };
  } catch (e) {
    if (e instanceof LineCounterError) {
      return e;
    }
    return LineCounterError.io(
      `Failed to create filter patterns: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

export function shouldExcludeFile(
  filePath: string,
  args: Args,
  patterns: FilterPatterns,
  stats?: fs.Stats,
): boolean {
  return getFileExclusionReason(filePath, args, patterns, stats) !== null;
}

export function getFileExclusionReason(
  filePath: string,
  args: Args,
  patterns: FilterPatterns,
  stats?: fs.Stats,
): ExclusionReason | null {
  const fileName = path.basename(filePath);

  if (REPORT_FILE_NAME.test(fileName)) {
    return "report-file";
  }

  if (patterns.combined_exclude_patterns) {
    if (
      matchesPath(
        patterns.combined_exclude_patterns,
        filePath,
        patterns.match_root,
      )
    ) {
      return "exclude-pattern";
    }
  } else {
    for (const pattern of patterns.exclude_patterns) {
      if (matchesPath(pattern, filePath, patterns.match_root)) {
        return "exclude-pattern";
      }
    }
  }

  const ext = path.extname(filePath).replace(/^\./, "").toLowerCase();
  if (ext) {
    if (patterns.exclude_extensions_set) {
      if (patterns.exclude_extensions_set.has(ext)) {
        return "exclude-extension";
      }
    } else {
      for (const excludeExt of patterns.exclude_extensions) {
        if (ext === excludeExt.toLowerCase()) {
          return "exclude-extension";
        }
      }
    }

    if (
      patterns.include_extensions_set &&
      patterns.include_extensions_set.size > 0
    ) {
      if (!patterns.include_extensions_set.has(ext)) {
        return "include-extension";
      }
    } else if (patterns.include_extensions.length > 0) {
      let matches = false;
      for (const includeExt of patterns.include_extensions) {
        if (ext === includeExt.toLowerCase()) {
          matches = true;
          break;
        }
      }
      if (!matches) {
        return "include-extension";
      }
    }
  } else if (
    (patterns.include_extensions_set &&
      patterns.include_extensions_set.size > 0) ||
    patterns.include_extensions.length > 0
  ) {
    return "include-extension";
  }

  const parentDir = getMatchDirectory(filePath, patterns.match_root);

  if (patterns.combined_exclude_dirs) {
    if (patterns.combined_exclude_dirs.test(parentDir)) {
      return "exclude-directory";
    }
  } else {
    for (const pattern of patterns.exclude_dirs) {
      if (pattern.test(parentDir)) {
        return "exclude-directory";
      }
    }
  }

  if (patterns.include_dirs.length > 0) {
    let matches = false;
    for (const pattern of patterns.include_dirs) {
      if (pattern.test(parentDir)) {
        matches = true;
        break;
      }
    }
    if (!matches) {
      return "include-directory";
    }
  }

  if (patterns.combined_exclude_names) {
    if (patterns.combined_exclude_names.test(fileName)) {
      return "exclude-name";
    }
  } else {
    for (const pattern of patterns.exclude_names) {
      if (pattern.test(fileName)) {
        return "exclude-name";
      }
    }
  }

  if (patterns.include_names.length > 0) {
    let matches = false;
    for (const pattern of patterns.include_names) {
      if (pattern.test(fileName)) {
        matches = true;
        break;
      }
    }
    if (!matches) {
      return "include-name";
    }
  }

  if (args.no_hidden && fileName.startsWith(".")) {
    return "hidden";
  }

  const size = stats?.size;
  if (size !== undefined) {
    if (
      patterns.max_size_bytes !== undefined &&
      size > patterns.max_size_bytes
    ) {
      return "max-size";
    }

    if (
      patterns.min_size_bytes !== undefined &&
      size < patterns.min_size_bytes
    ) {
      return "min-size";
    }

    if (args.no_empty && size === 0) {
      return "empty";
    }
  }

  if (args.no_binary && isBinaryFile(filePath)) {
    return "binary";
  }

  return null;
}
