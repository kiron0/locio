import * as fs from "fs";
import * as path from "path";
import { splitContentIntoLines } from "../files.js";

export interface CommentStats {
  totalLines: number;
  codeLines: number;
  commentLines: number;
  fullLineComments: number;
  inlineComments: number;
  blankLines: number;
}

export type CommentRemovalSkipReason =
  "unsupported-language" | "not-text" | "not-utf8" | "symlink" | "hardlink";

export interface CommentRemovalResult {
  success: boolean;
  commentsFound: boolean;
  skipped?: CommentRemovalSkipReason;
}

interface CommentPatterns {
  singleLine: string[];
  multiLineStart: string;
  multiLineEnd: string;
  supportsMultiLine: boolean;
  boundaryMarkers: Set<string>;
  lineStartMarkers: Set<string>;
  regexLiterals: boolean;
  templateLiterals: boolean;
  tripleQuotes: boolean;
  singleQuoteStrings: boolean;
  rustLifetimes: boolean;
  transposeQuote: boolean;
  removable: boolean;
}

type PatternSpec = Partial<
  Omit<CommentPatterns, "boundaryMarkers" | "lineStartMarkers">
> & {
  boundaryMarkers?: string[];
  lineStartMarkers?: string[];
};

const C_STYLE: PatternSpec = {
  singleLine: ["//"],
  multiLineStart: "/*",
  multiLineEnd: "*/",
};

const HASH_STYLE: PatternSpec = {
  singleLine: ["#"],
  boundaryMarkers: ["#"],
};

const LANGUAGE_SPECS: Array<[string[], PatternSpec]> = [
  [
    ["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts"],
    { ...C_STYLE, regexLiterals: true, templateLiterals: true },
  ],
  [
    ["c", "cpp", "cc", "cxx", "h", "hpp", "hh", "hxx", "java", "cs", "php"],
    C_STYLE,
  ],
  [["go"], { ...C_STYLE, templateLiterals: true }],
  [["rust", "rs"], { ...C_STYLE, rustLifetimes: true }],
  [
    ["swift", "dart", "kt", "kts", "scala", "sc"],
    { ...C_STYLE, tripleQuotes: true },
  ],
  [
    ["sh", "bash", "zsh", "fish", "rb", "ruby", "r", "pl", "perl", "pm"],
    HASH_STYLE,
  ],
  [["py", "python", "pyw"], { ...HASH_STYLE, tripleQuotes: true }],
  [["yaml", "yml", "toml", "conf", "ini", "cfg"], HASH_STYLE],
  [
    ["dockerfile", "makefile", "gnumakefile", "make", "mk", "cmake"],
    HASH_STYLE,
  ],
  [["rakefile", "gemfile"], HASH_STYLE],
  [
    ["html", "htm", "xml", "xhtml", "svg"],
    {
      singleLine: [],
      multiLineStart: "<!--",
      multiLineEnd: "-->",
      singleQuoteStrings: false,
    },
  ],
  [["css"], { singleLine: [], multiLineStart: "/*", multiLineEnd: "*/" }],
  [
    ["scss", "less", "styl"],
    {
      singleLine: ["//"],
      boundaryMarkers: ["//"],
      multiLineStart: "/*",
      multiLineEnd: "*/",
    },
  ],
  [
    ["sass"],
    {
      singleLine: ["//"],
      boundaryMarkers: ["//"],
      multiLineStart: "/*",
      multiLineEnd: "*/",
      removable: false,
    },
  ],
  [["sql"], { singleLine: ["--"], multiLineStart: "/*", multiLineEnd: "*/" }],
  [["lua"], { singleLine: ["--"], multiLineStart: "--[[", multiLineEnd: "]]" }],
  [
    ["pas", "p", "pp"],
    { singleLine: ["//"], multiLineStart: "(*", multiLineEnd: "*)" },
  ],
  [
    ["hs", "lhs"],
    {
      singleLine: ["--"],
      multiLineStart: "{-",
      multiLineEnd: "-}",
      singleQuoteStrings: false,
    },
  ],
  [["erl", "hrl"], { singleLine: ["%"] }],
  [["vhd", "vhdl"], { singleLine: ["--"] }],
  [
    ["m", "matlab"],
    { singleLine: ["%"], transposeQuote: true, removable: false },
  ],
  [["ps1", "psm1"], HASH_STYLE],
  [["bat", "cmd"], { singleLine: ["::"], lineStartMarkers: ["::"] }],
  [["vbs"], { singleLine: ["'"] }],
  [["ex", "exs"], HASH_STYLE],
  [
    ["clj", "cljs", "cljc", "lisp", "lsp", "el", "rkt", "rktl"],
    { singleLine: [";"], singleQuoteStrings: false },
  ],
  [
    ["fs", "fsi", "fsx"],
    { singleLine: ["//"], multiLineStart: "(*", multiLineEnd: "*)" },
  ],
  [
    ["ml", "mli"],
    {
      singleLine: [],
      multiLineStart: "(*",
      multiLineEnd: "*)",
      singleQuoteStrings: false,
    },
  ],
  [
    ["vue", "svelte", "astro"],
    { ...C_STYLE, boundaryMarkers: ["//"], removable: false },
  ],
];

const DEFAULT_SPEC: PatternSpec = {
  singleLine: ["//", "#", "--"],
  boundaryMarkers: ["//", "#", "--"],
  removable: false,
};

function buildPatterns(spec: PatternSpec): CommentPatterns {
  const multiLineStart = spec.multiLineStart ?? "";
  const multiLineEnd = spec.multiLineEnd ?? "";
  return {
    singleLine: spec.singleLine ?? [],
    multiLineStart,
    multiLineEnd,
    supportsMultiLine: multiLineStart.length > 0 && multiLineEnd.length > 0,
    boundaryMarkers: new Set(spec.boundaryMarkers ?? []),
    lineStartMarkers: new Set(spec.lineStartMarkers ?? []),
    regexLiterals: spec.regexLiterals ?? false,
    templateLiterals: spec.templateLiterals ?? false,
    tripleQuotes: spec.tripleQuotes ?? false,
    singleQuoteStrings: spec.singleQuoteStrings ?? true,
    rustLifetimes: spec.rustLifetimes ?? false,
    transposeQuote: spec.transposeQuote ?? false,
    removable: spec.removable ?? true,
  };
}

const PATTERNS_BY_LANGUAGE = new Map<string, CommentPatterns>();
for (const [keys, spec] of LANGUAGE_SPECS) {
  const patterns = buildPatterns(spec);
  for (const key of keys) {
    PATTERNS_BY_LANGUAGE.set(key, patterns);
  }
}
const DEFAULT_PATTERNS = buildPatterns(DEFAULT_SPEC);

function getCommentPatterns(filePath: string): CommentPatterns {
  const extension = path.extname(filePath).toLowerCase().replace(/^\./, "");
  const key = extension || path.basename(filePath).toLowerCase();
  return PATTERNS_BY_LANGUAGE.get(key) ?? DEFAULT_PATTERNS;
}

enum StringState {
  None,
  SingleQuote,
  DoubleQuote,
  TemplateLiteral,
  RegexLiteral,
  TripleDouble,
  TripleSingle,
}

interface ScanState {
  inBlock: boolean;
  stringState: StringState;
}

interface Span {
  start: number;
  end: number;
}

interface LineScan {
  spans: Span[];
  state: ScanState;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "typeof",
  "instanceof",
  "case",
  "do",
  "else",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "yield",
  "await",
]);

const IDENTIFIER_CHAR = /[A-Za-z0-9_$]/;
const WHITESPACE = /\s/;

function canStartRegex(line: string, index: number): boolean {
  let j = index - 1;
  while (j >= 0 && WHITESPACE.test(line[j])) j--;
  if (j < 0) return true;

  const previous = line[j];
  if (IDENTIFIER_CHAR.test(previous)) {
    let k = j;
    while (k >= 0 && IDENTIFIER_CHAR.test(line[k])) k--;
    return REGEX_PRECEDING_KEYWORDS.has(line.slice(k + 1, j + 1));
  }

  return !/[)\]}"'`]/.test(previous);
}

function opensSingleQuote(
  line: string,
  index: number,
  patterns: CommentPatterns,
): boolean {
  if (!patterns.singleQuoteStrings) return false;

  if (patterns.rustLifetimes) {
    return line[index + 1] === "\\" || line[index + 2] === "'";
  }

  if (patterns.transposeQuote && index > 0) {
    return !/[A-Za-z0-9_)\]}.']/.test(line[index - 1]);
  }

  return true;
}

function matchSingleLineMarker(
  line: string,
  index: number,
  patterns: CommentPatterns,
): boolean {
  for (const marker of patterns.singleLine) {
    if (!line.startsWith(marker, index)) continue;

    if (
      patterns.boundaryMarkers.has(marker) &&
      index > 0 &&
      !WHITESPACE.test(line[index - 1])
    ) {
      continue;
    }

    if (
      patterns.lineStartMarkers.has(marker) &&
      line.slice(0, index).trim().length > 0
    ) {
      continue;
    }

    return true;
  }
  return false;
}

function skipTemplateExpression(line: string, index: number): number {
  let depth = 1;
  let i = index;
  while (i < line.length && depth > 0) {
    if (line[i] === "{") depth++;
    else if (line[i] === "}") depth--;
    i++;
  }
  return i;
}

function scanLineOnce(
  line: string,
  patterns: CommentPatterns,
  initial: ScanState,
  divisionSlashes: Set<number>,
): LineScan & { regexStart: number } {
  const spans: Span[] = [];
  const length = line.length;
  let inBlock = initial.inBlock;
  let stringState = initial.stringState;
  let blockStart = 0;
  let regexStart = -1;
  let inRegexClass = false;
  let i = 0;

  while (i < length) {
    if (inBlock) {
      const endIndex = line.indexOf(patterns.multiLineEnd, i);
      if (endIndex === -1) {
        spans.push({ start: blockStart, end: length });
        i = length;
        break;
      }
      const close = endIndex + patterns.multiLineEnd.length;
      spans.push({ start: blockStart, end: close });
      inBlock = false;
      i = close;
      continue;
    }

    const char = line[i];

    if (stringState !== StringState.None) {
      if (char === "\\") {
        i += 2;
        continue;
      }

      switch (stringState) {
        case StringState.TripleDouble:
        case StringState.TripleSingle: {
          const quote =
            stringState === StringState.TripleDouble ? '"""' : "'''";
          if (line.startsWith(quote, i)) {
            stringState = StringState.None;
            i += 3;
            continue;
          }
          break;
        }
        case StringState.TemplateLiteral:
          if (char === "`") {
            stringState = StringState.None;
          } else if (char === "$" && line[i + 1] === "{") {
            i = skipTemplateExpression(line, i + 2);
            continue;
          }
          break;
        case StringState.RegexLiteral:
          if (inRegexClass) {
            if (char === "]") inRegexClass = false;
          } else if (char === "[") {
            inRegexClass = true;
          } else if (char === "/") {
            stringState = StringState.None;
            regexStart = -1;
            i++;
            while (i < length && /[a-z]/i.test(line[i])) i++;
            continue;
          }
          break;
        case StringState.DoubleQuote:
          if (char === '"') stringState = StringState.None;
          break;
        case StringState.SingleQuote:
          if (char === "'") stringState = StringState.None;
          break;
      }

      i++;
      continue;
    }

    if (
      patterns.supportsMultiLine &&
      line.startsWith(patterns.multiLineStart, i)
    ) {
      inBlock = true;
      blockStart = i;
      i += patterns.multiLineStart.length;
      continue;
    }

    if (matchSingleLineMarker(line, i, patterns)) {
      spans.push({ start: i, end: length });
      i = length;
      break;
    }

    if (patterns.tripleQuotes && line.startsWith('"""', i)) {
      stringState = StringState.TripleDouble;
      i += 3;
      continue;
    }
    if (patterns.tripleQuotes && line.startsWith("'''", i)) {
      stringState = StringState.TripleSingle;
      i += 3;
      continue;
    }

    if (char === '"') {
      stringState = StringState.DoubleQuote;
    } else if (char === "'" && opensSingleQuote(line, i, patterns)) {
      stringState = StringState.SingleQuote;
    } else if (char === "`" && patterns.templateLiterals) {
      stringState = StringState.TemplateLiteral;
    } else if (
      char === "/" &&
      patterns.regexLiterals &&
      !divisionSlashes.has(i) &&
      canStartRegex(line, i)
    ) {
      stringState = StringState.RegexLiteral;
      regexStart = i;
      inRegexClass = false;
    }

    i++;
  }

  return {
    spans,
    state: { inBlock, stringState },
    regexStart: stringState === StringState.RegexLiteral ? regexStart : -1,
  };
}

function scanLine(
  line: string,
  patterns: CommentPatterns,
  initial: ScanState,
): LineScan {
  const divisionSlashes = new Set<number>();

  while (true) {
    const result = scanLineOnce(line, patterns, initial, divisionSlashes);
    if (result.regexStart !== -1 && !divisionSlashes.has(result.regexStart)) {
      divisionSlashes.add(result.regexStart);
      continue;
    }

    let stringState = result.state.stringState;
    if (
      stringState !== StringState.TemplateLiteral &&
      stringState !== StringState.TripleDouble &&
      stringState !== StringState.TripleSingle
    ) {
      stringState = StringState.None;
    }

    return {
      spans: result.spans,
      state: { inBlock: result.state.inBlock, stringState },
    };
  }
}

function isShebang(lineIndex: number, line: string): boolean {
  return lineIndex === 0 && line.startsWith("#!");
}

export function countLinesWithComments(
  filePath: string,
  content?: string,
): CommentStats | null {
  try {
    const contents = content ?? fs.readFileSync(filePath, "utf-8");
    const lines = splitContentIntoLines(contents);
    const patterns = getCommentPatterns(filePath);

    let codeLines = 0;
    let commentLines = 0;
    let fullLineComments = 0;
    let inlineComments = 0;
    let blankLines = 0;

    let state: ScanState = {
      inBlock: false,
      stringState: StringState.None,
    };

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];

      if (line.trim().length === 0) {
        if (state.inBlock) {
          commentLines++;
          fullLineComments++;
        } else {
          blankLines++;
        }
        continue;
      }

      if (isShebang(lineIndex, line)) {
        codeLines++;
        continue;
      }

      const scan = scanLine(line, patterns, state);
      state = scan.state;

      if (scan.spans.length === 0) {
        codeLines++;
        continue;
      }

      const firstSpan = scan.spans[0];
      const hasCodeBefore = line.slice(0, firstSpan.start).trim().length > 0;
      let hasCodeAfter = false;
      let cursor = firstSpan.end;
      for (let k = 1; k < scan.spans.length; k++) {
        if (line.slice(cursor, scan.spans[k].start).trim().length > 0) {
          hasCodeAfter = true;
        }
        cursor = scan.spans[k].end;
      }
      if (line.slice(cursor).trim().length > 0) {
        hasCodeAfter = true;
      }

      if (hasCodeBefore) {
        inlineComments++;
        codeLines++;
      } else {
        fullLineComments++;
        if (hasCodeAfter) {
          codeLines++;
        }
      }
      commentLines++;
    }

    return {
      totalLines: lines.length,
      codeLines,
      commentLines,
      fullLineComments,
      inlineComments,
      blankLines,
    };
  } catch {
    return null;
  }
}

const DIRECTIVE_COMMENT =
  /^\s*(?:eslint|@eslint|global\s|globals\s|exported\s|jshint|jscs:|@ts-|<reference|<amd-|@jsx|@flow|@noflow|@format|@license|@preserve|@cc_on|[#@]__PURE__|#__NO_SIDE_EFFECTS__|webpack[A-Z]|@vite-ignore|prettier-ignore|biome-ignore|deno-|dprint-ignore|istanbul\s|c8\s|v8\s|svelte-ignore|go:|\+build|nolint|lint:|noqa|type:|pyright:|mypy:|pylint:|fmt:|isort:|ruff:|-\*-|vim:|frozen_string_literal|encoding[:=]|coding[:=]|rubocop:|shellcheck\s|syntax=|escape=|check=|swiftlint:|NOSONAR|@jest-environment|@vitest-environment)/i;

const LEADING_MARKER = /^(?:\/\/\/?|\/\*\*?|<!--|--|#|%|;+|::|')/;

function isDirectiveComment(commentText: string): boolean {
  if (commentText.startsWith("/*!")) return true;
  if (/^\/\*\*?[\s*]*@(?:license|preserve)\b/.test(commentText)) return true;
  if (/^\/\*[\s\S]*@license\b/.test(commentText)) return true;
  return DIRECTIVE_COMMENT.test(commentText.replace(LEADING_MARKER, ""));
}

interface SourceLine {
  start: number;
  end: number;
  eol: string;
}

function splitWithLineEndings(contents: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = 0;
  while (start < contents.length) {
    let end = start;
    while (
      end < contents.length &&
      contents[end] !== "\n" &&
      contents[end] !== "\r"
    ) {
      end++;
    }
    let eol = "";
    if (end < contents.length) {
      eol =
        contents[end] === "\r" && contents[end + 1] === "\n"
          ? "\r\n"
          : contents[end];
    }
    lines.push({ start, end, eol });
    start = end + eol.length;
  }
  return lines;
}

function collectCommentSpans(
  contents: string,
  lines: SourceLine[],
  patterns: CommentPatterns,
): Span[] {
  const spans: Span[] = [];
  let state: ScanState = { inBlock: false, stringState: StringState.None };
  let openSpan: Span | null = null;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const sourceLine = lines[lineIndex];
    const text = contents.slice(sourceLine.start, sourceLine.end);

    if (isShebang(lineIndex, text)) continue;

    const startedInBlock = state.inBlock;
    const scan = scanLine(text, patterns, state);
    state = scan.state;

    scan.spans.forEach((span, index) => {
      const absolute = {
        start: sourceLine.start + span.start,
        end: sourceLine.start + span.end,
      };
      if (index === 0 && startedInBlock && openSpan) {
        openSpan.end = absolute.end;
      } else {
        spans.push(absolute);
        openSpan = absolute;
      }
    });

    if (!state.inBlock) {
      openSpan = null;
    }
  }

  return spans;
}

function stripComments(contents: string, patterns: CommentPatterns): string {
  const lines = splitWithLineEndings(contents);
  const removable = collectCommentSpans(contents, lines, patterns).filter(
    (span) => !isDirectiveComment(contents.slice(span.start, span.end)),
  );

  if (removable.length === 0) return contents;

  let output = "";
  let spanIndex = 0;

  for (const line of lines) {
    const lineLimit = line.end + line.eol.length;
    while (
      spanIndex < removable.length &&
      removable[spanIndex].end <= line.start
    ) {
      spanIndex++;
    }

    let cursor = line.start;
    let text = "";
    let removedAny = false;

    for (
      let k = spanIndex;
      k < removable.length && removable[k].start < lineLimit;
      k++
    ) {
      const span = removable[k];
      const from = Math.max(span.start, line.start);
      const to = Math.min(span.end, line.end);
      text += contents.slice(cursor, from);
      cursor = Math.max(cursor, to);
      removedAny = true;
    }

    if (!removedAny) {
      output += contents.slice(line.start, line.end) + line.eol;
      continue;
    }

    text += contents.slice(cursor, line.end);
    const result = text.trimEnd();
    if (result.trim().length > 0) {
      output += result + line.eol;
    }
  }

  return output;
}

function isTextBuffer(buffer: Buffer): boolean {
  return !buffer.includes(0);
}

export function removeCommentsFromFile(
  filePath: string,
  dryRun: boolean = false,
): CommentRemovalResult {
  try {
    const patterns = getCommentPatterns(filePath);
    if (!patterns.removable) {
      return {
        success: true,
        commentsFound: false,
        skipped: "unsupported-language",
      };
    }

    const linkStats = fs.lstatSync(filePath);
    if (linkStats.isSymbolicLink()) {
      return { success: true, commentsFound: false, skipped: "symlink" };
    }
    if (linkStats.nlink > 1) {
      return { success: true, commentsFound: false, skipped: "hardlink" };
    }

    const buffer = fs.readFileSync(filePath);
    if (!isTextBuffer(buffer)) {
      return { success: true, commentsFound: false, skipped: "not-text" };
    }

    const contents = buffer.toString("utf-8");
    if (!Buffer.from(contents, "utf-8").equals(buffer)) {
      return { success: true, commentsFound: false, skipped: "not-utf8" };
    }

    const newContents = stripComments(contents, patterns);
    if (newContents === contents) {
      return { success: true, commentsFound: false };
    }

    if (!dryRun) {
      writeFileAtomically(filePath, newContents, linkStats.mode & 0o7777);
    }
    return { success: true, commentsFound: true };
  } catch {
    return { success: false, commentsFound: false };
  }
}

function writeFileAtomically(
  filePath: string,
  contents: string,
  mode: number,
): void {
  const tempPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.locio-${process.pid}-${Date.now()}.tmp`,
  );
  try {
    fs.writeFileSync(tempPath, contents, { encoding: "utf-8", flag: "wx" });
    fs.chmodSync(tempPath, mode);
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {}
    throw error;
  }
}
