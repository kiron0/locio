import * as fs from "fs";
import ignore from "ignore";
import * as path from "path";

const BASE_RULES = [".git", ".gitignore", ".lcignore"];

export function buildIgnoreInstanceWithoutGitignore(): ignore.Ignore {
  return ignore().add(BASE_RULES);
}

export function scopeGitignoreRule(
  rawRule: string,
  relativeDir: string,
): string | null {
  const rule = rawRule.trim();
  if (!rule || rule.startsWith("#")) return null;

  const negated = rule.startsWith("!");
  const pattern = (negated ? rule.slice(1) : rule).replace(/\\/g, "/");
  if (!pattern) return null;

  if (!relativeDir) {
    return (negated ? "!" : "") + pattern;
  }

  const directoryOnly = pattern.endsWith("/");
  let body = directoryOnly ? pattern.slice(0, -1) : pattern;
  let anchored = body.includes("/");
  if (body.startsWith("/")) {
    body = body.slice(1);
    anchored = true;
  }
  if (!body) return null;

  const scoped = `${relativeDir}/${anchored ? "" : "**/"}${body}${directoryOnly ? "/" : ""}`;
  return (negated ? "!" : "") + scoped.replace(/\/+/g, "/");
}

export function addGitignoreFile(
  ig: ignore.Ignore,
  gitignorePath: string,
  relativeDir: string,
): boolean {
  let content: string;
  try {
    const stats = fs.statSync(gitignorePath);
    if (!stats.isFile()) return false;
    content = fs.readFileSync(gitignorePath, "utf-8");
  } catch {
    return false;
  }

  for (const line of content.split(/\r?\n/)) {
    const scoped = scopeGitignoreRule(line, relativeDir);
    if (scoped) {
      ig.add(scoped);
    }
  }
  return true;
}

export function buildIgnoreInstance(dirPath: string): ignore.Ignore {
  const root = path.resolve(dirPath);
  const ig = buildIgnoreInstanceWithoutGitignore();
  const pending: string[] = [""];

  while (pending.length > 0) {
    const relativeDir = pending.pop()!;
    const absoluteDir = relativeDir ? path.join(root, relativeDir) : root;
    addGitignoreFile(ig, path.join(absoluteDir, ".gitignore"), relativeDir);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absoluteDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === ".git") continue;
      const childRelative = relativeDir
        ? `${relativeDir}/${entry.name}`
        : entry.name;
      if (!ig.ignores(`${childRelative}/`)) {
        pending.push(childRelative);
      }
    }
  }

  return ig;
}
