import * as fs from "fs";
import type ignore from "ignore";
import * as path from "path";
import { addGitignoreFile } from "./scanner-ignore.js";

export interface WalkOptions {
  root: string;
  ignore: ignore.Ignore;
  useGitignore: boolean;
  includeHidden: boolean;
  followLinks: boolean;
  maxDepth?: number;
  prunableDirs?: RegExp | null;
  prune: boolean;
}

interface PendingDirectory {
  absolute: string;
  relative: string;
  depth: number;
}

function safeRealpath(target: string): string | null {
  try {
    return fs.realpathSync(target);
  } catch {
    return null;
  }
}

export function walkFiles(options: WalkOptions): string[] {
  const root = path.resolve(options.root);
  const files: string[] = [];
  const visitedDirectories = new Set<string>();
  const rootRealpath = safeRealpath(root);
  if (rootRealpath) visitedDirectories.add(rootRealpath);

  const pending: PendingDirectory[] = [
    { absolute: root, relative: "", depth: 0 },
  ];

  while (pending.length > 0) {
    const current = pending.pop()!;

    if (options.useGitignore) {
      addGitignoreFile(
        options.ignore,
        path.join(current.absolute, ".gitignore"),
        current.relative,
      );
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current.absolute, { withFileTypes: true });
    } catch {
      continue;
    }

    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const subdirectories: PendingDirectory[] = [];

    for (const entry of entries) {
      const name = entry.name;
      if (!options.includeHidden && name.startsWith(".")) continue;

      const absolute = path.join(current.absolute, name);
      const relative = current.relative ? `${current.relative}/${name}` : name;
      let isDirectory = entry.isDirectory();
      let isFile = entry.isFile();

      if (entry.isSymbolicLink()) {
        if (!options.followLinks) continue;
        let targetStats: fs.Stats;
        try {
          targetStats = fs.statSync(absolute);
        } catch {
          continue;
        }
        isDirectory = targetStats.isDirectory();
        isFile = targetStats.isFile();
        if (isDirectory) {
          const realTarget = safeRealpath(absolute);
          if (!realTarget || visitedDirectories.has(realTarget)) continue;
          visitedDirectories.add(realTarget);
        }
      }

      if (isDirectory) {
        if (name === ".git") continue;
        const depth = current.depth + 1;
        if (options.prune) {
          if (options.ignore.ignores(`${relative}/`)) continue;
          if (options.maxDepth !== undefined && depth > options.maxDepth) {
            continue;
          }
          if (options.prunableDirs && options.prunableDirs.test(relative)) {
            continue;
          }
        }
        subdirectories.push({ absolute, relative, depth });
      } else if (isFile) {
        files.push(absolute);
      }
    }

    for (let i = subdirectories.length - 1; i >= 0; i--) {
      pending.push(subdirectories[i]);
    }
  }

  return files;
}
