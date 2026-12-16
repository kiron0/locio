export interface MemoryMetrics {
  heapUsed: number;
  heapTotal: number;
  external: number;
  rss: number;
  peakHeapUsed: number;
  peakRss: number;
}

export interface PerformanceMetrics {
  startTime: number;
  endTime: number;
  duration: number;
  filesProcessed: number;
  errors: number;
  memoryStart: MemoryMetrics;
  memoryEnd: MemoryMetrics;
  memoryPeak: MemoryMetrics;
}

export class MemoryTracker {
  private startMemory: NodeJS.MemoryUsage;
  private peakMemory: NodeJS.MemoryUsage;
  private checkpoints: Array<{ time: number; memory: NodeJS.MemoryUsage }> = [];

  constructor() {
    this.startMemory = process.memoryUsage();
    this.peakMemory = { ...this.startMemory };
  }

  checkpoint(): void {
    const current = process.memoryUsage();
    this.checkpoints.push({ time: Date.now(), memory: current });

    if (current.heapUsed > this.peakMemory.heapUsed) {
      this.peakMemory.heapUsed = current.heapUsed;
    }
    if (current.rss > this.peakMemory.rss) {
      this.peakMemory.rss = current.rss;
    }
    if (current.heapTotal > this.peakMemory.heapTotal) {
      this.peakMemory.heapTotal = current.heapTotal;
    }
    if (current.external > this.peakMemory.external) {
      this.peakMemory.external = current.external;
    }
  }

  getMetrics(): MemoryMetrics {
    const end = process.memoryUsage();
    return {
      heapUsed: end.heapUsed,
      heapTotal: end.heapTotal,
      external: end.external,
      rss: end.rss,
      peakHeapUsed: this.peakMemory.heapUsed,
      peakRss: this.peakMemory.rss,
    };
  }

  getStartMemory(): NodeJS.MemoryUsage {
    return this.startMemory;
  }
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

export function getPerformanceSummary(metrics: PerformanceMetrics): string {
  const memoryIncrease =
    metrics.memoryEnd.heapUsed - metrics.memoryStart.heapUsed;
  const memoryIncreasePercent = (
    (memoryIncrease / metrics.memoryStart.heapUsed) *
    100
  ).toFixed(1);

  return [
    `Duration: ${metrics.duration}ms`,
    `Files: ${metrics.filesProcessed}`,
    `Errors: ${metrics.errors}`,
    `Memory: ${formatBytes(metrics.memoryStart.heapUsed)} → ${formatBytes(metrics.memoryEnd.heapUsed)} (${memoryIncreasePercent}%)`,
    `Peak Memory: ${formatBytes(metrics.memoryPeak.peakRss)} RSS, ${formatBytes(metrics.memoryPeak.peakHeapUsed)} Heap`,
  ].join(" | ");
}
