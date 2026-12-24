import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  collectWatchSnapshot,
  detectSnapshotChanges,
  isIgnoredWatchPath,
} from "../../src/cli/watch.js";
import { createSummary } from "../../src/core/types.js";
import { toDisplayText } from "../../src/utils/formatting/index.js";

describe("watch and output safety", () => {
  let directory: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "locio-watch-output-"));
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("ignores its own report and temporary report files in watch mode", () => {
    expect(isIgnoredWatchPath("reports/LocIO-report.json")).toBe(true);
    expect(isIgnoredWatchPath("reports/.LocIO-report.json.12-34.tmp")).toBe(
      true,
    );
    expect(isIgnoredWatchPath("src/report.json")).toBe(false);
  });

  it("does not report a directory as changed when only its report changed", () => {
    const reports = path.join(directory, "reports");
    fs.mkdirSync(reports);
    const before = collectWatchSnapshot(directory);
    const report = path.join(reports, "LocIO-report.json");
    fs.writeFileSync(report, "{}");
    fs.utimesSync(reports, new Date(), new Date(Date.now() + 5000));

    expect(
      detectSnapshotChanges(before, collectWatchSnapshot(directory)),
    ).toEqual([path.resolve(report)]);
  });

  it("counts extensions named like object members", () => {
    const { files_by_extension } = createSummary();
    expect(files_by_extension["constructor"]).toBeUndefined();
  });

  it("removes terminal control codes from displayed names", () => {
    expect(toDisplayText("a\u001b[31mred.js\n")).toBe("a?[31mred.js?");
  });
});
