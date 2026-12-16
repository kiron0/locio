import * as fs from "fs";
import * as path from "path";
import type { Args } from "../../cli/args.js";
import { ProgressBar, ThrottledProgressBar } from "../../utils/progress.js";
import { FILE_CONSTANTS, PERFORMANCE_CONSTANTS } from "../constants.js";
import { clearProjectTypeCache } from "../detection/index.js";
import { LineCounterError, isError } from "../errors.js";
import { createFilterPatterns } from "../filter/index.js";
import type { FileDetail, Summary } from "../types.js";
import { createSummary } from "../types.js";
import { FileStatsCache } from "./scanner-cache.js";
import { buildIgnoreInstanceWithoutGitignore } from "./scanner-ignore.js";
import {
  processFileWithErrorHandling,
  showProgressReport,
} from "./scanner-processing.js";
import { clearExtensionCache } from "./scanner-utils.js";
import { filterFilesForProcessing } from "./scanner-validation.js";
import { walkFiles } from "./walker.js";

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let nextIndex = 0;
  const runnerCount = Math.max(1, Math.min(concurrency, items.length));
  const runners = Array.from({ length: runnerCount }, async () => {
    while (nextIndex < items.length) {
      const item = items[nextIndex++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

function compareDetails(a: FileDetail, b: FileDetail): number {
  if (a.directory !== b.directory) return a.directory < b.directory ? -1 : 1;
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return 0;
}

function finalizeSummary(
  summary: Summary,
  args: Args,
  processed: number,
  errors: number,
): Summary {
  summary.details.sort(compareDetails);
  if (args.rm_comments) {
    return { ...summary, _commentsRemoved: processed, _errors: errors };
  }
  summary._errors = errors;
  return summary;
}

function getSingleFileMatchRoot(filePath: string): string | undefined {
  const cwd = process.cwd();
  const relative = path.relative(cwd, filePath);
  if (relative === ".." || relative.startsWith(`..${path.sep}`)) {
    return undefined;
  }
  return path.isAbsolute(relative) ? undefined : cwd;
}

export async function scanFile(
  args: Args,
): Promise<Summary | LineCounterError> {
  const startTime = Date.now();
  const summary = createSummary();

  const patterns = createFilterPatterns(args);
  if (isError(patterns)) {
    return patterns;
  }

  const filePath = path.resolve(args.directory);
  const baseDir = path.dirname(filePath);
  patterns.match_root = getSingleFileMatchRoot(filePath);

  try {
    const fileStats = fs.statSync(filePath);
    if (!fileStats.isFile()) {
      return LineCounterError.notADirectory(filePath);
    }

    if (fileStats.size > FILE_CONSTANTS.MAX_SAFE_FILE_SIZE) {
      return LineCounterError.io(
        `File too large: exceeds maximum safe size (${FILE_CONSTANTS.MAX_SAFE_FILE_SIZE / (1024 * 1024)}MB)`,
        undefined,
        filePath,
      );
    }
  } catch {
    return LineCounterError.fileNotFound(filePath);
  } finally {
    clearProjectTypeCache();
  }

  const { processed, errors } = await processFileWithErrorHandling(
    filePath,
    args,
    summary,
    patterns,
    baseDir,
    new FileStatsCache(),
  );

  clearExtensionCache();
  showProgressReport(args, startTime, processed, errors);
  return finalizeSummary(summary, args, processed, errors);
}

export async function scanDirectory(
  args: Args,
): Promise<Summary | LineCounterError> {
  const startTime = Date.now();
  const summary = createSummary();

  const patterns = createFilterPatterns(args);
  if (isError(patterns)) {
    clearProjectTypeCache();
    return patterns;
  }

  const rootDir = path.resolve(args.directory);
  patterns.match_root = rootDir;

  const ig = buildIgnoreInstanceWithoutGitignore();
  const statsCache = new FileStatsCache();

  let processed = 0;
  let errors = 0;
  let progressBar: ProgressBar | null = null;
  let throttledProgressBar: ThrottledProgressBar | null = null;

  try {
    const files = walkFiles({
      root: rootDir,
      ignore: ig,
      useGitignore: args.use_gitignore !== false,
      includeHidden: !args.no_hidden,
      followLinks: args.follow_links,
      maxDepth: args.max_depth,
      prunableDirs: patterns.prunable_dirs,
      prune: !args.explain,
    });

    const filesToProcess = filterFilesForProcessing(
      files,
      args,
      patterns,
      rootDir,
      statsCache,
      ig,
      summary,
    );

    if (args.show_progress && !args.quiet && filesToProcess.length > 0) {
      progressBar = new ProgressBar(filesToProcess.length);
      throttledProgressBar = new ThrottledProgressBar(progressBar);
    }

    let filesChecked = 0;
    await runWithConcurrency(
      filesToProcess,
      PERFORMANCE_CONSTANTS.MAX_CONCURRENT_FILE_OPERATIONS,
      async ({ filePath, validation }) => {
        const result = await processFileWithErrorHandling(
          filePath,
          args,
          summary,
          patterns,
          rootDir,
          statsCache,
          validation,
        );
        processed += result.processed;
        errors += result.errors;
        filesChecked++;
        throttledProgressBar?.update(
          filesChecked,
          errors,
          path.relative(rootDir, filePath),
        );
      },
    );

    throttledProgressBar?.finish();
  } catch (e) {
    throttledProgressBar?.finish();
    return LineCounterError.io(
      `Failed to scan directory: ${e instanceof Error ? e.message : String(e)}`,
      e instanceof Error ? e : undefined,
      args.directory,
    );
  } finally {
    statsCache.clear();
    clearExtensionCache();
    clearProjectTypeCache();
  }

  showProgressReport(args, startTime, processed, errors);
  return finalizeSummary(summary, args, processed, errors);
}
