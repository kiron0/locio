export interface Span {
  start: number;
  end: number;
}

type FindSpans = (source: string) => Span[];

interface LexerSpec {
  literals: RegExp[];
  line?: RegExp;
  block?: [string, string];
  nestedBlocks?: boolean;
  wordStart?: boolean;
  quotes?: string;
  risky?: RegExp;
  interpolation?: [RegExp, string, string];
}

export class AmbiguousSyntaxError extends Error {}

function ambiguous(): never {
  throw new AmbiguousSyntaxError();
}

const WORD = /[\p{L}\p{N}_$]+/uy;
const DOUBLE = /"(?:\\[\s\S]|[^"\\\n])*"/y;
const SINGLE = /'(?:\\[\s\S]|[^'\\\n])*'/y;
const DOUBLE_MULTILINE = /"(?:\\[\s\S]|[^"\\])*"/y;
const SINGLE_MULTILINE = /'(?:\\[\s\S]|[^'\\])*'/y;
const DOUBLE_DOUBLED = /"(?:""|[^"])*"/y;
const SINGLE_DOUBLED = /'(?:''|[^'])*'/y;
const BACKTICK = /`[^`]*`/y;
const TRIPLE_DOUBLE = /"""(?:\\[\s\S]|[^\\])*?"""/y;
const TRIPLE_SINGLE = /'''(?:\\[\s\S]|[^\\])*?'''/y;
const RAW_TRIPLE = /"""[\s\S]*?"""+/y;
const CHARACTER = /'(?:\\[^\n']+|\\'|[^\\'\n])'/uy;
const TYPE_VARIABLE = /'[A-Za-z_]\w*/y;
const PREPROCESSOR =
  /#[ \t]*(?:region|endregion|error|warning|pragma)\b[^\n]*/y;
const SLASHES = /\/\/[^\n\r]*/y;
const HASH = /#[^\n\r]*/y;
const DASHES = /--[^\n\r]*/y;
const C_BLOCK: [string, string] = ["/*", "*/"];
const CSS_URL = /url\((?!\s*["'])[^)]*\)/iy;

function match(pattern: RegExp, source: string, index: number): string | null {
  pattern.lastIndex = index;
  return pattern.exec(source)?.[0] ?? null;
}

function findBlockEnd(
  source: string,
  index: number,
  [open, close]: [string, string],
  isNested: boolean,
): number {
  let depth = 1;
  let i = index + open.length;
  while (i < source.length) {
    if (source.startsWith(close, i)) {
      depth--;
      i += close.length;
      if (depth === 0) return i;
    } else if (isNested && source.startsWith(open, i)) {
      depth++;
      i += open.length;
    } else {
      i++;
    }
  }
  return ambiguous();
}

function isBalanced(text: string, open: string, close: string): boolean {
  let depth = 0;
  for (const char of text) {
    if (char === open) depth++;
    else if (char === close) depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function createLexer(spec: LexerSpec): FindSpans {
  const quotes = spec.quotes ?? "\"'";
  return (source) => {
    if (spec.risky?.test(source)) ambiguous();

    const spans: Span[] = [];
    let i = source.startsWith("#!") ? source.search(/[\r\n]|$/) : 0;

    while (i < source.length) {
      const literal = matchFirst(spec.literals, source, i);
      if (literal) {
        if (spec.interpolation) {
          const [marker, open, close] = spec.interpolation;
          if (marker.test(literal) && !isBalanced(literal, open, close)) {
            ambiguous();
          }
        }
        i += literal.length;
        continue;
      }

      if (spec.block && source.startsWith(spec.block[0], i)) {
        const end = findBlockEnd(
          source,
          i,
          spec.block,
          spec.nestedBlocks ?? false,
        );
        spans.push({ start: i, end });
        i = end;
        continue;
      }

      const isLineAllowed =
        !spec.wordStart || i === 0 || /[\s;&|()]/.test(source[i - 1]);
      const line = spec.line && isLineAllowed && match(spec.line, source, i);
      if (line) {
        spans.push({ start: i, end: i + line.length });
        i += line.length;
        continue;
      }

      const word = match(WORD, source, i);
      if (word) {
        i += word.length;
        continue;
      }

      if (quotes.includes(source[i])) ambiguous();
      i++;
    }

    return spans;
  };
}

function matchFirst(
  patterns: RegExp[],
  source: string,
  index: number,
): string | null {
  for (const pattern of patterns) {
    const found = match(pattern, source, index);
    if (found) return found;
  }
  return null;
}

const REGEX_KEYWORDS = new Set(
  "return typeof instanceof case do else in of new delete void throw yield await extends default".split(
    " ",
  ),
);
const CONDITION_KEYWORDS = new Set(["if", "while", "for", "with"]);
const REGEX_LITERAL =
  /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[A-Za-z]*/y;
const JSX_OPEN = /<(?:>|[A-Za-z][\w.:-]*(?=[\s/><]))/y;
const JSX_CLOSE = /<\/\s*[\w.:-]*\s*>/y;
const JSX_GENERIC = /<[A-Za-z]\w*(?:\s*,|\s+extends\b|\s*=)/y;

function createScriptLexer(hasJsx: boolean): FindSpans {
  return (source) => {
    const spans: Span[] = [];
    let i = source.startsWith("#!") ? source.search(/[\r\n]|$/) : 0;

    const readComment = (): boolean => {
      if (source.startsWith("/*", i)) {
        const end = findBlockEnd(source, i, C_BLOCK, false);
        spans.push({ start: i, end });
        i = end;
        return true;
      }
      const line = match(SLASHES, source, i);
      if (!line) return false;
      spans.push({ start: i, end: i + line.length });
      i += line.length;
      return true;
    };

    const readTemplate = (): void => {
      i++;
      while (i < source.length) {
        if (source[i] === "\\") {
          i += 2;
        } else if (source[i] === "`") {
          i++;
          return;
        } else if (source.startsWith("${", i)) {
          i += 2;
          readCode(true);
        } else {
          i++;
        }
      }
      ambiguous();
    };

    const readElement = (): void => {
      const open = match(JSX_OPEN, source, i);
      if (!open) ambiguous();
      i += open.length;
      if (open !== "<>" && !readAttributes()) return;

      while (i < source.length) {
        const close = match(JSX_CLOSE, source, i);
        if (close) {
          i += close.length;
          return;
        }
        if (source[i] === "{") {
          i++;
          readCode(true);
        } else if (source[i] === "<") {
          readElement();
        } else {
          i++;
        }
      }
      ambiguous();
    };

    const readAttributes = (): boolean => {
      while (i < source.length) {
        if (source.startsWith("/>", i)) {
          i += 2;
          return false;
        }
        if (readComment()) continue;
        const char = source[i];
        if (char === ">") {
          i++;
          return true;
        }
        if (char === "<") ambiguous();
        if (char === "{") {
          i++;
          readCode(true);
        } else if (char === '"' || char === "'") {
          const end = source.indexOf(char, i + 1);
          if (end === -1) ambiguous();
          i = end + 1;
        } else {
          i++;
        }
      }
      return ambiguous();
    };

    const readCode = (isNested: boolean): void => {
      const parens: boolean[] = [];
      let depth = 0;
      let canStartExpression = true;
      let isAfterBrace = false;
      let previousWord = "";

      while (i < source.length) {
        const char = source[i];
        if (/\s/.test(char)) {
          i++;
          continue;
        }
        if (readComment()) continue;

        const wasAfterBrace = isAfterBrace;
        const lastWord = previousWord;
        isAfterBrace = false;
        previousWord = "";

        if (char === '"' || char === "'") {
          const literal = match(char === '"' ? DOUBLE : SINGLE, source, i);
          if (!literal) ambiguous();
          i += literal.length;
          canStartExpression = false;
          continue;
        }
        if (char === "`") {
          readTemplate();
          canStartExpression = false;
          continue;
        }

        const word = match(WORD, source, i);
        if (word) {
          const isProperty = source[i - 1] === "." && source[i - 2] !== ".";
          i += word.length;
          previousWord = isProperty ? "" : word;
          canStartExpression = !isProperty && REGEX_KEYWORDS.has(word);
          continue;
        }

        if (char === "/") {
          if (wasAfterBrace) ambiguous();
          if (canStartExpression) {
            const literal = match(REGEX_LITERAL, source, i);
            if (!literal) ambiguous();
            i += literal.length;
            canStartExpression = false;
          } else {
            i++;
            canStartExpression = true;
          }
          continue;
        }

        if (
          char === "<" &&
          hasJsx &&
          canStartExpression &&
          !match(JSX_GENERIC, source, i) &&
          match(JSX_OPEN, source, i)
        ) {
          readElement();
          canStartExpression = false;
          continue;
        }

        i++;
        switch (char) {
          case "(":
            parens.push(CONDITION_KEYWORDS.has(lastWord));
            canStartExpression = true;
            break;
          case ")":
            canStartExpression = parens.pop() ?? false;
            break;
          case "]":
            canStartExpression = false;
            break;
          case "{":
            depth++;
            canStartExpression = true;
            break;
          case "}":
            if (depth === 0) {
              if (isNested) return;
              ambiguous();
            }
            depth--;
            canStartExpression = true;
            isAfterBrace = true;
            break;
          case "!":
            if (canStartExpression || source[i] === "=") {
              canStartExpression = true;
            }
            break;
          case "+":
          case "-":
            if (source[i] === char) i++;
            else canStartExpression = true;
            break;
          default:
            canStartExpression = true;
        }
      }

      if (isNested || depth !== 0) ambiguous();
    };

    readCode(false);
    return spans;
  };
}

const HEREDOC = /<<-?[ \t]*(\\|["']?)([A-Za-z_]\w*)\1?/y;

function createShellLexer(): FindSpans {
  return (source) => {
    const spans: Span[] = [];
    const heredocs: string[] = [];
    let i = source.startsWith("#!") ? source.search(/[\r\n]|$/) : 0;

    const skipHeredocs = (): void => {
      while (heredocs.length > 0) {
        const delimiter = heredocs.shift()!;
        const rest = source.slice(i);
        const end = rest.match(
          new RegExp(`^\\t*${delimiter}[ \\t]*\\r?$`, "m"),
        );
        if (!end) ambiguous();
        i += end.index! + end[0].length;
      }
    };

    const readDouble = (): void => {
      i++;
      while (i < source.length) {
        if (source[i] === "\\") i += 2;
        else if (source[i] === '"') {
          i++;
          return;
        } else if (source.startsWith("$(", i)) {
          i += 2;
          readCode(")");
        } else if (source.startsWith("${", i)) {
          i += 2;
          readCode("}");
        } else if (source[i] === "`") ambiguous();
        else i++;
      }
      ambiguous();
    };

    const readCode = (terminator: string): void => {
      const open = terminator === ")" ? "(" : terminator === "}" ? "{" : "";
      let depth = 0;

      while (i < source.length) {
        const char = source[i];
        if (char === "\\") {
          i += 2;
          continue;
        }
        if (char === "\n") {
          i++;
          skipHeredocs();
          continue;
        }
        if (char === terminator) {
          i++;
          if (depth === 0) return;
          depth--;
          continue;
        }
        if (char === open) depth++;

        if (char === '"') {
          readDouble();
          continue;
        }
        if (source.startsWith("$'", i)) {
          i++;
          const literal = match(SINGLE_MULTILINE, source, i);
          if (!literal) ambiguous();
          i += literal.length;
          continue;
        }
        if (char === "'") {
          if (terminator === "}") ambiguous();
          const end = source.indexOf("'", i + 1);
          if (end === -1) ambiguous();
          i = end + 1;
          continue;
        }
        if (source.startsWith("$(", i) || source.startsWith("${", i)) {
          const closing = source[i + 1] === "(" ? ")" : "}";
          i += 2;
          readCode(closing);
          continue;
        }
        if (source.startsWith("<<<", i)) {
          i += 3;
          continue;
        }
        if (char === "<") {
          HEREDOC.lastIndex = i;
          const heredoc = HEREDOC.exec(source);
          if (heredoc) {
            heredocs.push(heredoc[2]);
            i += heredoc[0].length;
            continue;
          }
        }
        if (
          char === "#" &&
          terminator !== "}" &&
          (i === 0 || /[\s;&|()]/.test(source[i - 1]))
        ) {
          const comment = match(HASH, source, i)!;
          if (terminator && comment.includes(terminator)) ambiguous();
          spans.push({ start: i, end: i + comment.length });
          i += comment.length;
          continue;
        }
        if (terminator && match(/case\b/y, source, i)) ambiguous();
        const word = match(WORD, source, i);
        i += word && !word.includes("$") ? word.length : 1;
      }

      if (terminator || heredocs.length > 0) ambiguous();
    };

    readCode("");
    return spans;
  };
}

interface LineSpec {
  marker: RegExp;
  allowTrailing?: boolean;
  risky?: RegExp;
  blockScalars?: boolean;
  heredocs?: RegExp;
}

const SIMPLE_STRING = /"[^"\\#]*"|'[^'\\#]*'/g;
const QUOTED = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g;
const TRAILING_HASH = /\s#(?!\{)/;
const BLOCK_SCALAR = /(?:^|[\s:-])[|>][-+0-9]*[ \t]*(?:#.*)?$/;

function createLineScanner(spec: LineSpec): FindSpans {
  return (source) => {
    if (spec.risky?.test(source)) ambiguous();

    const spans: Span[] = [];
    let start = 0;
    let isContinued = false;
    let blockIndent = -1;
    const heredocs: string[] = [];

    for (const line of source.split("\n")) {
      const text = line.replace(/\r$/, "");
      const lineStart = start;
      start += line.length + 1;
      const indent = text.length - text.trimStart().length;

      if (heredocs.length > 0) {
        if (text.trim() === heredocs[0]) heredocs.shift();
        continue;
      }

      if (blockIndent >= 0) {
        if (!text.trim() || indent > blockIndent) continue;
        blockIndent = -1;
      }

      if (lineStart === 0 && text.startsWith("#!")) continue;

      if (spec.marker.test(text.trimStart())) {
        if (!isContinued) {
          spans.push({
            start: lineStart + indent,
            end: lineStart + text.length,
          });
        }
        continue;
      }

      if (spec.heredocs) {
        for (const heredoc of text.matchAll(spec.heredocs)) {
          heredocs.push(heredoc[2]);
        }
      }

      const wasContinued = isContinued;
      isContinued = text.endsWith("\\");
      if (!spec.allowTrailing) continue;

      const hash = text.search(TRAILING_HASH);
      const code = (hash === -1 ? text : text.slice(0, hash)).replace(
        SIMPLE_STRING,
        "",
      );
      if (spec.blockScalars && BLOCK_SCALAR.test(text)) blockIndent = indent;
      if (hasOpenQuote(text)) ambiguous();
      if (hash === -1) continue;
      if (wasContinued || isContinued || /["'`/%\\?$]/.test(code)) continue;
      spans.push({ start: lineStart + hash + 1, end: lineStart + text.length });
    }

    if (heredocs.length > 0) ambiguous();
    return spans;
  };
}

function hasOpenQuote(text: string): boolean {
  const bare = text.replace(/\w'(?=\w)/g, ",").replace(QUOTED, ",");
  return /["'`]/.test(bare.split(TRAILING_HASH, 1)[0]);
}

const lineOnly = (marker: RegExp, options?: Partial<LineSpec>): FindSpans =>
  createLineScanner({ marker, ...options });

const HEREDOC_START = /<<[~-]?(["'`]?)([A-Za-z_]\w*)\1/g;

const FINDERS: Array<[string, FindSpans]> = [
  ["ts mts cts", createScriptLexer(false)],
  ["js jsx tsx mjs cjs", createScriptLexer(true)],
  ["sh bash zsh", createShellLexer()],
  [
    "c cpp cc cxx h hpp hh hxx",
    createLexer({
      literals: [
        /(?:u8|[uUL])?R"([^()\\\s]{0,16})\([\s\S]*?\)\1"/y,
        /\d[\w.]*(?:'[\w.]+)*/y,
        PREPROCESSOR,
        /#[ \t]*include[ \t]*<[^>\n]*>/y,
        DOUBLE,
        SINGLE,
      ],
      line: /\/\/(?:\\\r?\n|[^\n\r])*/y,
      block: C_BLOCK,
    }),
  ],
  [
    "java",
    createLexer({
      literals: [TRIPLE_DOUBLE, DOUBLE, SINGLE],
      line: SLASHES,
      block: C_BLOCK,
    }),
  ],
  [
    "cs",
    createLexer({
      literals: [
        /\$*("{3,})[\s\S]*?\1(?!")/y,
        /(?:\$@|@\$|@)"(?:""|[^"])*"/y,
        /\$"(?:\\[\s\S]|[^"\\\n])*"/y,
        PREPROCESSOR,
        DOUBLE,
        SINGLE,
      ],
      line: SLASHES,
      block: C_BLOCK,
      interpolation: [/^\$|^@\$/, "{", "}"],
    }),
  ],
  [
    "php",
    createLexer({
      literals: [
        /(?<![\s\S])(?!<\?(?:php|=))[\s\S]*?(?:<\?(?:php\b|=)|$(?![\s\S]))/y,
        /\?>[\s\S]*?(?:<\?(?:php\b|=)|$(?![\s\S]))/y,
        /<<<[ \t]*(["']?)(\w+)\1\r?\n(?:[\s\S]*?\n)?[ \t]*\2\b/y,
        /#(?!\[)(?:(?!\?>)[^\n])*/y,
        DOUBLE_MULTILINE,
        SINGLE_MULTILINE,
        BACKTICK,
      ],
      line: /\/\/(?:(?!\?>)[^\n\r])*/y,
      block: C_BLOCK,
    }),
  ],
  [
    "go",
    createLexer({
      literals: [BACKTICK, DOUBLE, SINGLE],
      line: SLASHES,
      block: C_BLOCK,
      quotes: "\"'`",
      risky: /^[ \t]*(?:import[ \t]*\(?[ \t]*)?"C"/m,
    }),
  ],
  [
    "rs rust",
    createLexer({
      literals: [
        /[bc]?r(#*)"[\s\S]*?"\1/y,
        DOUBLE_MULTILINE,
        CHARACTER,
        TYPE_VARIABLE,
      ],
      line: SLASHES,
      block: C_BLOCK,
      nestedBlocks: true,
    }),
  ],
  [
    "swift",
    createLexer({
      literals: [
        /(#+)"""[\s\S]*?"""\1/y,
        /(#+)"[^\n]*?"\1/y,
        TRIPLE_DOUBLE,
        DOUBLE,
      ],
      line: SLASHES,
      block: C_BLOCK,
      nestedBlocks: true,
      interpolation: [/^"(?!"").*\\\(/, "(", ")"],
    }),
  ],
  [
    "kt kts scala sc",
    createLexer({
      literals: [RAW_TRIPLE, DOUBLE, CHARACTER, BACKTICK],
      line: SLASHES,
      block: C_BLOCK,
      nestedBlocks: true,
      interpolation: [/\$\{/, "{", "}"],
    }),
  ],
  [
    "dart",
    createLexer({
      literals: [
        /r"[^"\n]*"|r'[^'\n]*'/y,
        TRIPLE_DOUBLE,
        TRIPLE_SINGLE,
        DOUBLE,
        SINGLE,
      ],
      line: SLASHES,
      block: C_BLOCK,
      nestedBlocks: true,
      interpolation: [/\$\{/, "{", "}"],
    }),
  ],
  [
    "py python pyw",
    createLexer({
      literals: [
        /[fFtT][rR]?(?:"""(?:\\[\s\S]|[^\\])*?"""|'''(?:\\[\s\S]|[^\\])*?'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')/y,
        TRIPLE_DOUBLE,
        TRIPLE_SINGLE,
        DOUBLE,
        SINGLE,
      ],
      line: HASH,
      interpolation: [/^[fFtT]/, "{", "}"],
    }),
  ],
  [
    "toml",
    createLexer({
      literals: [TRIPLE_DOUBLE, /'''[\s\S]*?'''/y, DOUBLE, /'[^'\n]*'/y],
      line: HASH,
    }),
  ],
  ["css", createLexer({ literals: [CSS_URL, DOUBLE, SINGLE], block: C_BLOCK })],
  [
    "scss less styl",
    createLexer({
      literals: [CSS_URL, DOUBLE, SINGLE],
      line: SLASHES,
      block: C_BLOCK,
      wordStart: true,
    }),
  ],
  [
    "sql",
    createLexer({
      literals: [
        /\$(\w*)\$[\s\S]*?\$\1\$/y,
        SINGLE_DOUBLED,
        DOUBLE_DOUBLED,
        BACKTICK,
      ],
      line: DASHES,
      block: C_BLOCK,
      quotes: "\"'`",
      risky: /\\['"]/,
    }),
  ],
  [
    "lua",
    createLexer({
      literals: [
        /--\[(=+)\[[\s\S]*?\]\1\]/y,
        /\[(=*)\[[\s\S]*?\]\1\]/y,
        DOUBLE,
        SINGLE,
      ],
      line: /--(?!\[\[)[^\n\r]*/y,
      block: ["--[[", "]]"],
    }),
  ],
  [
    "cmake",
    createLexer({
      literals: [/#?\[(=*)\[[\s\S]*?\]\1\]/y, /\\./y, DOUBLE_MULTILINE],
      line: HASH,
      quotes: '"',
    }),
  ],
  [
    "html htm xml xhtml svg",
    createLexer({
      literals: [
        /<(script|style|textarea|pre|title)\b[^>]*>[\s\S]*?<\/\1\s*>/iy,
        /<!\[CDATA\[[\s\S]*?\]\]>/y,
        /<!--(?:\[if|<!|#|\s*\/?ko\b)[\s\S]*?-->/iy,
        /<!\[endif\]-->/iy,
        /<\?[\s\S]*?\?>/y,
        /<[A-Za-z/!](?!--)(?:"[^"]*"|'[^']*'|[^>"'])*>/y,
      ],
      block: ["<!--", "-->"],
      quotes: "",
    }),
  ],
  [
    "pas p pp",
    createLexer({
      literals: [/'(?:''|[^'\n])*'/y, /\{[^}]*\}/y],
      line: SLASHES,
      block: ["(*", "*)"],
      quotes: "'",
    }),
  ],
  [
    "fs fsi fsx",
    createLexer({
      literals: [
        /\(\*\)/y,
        RAW_TRIPLE,
        /@"(?:""|[^"])*"/y,
        DOUBLE_MULTILINE,
        /[A-Za-z_][\w']*/y,
        CHARACTER,
        TYPE_VARIABLE,
      ],
      line: SLASHES,
      block: ["(*", "*)"],
      nestedBlocks: true,
      interpolation: [/^\$/, "{", "}"],
    }),
  ],
  [
    "ml mli",
    createLexer({
      literals: [
        /\{(\w*)\|[\s\S]*?\|\1\}/y,
        DOUBLE_MULTILINE,
        /[A-Za-z_][\w']*/y,
        CHARACTER,
        TYPE_VARIABLE,
      ],
      block: ["(*", "*)"],
      nestedBlocks: true,
      risky: /\(\*(?:(?!\*\))[^"])*"(?:(?!\*\))[^"])*\*\)/,
    }),
  ],
  [
    "hs lhs",
    createLexer({
      literals: [
        /\{-#[\s\S]*?#-\}/y,
        DOUBLE_MULTILINE,
        /[A-Za-z_][\w']*/y,
        CHARACTER,
        /(?!--+(?:[^!#$%&*+./<=>?@\\^|~:-]|$))[!#$%&*+./<=>?@\\^|~:-]+/y,
      ],
      line: /--+[^\n\r]*/y,
      block: ["{-", "-}"],
      nestedBlocks: true,
      quotes: '"',
      risky: /\[[a-z_][\w.]*\|[^\]]*\n/,
    }),
  ],
  [
    "erl hrl",
    createLexer({
      literals: [
        /\$(?:\\[\s\S]|[^\\])/y,
        /"""[\s\S]*?"""/y,
        DOUBLE_MULTILINE,
        SINGLE_MULTILINE,
      ],
      line: /%[^\n\r]*/y,
    }),
  ],
  [
    "vhd vhdl",
    createLexer({
      literals: [/"(?:""|[^"\n])*"/y, /'[^\n]'/y, /'/y],
      line: DASHES,
    }),
  ],
  [
    "ps1 psm1",
    createLexer({
      literals: [
        /@"[ \t]*\r?\n[\s\S]*?\n"@/y,
        /@'[ \t]*\r?\n[\s\S]*?\n'@/y,
        /<#[\s\S]*?#>/y,
        /#requires\b[^\n]*/iy,
        /`[\s\S]/y,
        SINGLE_DOUBLED,
        /"(?:`[\s\S]|""|[^"`])*"/y,
      ],
      line: HASH,
      wordStart: true,
      interpolation: [/^".*\$\(/s, "(", ")"],
    }),
  ],
  [
    "vbs",
    createLexer({
      literals: [/"(?:""|[^"\n])*"/y, /rem\b[^\n]*/iy],
      line: /'[^\n\r]*/y,
      quotes: '"',
    }),
  ],
  [
    "ex exs",
    createLexer({
      literals: [
        /~[A-Za-z]+(?:"""[\s\S]*?"""|'''[\s\S]*?''')/y,
        /~[A-Za-z]+([/|"'])(?:\\[\s\S]|(?!\1)[^\\])*\1/y,
        /~[A-Za-z]+(?:\((?:\\[\s\S]|[^)\\])*\)|\[(?:\\[\s\S]|[^\]\\])*\]|\{(?:\\[\s\S]|[^}\\])*\}|<(?:\\[\s\S]|[^>\\])*>)/y,
        TRIPLE_DOUBLE,
        TRIPLE_SINGLE,
        /\?(?:\\.|[^\s\\])/y,
        DOUBLE_MULTILINE,
        SINGLE_MULTILINE,
      ],
      line: HASH,
      interpolation: [/#\{/, "{", "}"],
    }),
  ],
  [
    "clj cljs cljc lisp lsp rkt rktl",
    createLexer({
      literals: [
        /#\|[\s\S]*?\|#/y,
        /#?\\(?:[A-Za-z]+|[\s\S])/y,
        DOUBLE_MULTILINE,
      ],
      line: /;[^\n\r]*/y,
      quotes: '"',
    }),
  ],
  [
    "el",
    createLexer({
      literals: [/\?\\?[^\s]/y, /\\[\s\S]/y, DOUBLE_MULTILINE],
      line: /;[^\n\r]*/y,
      quotes: '"',
    }),
  ],
  [
    "r",
    createLexer({
      literals: [
        /[rR](["'])(-*)\([\s\S]*?\)\2\1/y,
        /[rR](["'])(-*)\[[\s\S]*?\]\2\1/y,
        /[rR](["'])(-*)\{[\s\S]*?\}\2\1/y,
        /%[^%\n]*%/y,
        DOUBLE_MULTILINE,
        SINGLE_MULTILINE,
        BACKTICK,
      ],
      line: HASH,
      quotes: "\"'`",
    }),
  ],
  [
    "fish",
    createLexer({
      literals: [/\\[\s\S]/y, DOUBLE_MULTILINE, SINGLE_MULTILINE],
      line: HASH,
      wordStart: true,
      interpolation: [/^".*\$\(/s, "(", ")"],
    }),
  ],
  [
    "rb ruby rakefile gemfile",
    createLineScanner({
      marker: /^#(?!\{)/,
      allowTrailing: true,
      heredocs: HEREDOC_START,
      risky:
        /%[qQwWiIrsx]?(?:\([^)#\n]*[#\n]|\[[^\]#\n]*[#\n]|\{[^}#\n]*[#\n]|<[^>#\n]*[#\n])|%[qQwWiIrsx][|!/]|[=(,~]\s*\/(?:\\.|[^/\\\n])*$|^[^/#\n]*[^/\s][^/\n]*\/[imounse]*x[imxounse]*\b[^/\n]*$|^=begin\b|^__END__/m,
    }),
  ],
  [
    "pl perl pm",
    createLineScanner({
      marker: /^#/,
      allowTrailing: true,
      heredocs: HEREDOC_START,
      risky:
        /^=\w|^__(?:END|DATA)__|\bq[qwrx]?\s*[^\w\s,;=)]|\b(?:[smy]|tr)\s*[{([#]|\/[a-z]*x[a-z]*\b/m,
    }),
  ],
  [
    "yaml yml",
    createLineScanner({
      marker: /^#/,
      allowTrailing: true,
      blockScalars: true,
    }),
  ],
  ["conf ini cfg", lineOnly(/^#/)],
  ["dockerfile", lineOnly(/^#/, { heredocs: HEREDOC_START })],
  ["makefile gnumakefile make mk", lineOnly(/^#/, { risky: /^define\b/m })],
  ["bat cmd", lineOnly(/^::/)],
];

const FINDERS_BY_LANGUAGE = new Map(
  FINDERS.flatMap(([names, find]) =>
    names.split(" ").map((name) => [name, find] as const),
  ),
);

export function getCommentFinder(language: string): FindSpans | null {
  return FINDERS_BY_LANGUAGE.get(language) ?? null;
}
