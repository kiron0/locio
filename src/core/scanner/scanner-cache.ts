import * as fs from "fs";

export class FileStatsCache {
  private cache = new Map<string, fs.Stats>();

  get(filePath: string): fs.Stats | null {
    if (this.cache.has(filePath)) {
      return this.cache.get(filePath)!;
    }

    try {
      const stats = fs.statSync(filePath);
      this.cache.set(filePath, stats);
      return stats;
    } catch {
      return null;
    }
  }

  async getAsync(filePath: string): Promise<fs.Stats | null> {
    if (this.cache.has(filePath)) {
      return this.cache.get(filePath)!;
    }

    try {
      const stats = await fs.promises.stat(filePath);
      this.cache.set(filePath, stats);
      return stats;
    } catch {
      return null;
    }
  }

  clear(): void {
    this.cache.clear();
  }
}
