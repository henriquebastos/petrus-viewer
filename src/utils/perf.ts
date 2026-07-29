/**
 * Lightweight performance instrumentation.
 *
 * Usage:
 *   import { perf } from './utils/perf';
 *
 *   const end = perf.start('toReactFlow');
 *   // ... work ...
 *   end(); // logs timing + adds Performance API measure
 *
 * Enable/disable:
 *   perf.enabled = true;  // in console: window.__perf.enabled = true
 *
 * View aggregate stats:
 *   perf.report();        // in console: window.__perf.report()
 *
 * Reset stats:
 *   perf.reset();
 */

interface PerfStats {
  count: number;
  totalMs: number;
  maxMs: number;
  lastMs: number;
}

class PerfTracker {
  enabled = false;
  private stats = new Map<string, PerfStats>();
  private frameStart: number | null = null;
  private frameOperations: { label: string; ms: number }[] = [];

  /** Start timing a named section. Returns a function to call when done. */
  start(label: string): () => void {
    if (!this.enabled) return noop;

    const t0 = performance.now();
    const markName = `perf-${label}-${t0}`;
    performance.mark(markName);

    return () => {
      const ms = performance.now() - t0;
      performance.measure(label, { start: markName, duration: ms });

      let s = this.stats.get(label);
      if (!s) {
        s = { count: 0, totalMs: 0, maxMs: 0, lastMs: 0 };
        this.stats.set(label, s);
      }
      s.count++;
      s.totalMs += ms;
      s.lastMs = ms;
      if (ms > s.maxMs) s.maxMs = ms;

      this.frameOperations.push({ label, ms });
    };
  }

  /** Call at the start of a render cycle to group timings. */
  startFrame(): () => void {
    if (!this.enabled) return noop;
    this.frameStart = performance.now();
    this.frameOperations = [];

    return () => {
      if (this.frameStart === null) return;
      const totalMs = performance.now() - this.frameStart;

      if (totalMs > 16) {
        // Frame took more than 16ms (< 60fps) — log details
        const ops = this.frameOperations
          .map((o) => `  ${o.label}: ${o.ms.toFixed(2)}ms`)
          .join("\n");
        console.warn(
          `🐢 Slow frame: ${totalMs.toFixed(1)}ms\n${ops}`
        );
      }

      this.frameStart = null;
    };
  }

  /** Print aggregate stats to console as a table. */
  report(): void {
    if (this.stats.size === 0) {
      console.log("No perf data collected. Set perf.enabled = true first.");
      return;
    }

    const rows = [...this.stats.entries()]
      .sort((a, b) => b[1].totalMs - a[1].totalMs)
      .map(([label, s]) => ({
        label,
        calls: s.count,
        "total (ms)": +s.totalMs.toFixed(2),
        "avg (ms)": +(s.totalMs / s.count).toFixed(2),
        "max (ms)": +s.maxMs.toFixed(2),
        "last (ms)": +s.lastMs.toFixed(2),
      }));

    console.table(rows);
  }

  /** Reset all collected stats. */
  reset(): void {
    this.stats.clear();
  }
}

function noop() {}

export const perf = new PerfTracker();

// Expose on window for easy console access
if (typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__perf = perf;
}
