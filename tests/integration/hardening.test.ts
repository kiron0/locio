import * as fs from "fs";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OutputFormat, type Args } from "../../src/cli/args.js";
import { loadConfig } from "../../src/cli/config.js";
import { exportReport } from "../../src/core/export/export.js";
import { createFilterPatterns } from "../../src/core/filter/filter.js";
import { findDuplicates } from "../../src/core/scanner/duplicates.js";
import { scopeGitignoreRule } from "../../src/core/scanner/scanner-ignore.js";
import { scanDirectory } from "../../src/core/scanner/scanner.js";
import { createSummary, type FileDetail } from "../../src/core/types.js";
import { detectWorkspaces } from "../../src/core/workspace/workspace.js";
import {
  countLinesWithComments,
  removeCommentsFromFile,
} from "../../src/utils/formatting/comments.js";
import {
  createTempDir,
  createTestFile,
  removeTempDir,
} from "../utils/test-helpers.js";

function baseArgs(directory: string): Args {
  return {
    directory,
    files_only: false,
    lines_only: false,
    exclude_patterns: [],
    exclude_extensions: [],
    include_extensions: [],
    exclude_dirs: [],
    include_dirs: [],
    exclude_names: [],
    include_names: [],
    no_hidden: false,
    no_empty: false,
    follow_links: false,
    show_stats: false,
    show_progress: false,
    no_binary: false,
    ignore_case: false,
    quiet: true,
    version: false,
    watch: false,
    comments: true,
    code_vs_comments: false,
    rm_comments: false,
  };
}

function scannedNames(details: FileDetail[], root: string): string[] {
  return details
    .map((d) => path.relative(root, path.join(d.directory, d.name)))
    .map((p) => p.split(path.sep).join("/"))
    .sort();
}

describe("hardening", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.realpathSync(createTempDir());
  });

  afterEach(() => {
    removeTempDir(tempDir);
  });

  describe("comment removal", () => {
    function strip(name: string, source: string): string {
      const filePath = path.join(tempDir, name);
      fs.writeFileSync(filePath, source, "utf-8");
      removeCommentsFromFile(filePath);
      return fs.readFileSync(filePath, "utf-8");
    }

    it("does not treat /* inside a line comment as a block opener", () => {
      expect(
        strip("a.ts", "// see src/*.js\nconst a = 1;\nconst b = 2;\n"),
      ).toBe("const a = 1;\nconst b = 2;\n");
    });

    it("keeps shebangs and shell parameter expansions", () => {
      expect(strip("a.sh", "#!/bin/sh\necho ${#arr[@]} $# # note\n")).toBe(
        "#!/bin/sh\necho ${#arr[@]} $#\n",
      );
    });

    it("keeps directive and license comments", () => {
      const source =
        '/**\n * @license MIT\n */\n//go:build linux\n// eslint-disable-next-line\nfoo(/* webpackChunkName: "x" */ 1);\n';
      expect(strip("a.ts", source)).toBe(source);
    });

    it("leaves comment markers inside multi-line template literals", () => {
      expect(strip("a.ts", "const u = `http://x\n// keep`; // drop\n")).toBe(
        "const u = `http://x\n// keep`;\n",
      );
    });

    it("preserves CRLF line endings", () => {
      expect(strip("a.ts", "a();\r\n// c\r\nb();\r\n")).toBe(
        "a();\r\nb();\r\n",
      );
    });

    it("refuses unsupported languages, symlinks and non-UTF-8 files", () => {
      const vue = path.join(tempDir, "a.vue");
      fs.writeFileSync(vue, "<style>#app{}</style>\n");
      expect(removeCommentsFromFile(vue).skipped).toBe("unsupported-language");

      const outside = path.join(tempDir, "outside.sh");
      fs.writeFileSync(outside, "# secret\necho hi\n");
      const link = path.join(tempDir, "link.sh");
      fs.symlinkSync(outside, link);
      expect(removeCommentsFromFile(link).skipped).toBe("symlink");
      expect(fs.readFileSync(outside, "utf-8")).toBe("# secret\necho hi\n");

      const latin1 = path.join(tempDir, "latin.py");
      fs.writeFileSync(
        latin1,
        Buffer.from([0x23, 0x20, 0xe9, 0x0a, 0x78, 0x0a]),
      );
      expect(removeCommentsFromFile(latin1).skipped).toBe("not-utf8");
    });

    it("keeps the file mode when rewriting", () => {
      const script = path.join(tempDir, "run.sh");
      fs.writeFileSync(script, "#!/bin/sh\n# c\necho hi\n");
      fs.chmodSync(script, 0o755);
      removeCommentsFromFile(script);
      expect(fs.statSync(script).mode & 0o777).toBe(0o755);
    });
  });

  describe("comment counting", () => {
    it("does not leak unterminated quotes across lines", () => {
      const stats = countLinesWithComments(
        "x.rs",
        "struct S<'a> { x: &'a str }\n// real comment\n",
      );
      expect(stats?.fullLineComments).toBe(1);
    });

    it("counts division followed by a comment in Python", () => {
      const stats = countLinesWithComments("x.py", "x = 1 / 2  # c\n");
      expect(stats?.inlineComments).toBe(1);
    });
  });

  describe("filters", () => {
    it("does not exclude files because an ancestor of the scan root matches", async () => {
      const root = path.join(tempDir, "blog", "app");
      fs.mkdirSync(path.join(root, "src"), { recursive: true });
      createTestFile(root, "Gemfile", "source 'x'\n");
      createTestFile(path.join(root, "src"), "a.rb", "puts 1\n");
      fs.mkdirSync(path.join(root, "log"));
      createTestFile(path.join(root, "log"), "dev.rb", "puts 2\n");

      const result = await scanDirectory(baseArgs(root));
      if (result instanceof Error) throw result;
      expect(scannedNames(result.details, root)).toEqual([
        "Gemfile",
        "src/a.rb",
      ]);
    });

    it("accepts glob-style name patterns from the docs", () => {
      const args = baseArgs(tempDir);
      args.exclude_names = ["*.spec.ts"];
      const patterns = createFilterPatterns(args);
      expect(patterns).not.toBeInstanceOf(Error);
    });

    it("reports invalid directory regexes as invalid regex errors", () => {
      const args = baseArgs(tempDir);
      args.exclude_dirs = ["(unclosed"];
      const patterns = createFilterPatterns(args);
      expect(patterns).toBeInstanceOf(Error);
      expect((patterns as Error).message).toMatch(/regex|pattern/i);
    });

    it("skips its own report files", async () => {
      createTestFile(tempDir, "a.ts", "const a = 1;\n");
      fs.mkdirSync(path.join(tempDir, "reports"));
      createTestFile(
        path.join(tempDir, "reports"),
        "LocIO-report.html",
        "<p>\n",
      );
      const result = await scanDirectory(baseArgs(tempDir));
      if (result instanceof Error) throw result;
      expect(scannedNames(result.details, tempDir)).toEqual(["a.ts"]);
    });
  });

  describe("gitignore", () => {
    it("scopes nested rules to their own directory", () => {
      expect(scopeGitignoreRule("*.log", "pkg")).toBe("pkg/**/*.log");
      expect(scopeGitignoreRule("**/*.log", "pkg")).toBe("pkg/**/*.log");
      expect(scopeGitignoreRule("/build", "pkg")).toBe("pkg/build");
      expect(scopeGitignoreRule("!keep.log", "pkg")).toBe("!pkg/**/keep.log");
      expect(scopeGitignoreRule("# comment", "pkg")).toBeNull();
    });

    it("applies nested .gitignore files only below their directory", async () => {
      fs.mkdirSync(path.join(tempDir, "pkg", "deep"), { recursive: true });
      createTestFile(path.join(tempDir, "pkg"), ".gitignore", "*.tmp.ts\n");
      createTestFile(path.join(tempDir, "pkg", "deep"), "x.tmp.ts", "1\n");
      createTestFile(tempDir, "y.tmp.ts", "1\n");

      const args = baseArgs(tempDir);
      args.no_hidden = true;
      const result = await scanDirectory(args);
      if (result instanceof Error) throw result;
      expect(scannedNames(result.details, tempDir)).toEqual(["y.tmp.ts"]);
    });
  });

  describe("symlinks", () => {
    it("does not follow symlinked files unless asked", async () => {
      const outsideDir = fs.realpathSync(createTempDir());
      try {
        createTestFile(outsideDir, "secret.ts", "const s = 1;\n");
        fs.symlinkSync(
          path.join(outsideDir, "secret.ts"),
          path.join(tempDir, "link.ts"),
        );
        createTestFile(tempDir, "a.ts", "const a = 1;\n");

        const result = await scanDirectory(baseArgs(tempDir));
        if (result instanceof Error) throw result;
        expect(scannedNames(result.details, tempDir)).toEqual(["a.ts"]);
      } finally {
        removeTempDir(outsideDir);
      }
    });
  });

  describe("report export", () => {
    it("refuses to write through a planted symlink", () => {
      const victim = path.join(tempDir, "victim.txt");
      fs.writeFileSync(victim, "important\n");
      fs.mkdirSync(path.join(tempDir, "reports"));
      fs.symlinkSync(
        victim,
        path.join(tempDir, "reports", "LocIO-report.json"),
      );

      const args = baseArgs(tempDir);
      args.export = OutputFormat.Json;
      const originalError = console.error;
      console.error = () => {};
      try {
        expect(exportReport(createSummary(), args)).toBe(1);
      } finally {
        console.error = originalError;
      }
      expect(fs.readFileSync(victim, "utf-8")).toBe("important\n");
    });
  });

  describe("config", () => {
    it("ignores export_path values that escape the project", () => {
      createTestFile(
        tempDir,
        ".lociorc.json",
        JSON.stringify({ export_path: "../../outside", exclude_dirs: ["x"] }),
      );
      const originalWrite = process.stderr.write.bind(process.stderr);
      process.stderr.write = (() => true) as typeof process.stderr.write;
      try {
        const config = loadConfig(tempDir);
        expect(config?.export_path).toBeUndefined();
        expect(config?.exclude_dirs).toEqual(["x"]);
      } finally {
        process.stderr.write = originalWrite;
      }
    });

    it("does not let a config file turn on dry_run", () => {
      createTestFile(
        tempDir,
        ".lociorc.json",
        JSON.stringify({ dry_run: true }),
      );
      expect(loadConfig(tempDir)?.dry_run).toBeUndefined();
    });
  });

  describe("workspaces", () => {
    it("ignores workspace patterns outside the root", () => {
      const root = path.join(tempDir, "repo");
      fs.mkdirSync(path.join(root, "packages", "a"), { recursive: true });
      fs.mkdirSync(path.join(tempDir, "sibling"), { recursive: true });
      createTestFile(path.join(root, "packages", "a"), "package.json", "{}");
      createTestFile(path.join(tempDir, "sibling"), "package.json", "{}");
      createTestFile(
        root,
        "package.json",
        JSON.stringify({ workspaces: ["packages/*", "../sibling", 42] }),
      );

      expect(detectWorkspaces(root)).toEqual([
        path.join(root, "packages", "a"),
      ]);
    });
  });

  describe("duplicates", () => {
    it("finds duplicates beyond the first 1000 files", () => {
      const details: FileDetail[] = [];
      for (let i = 0; i < 1001; i++) {
        details.push({
          directory: tempDir,
          name: `unique-${i}.txt`,
          extension: "txt",
          size: 999999 + i,
          lines: 1,
        });
      }
      createTestFile(tempDir, "dup-a.txt", "same content\n");
      createTestFile(tempDir, "dup-b.txt", "same content\n");
      for (const name of ["dup-a.txt", "dup-b.txt"]) {
        details.push({
          directory: tempDir,
          name,
          extension: "txt",
          size: 13,
          lines: 1,
        });
      }

      const groups = findDuplicates(details, tempDir);
      expect(groups).toHaveLength(1);
      expect(groups[0].files).toHaveLength(2);
    });
  });
});
