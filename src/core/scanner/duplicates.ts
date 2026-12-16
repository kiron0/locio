import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { DuplicateGroup, FileDetail } from "../types.js";

const DEFAULT_MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_TOTAL_HASH_BYTES = 1024 * 1024 * 1024;

type DuplicateFile = DuplicateGroup["files"][number];

function hashFile(filePath: string, expectedSize: number): string | null {
  try {
    const stats = fs.statSync(filePath);
    if (!stats.isFile() || stats.size !== expectedSize) return null;
    return crypto
      .createHash("sha256")
      .update(fs.readFileSync(filePath))
      .digest("hex");
  } catch {
    return null;
  }
}

export function findDuplicates(
  details: FileDetail[],
  rootDir: string,
  maxFileSize: number = DEFAULT_MAX_FILE_SIZE,
): DuplicateGroup[] {
  const bySize = new Map<number, FileDetail[]>();
  for (const detail of details) {
    if (detail.size <= 0 || detail.size > maxFileSize) continue;
    const bucket = bySize.get(detail.size);
    if (bucket) bucket.push(detail);
    else bySize.set(detail.size, [detail]);
  }

  const hashMap = new Map<
    string,
    { size: number; lines: number; files: DuplicateFile[] }
  >();
  let hashedBytes = 0;

  const candidateSizes = Array.from(bySize.entries())
    .filter(([, bucket]) => bucket.length > 1)
    .sort(([a], [b]) => a - b);

  for (const [size, bucket] of candidateSizes) {
    if (hashedBytes + size * bucket.length > MAX_TOTAL_HASH_BYTES) break;

    for (const detail of bucket) {
      const fullPath = path.resolve(rootDir, detail.directory, detail.name);
      const hash = hashFile(fullPath, size);
      if (!hash) continue;
      hashedBytes += size;

      let entry = hashMap.get(hash);
      if (!entry) {
        entry = { size, lines: detail.lines || 0, files: [] };
        hashMap.set(hash, entry);
      }
      entry.files.push({
        directory: detail.directory,
        name: detail.name,
        fullPath,
      });
    }
  }

  const groups: DuplicateGroup[] = [];
  for (const [hash, entry] of hashMap) {
    if (entry.files.length >= 2) {
      groups.push({ hash, ...entry });
    }
  }

  groups.sort(
    (a, b) => b.lines * (b.files.length - 1) - a.lines * (a.files.length - 1),
  );

  return groups;
}
