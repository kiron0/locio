import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url)),
);
const built = fileURLToPath(new URL(`../${pkg.bin.locio}`, import.meta.url));
const [command, ...prefix] = process.argv[2]
  ? [process.argv[2]]
  : [process.execPath, built];
const cwd = mkdtempSync(join(tmpdir(), "locio-cli-"));
const run = (...args) =>
  execFileSync(command, [...prefix, ...args], { cwd, encoding: "utf8" });

try {
  assert.equal(run("--version").trim(), pkg.version);

  const file = join(cwd, "sample.ts");
  const source = "// header\nexport const answer = 42;\n";
  writeFileSync(file, source);
  writeFileSync(join(cwd, "other.md"), "Ignore this file\n");

  const report = JSON.parse(
    run("--stdout", "json", "--no-progress", "--stats", "--include-ext", "ts"),
  );
  assert.equal(report.files, 1);
  assert.equal(report.stats.ts.code_lines, 1);
  assert.equal(report.stats.ts.comment_lines, 1);

  const preview = run("--rm-comments", "ts", "--dry-run", "--no-progress");
  assert.match(preview, /Would remove comments from sample\.ts/);
  assert.equal(readFileSync(file, "utf8"), source);

  run("--export", "--no-progress");
  assert.ok(existsSync(join(cwd, "reports", "LocIO-report.txt")));

  const config = join(cwd, ".lociorc.json");
  writeFileSync(config, JSON.stringify({ dry_run: true }));
  run("--no-progress");
  run("--rm-comments", "ts", "--no-progress");
  assert.equal(readFileSync(file, "utf8"), source);

  rmSync(config);
  run("--rm-comments", "ts", "--no-progress");
  assert.equal(readFileSync(file, "utf8"), "export const answer = 42;\n");
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
