import * as path from "path";
import type { Args } from "../../cli/args.js";
import {
  removeCommentsFromFile,
  toDisplayText,
} from "../../utils/formatting/index.js";
import { ErrorCode, LineCounterError } from "../errors.js";
import type { FilterPatterns } from "../filter/index.js";
import type { Summary } from "../types.js";
import * as fs from "fs";
import type { FileStatsCache } from "./scanner-cache.js";
import {
  createCommentStats,
  createFileDetail,
  normalizeExtension,
  processFileStatistics,
  processFileStatisticsWithContent,
  updateSummaryWithFile,
} from "./scanner-utils.js";
import {
  recordFileExclusion,
  validateFileForProcessing,
  type FileValidationResult,
} from "./scanner-validation.js";

async function readTextFile(filePath: string): Promise<string | null> {
  try {
    return await fs.promises.readFile(filePath, "utf-8");
  } catch {
    return null;
  }
}

function reportCommentRemovalSkip(
  args: Args,
  baseDir: string,
  filePath: string,
  skipped: string | undefined,
): void {
  if (args.quiet || !skipped) return;
  if (skipped === "unsupported-language" && args.rm_comments === true) return;

  const reasons: Record<string, string> = {
    "unsupported-language":
      "comment removal is not supported for this file type",
    "ambiguous-syntax":
      "comments could not be told apart from code safely, so the file was left unchanged",
    "not-text": "file is not text",
    "not-utf8": "file is not valid UTF-8",
    symlink: "file is a symbolic link",
    hardlink: "file has multiple hard links",
  };
  console.error(
    `- Skipped ${toDisplayText(path.relative(baseDir, filePath) || path.basename(filePath))}: ${reasons[skipped] ?? skipped}`,
  );
}

function shouldProcessCommentRemoval(
  fileExt: string,
  patterns: FilterPatterns,
): boolean {
  if (patterns.ignored_comment_extensions_set.has(fileExt)) {
    return false;
  }

  if (patterns.rm_comments_all_files) {
    return true;
  }

  return patterns.rm_comment_extensions_set?.has(fileExt) ?? false;
}

export async function processFileWithErrorHandling(
  filePath: string,
  args: Args,
  summary: Summary,
  patterns: FilterPatterns,
  baseDir: string,
  statsCache: FileStatsCache,
  prevalidated?: FileValidationResult,
): Promise<{ processed: number; errors: number }> {
  try {
    return await processFile(
      filePath,
      args,
      summary,
      patterns,
      baseDir,
      statsCache,
      prevalidated,
    );
  } catch (error) {
    if (error instanceof Error) {
      const processingError =
        error instanceof LineCounterError
          ? error
          : LineCounterError.fileProcessingError(
              filePath,
              error.message,
              error,
            );

      if (!args.quiet) {
        console.warn(
          `⚠️  Error processing ${toDisplayText(filePath)}: ${processingError.message}`,
        );
      }
    }
    return { processed: 0, errors: 1 };
  }
}

export async function processFile(
  filePath: string,
  args: Args,
  summary: Summary,
  patterns: FilterPatterns,
  baseDir: string,
  statsCache: FileStatsCache,
  prevalidated?: FileValidationResult,
): Promise<{ processed: number; errors: number }> {
  let processed = 0;
  let errors = 0;

  const validation =
    prevalidated ??
    validateFileForProcessing(
      filePath,
      args,
      patterns,
      baseDir,
      statsCache,
      true,
    );

  if (validation.shouldSkip) {
    if (validation.reason) {
      recordFileExclusion(summary, args, filePath, baseDir, validation.reason);
    }
    return { processed, errors };
  }

  const { stats, size, ext } = validation;
  if (!stats || size === undefined || ext === undefined) {
    return { processed, errors };
  }

  if (args.rm_comments) {
    const fileExt = ext.toLowerCase().replace(/^\./, "");
    const shouldProcess = shouldProcessCommentRemoval(fileExt, patterns);

    if (shouldProcess) {
      const result = removeCommentsFromFile(filePath, args.dry_run);
      reportCommentRemovalSkip(args, baseDir, filePath, result.skipped);
      if (result.success) {
        if (result.commentsFound) {
          if (!args.quiet) {
            const relativePath = toDisplayText(
              path.relative(baseDir, filePath),
            );
            const message = args.dry_run
              ? `○ Would remove comments from ${relativePath}`
              : `✓ Removed comments from ${relativePath}`;
            if (args.stdout !== undefined) {
              console.error(message);
            } else {
              console.log(message);
            }
          }
          processed += 1;
        }
      } else {
        if (!args.quiet) {
          const relativePath = toDisplayText(path.relative(baseDir, filePath));
          console.error(`✗ Failed to remove comments from ${relativePath}`);
        }
        errors += 1;
      }
    }
    return { processed, errors };
  }

  processed += 1;

  let linesOpt: number | null = null;
  let commentLinesOpt: number | null = null;
  let codeLinesOpt: number | null = null;
  let fullLineCommentsOpt: number | null = null;
  let inlineCommentsOpt: number | null = null;
  let blankLinesOpt: number | null = null;
  let commentStats: {
    totalLines: number;
    commentLines: number;
    codeLines: number;
    fullLineComments: number;
    inlineComments: number;
    blankLines: number;
  } | null = null;

  if (!args.files_only) {
    const content = await readTextFile(filePath);
    let statsResult;

    if (content !== null) {
      statsResult = await processFileStatisticsWithContent(
        filePath,
        args,
        content,
      );
    } else {
      statsResult = processFileStatistics(filePath, args);
    }

    if (statsResult.error) {
      if (
        statsResult.error.code === ErrorCode.COMMENT_PARSING_ERROR &&
        statsResult.lines !== null
      ) {
        if (!args.quiet) {
          console.warn(
            `⚠️  Comment parsing failed for ${path.relative(baseDir, filePath)}, using basic line count`,
          );
        }

        linesOpt = statsResult.lines;
        commentLinesOpt = null;
        codeLinesOpt = null;
        fullLineCommentsOpt = null;
        inlineCommentsOpt = null;
        blankLinesOpt = null;
        commentStats = null;
      } else {
        if (!args.quiet) {
          console.error(
            `Warning: Could not count lines in ${toDisplayText(filePath)}: ${statsResult.error.message}`,
          );
        }
        errors += 1;
        return { processed, errors };
      }
    } else {
      linesOpt = statsResult.lines;
      commentLinesOpt = statsResult.commentLines;
      codeLinesOpt = statsResult.codeLines;
      fullLineCommentsOpt = statsResult.fullLineComments;
      inlineCommentsOpt = statsResult.inlineComments;
      blankLinesOpt = statsResult.blankLines;

      commentStats = createCommentStats(statsResult);
    }
  }

  updateSummaryWithFile(summary, ext, size, linesOpt, commentStats);

  const shouldCollectDetails =
    args.collect_details !== false &&
    (!args.max_details || summary.details.length < args.max_details);

  if (shouldCollectDetails) {
    summary.details.push(
      createFileDetail(
        filePath,
        size,
        ext,
        linesOpt,
        commentLinesOpt,
        codeLinesOpt,
        fullLineCommentsOpt,
        inlineCommentsOpt,
        blankLinesOpt,
      ),
    );
  }

  return { processed, errors };
}

export function showProgressReport(
  args: Args,
  startTime: number,
  processed: number,
  errors: number,
): void {
  if (args.show_progress && !args.quiet) {
    const elapsed = Date.now() - startTime;
    const elapsedStr = `${elapsed}ms`;
    process.stderr.write(
      `\rProcessed: ${processed} files (${errors} errors) in ${elapsedStr}\n`,
    );
  }
}
