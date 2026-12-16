import type { Page } from "@playwright/test";

export type WorkloadProfileName = "light" | "moderate" | "heavy";

export interface BoundedWorkloadProfile {
  name: WorkloadProfileName;
  seedRows: number;
  maxEnquiryBurst: number;
  pdfIterations: number;
  scannerBurst: number;
  enduranceCycles: number;
  concurrentRequests: number;
  maxP95ApiMs: number;
  maxLcpProxyMs: number;
  maxClsScore: number;
  maxHeapGrowthMb: number;
}

const WORKLOAD_PROFILES: Record<WorkloadProfileName, BoundedWorkloadProfile> = {
  light: {
    name: "light",
    seedRows: 120,
    maxEnquiryBurst: 10,
    pdfIterations: 4,
    scannerBurst: 4,
    enduranceCycles: 6,
    concurrentRequests: 4,
    maxP95ApiMs: 2500,
    maxLcpProxyMs: 3500,
    maxClsScore: 0.15,
    maxHeapGrowthMb: 64,
  },
  moderate: {
    name: "moderate",
    seedRows: 600,
    maxEnquiryBurst: 30,
    pdfIterations: 10,
    scannerBurst: 10,
    enduranceCycles: 18,
    concurrentRequests: 8,
    maxP95ApiMs: 3000,
    maxLcpProxyMs: 4000,
    maxClsScore: 0.15,
    maxHeapGrowthMb: 96,
  },
  heavy: {
    name: "heavy",
    seedRows: 2000,
    maxEnquiryBurst: 60,
    pdfIterations: 20,
    scannerBurst: 15,
    enduranceCycles: 35,
    concurrentRequests: 12,
    maxP95ApiMs: 4000,
    maxLcpProxyMs: 4500,
    maxClsScore: 0.15,
    maxHeapGrowthMb: 128,
  },
};

// Hard ceiling prevents runaway load or accidental self-DoS in local/CI runners
const HARD_LIMITS = {
  seedRows: 5000,
  maxEnquiryBurst: 100,
  pdfIterations: 25,
  scannerBurst: 20,
  enduranceCycles: 50,
  concurrentRequests: 16,
} as const;

export function resolveWorkloadProfile(raw = process.env.QA_WORKLOAD_PROFILE): BoundedWorkloadProfile {
  const normalized = (raw ?? "light").trim().toLowerCase();
  if (normalized !== "light" && normalized !== "moderate" && normalized !== "heavy") {
    throw new Error(`Unsupported QA_WORKLOAD_PROFILE="${raw}". Expected light | moderate | heavy.`);
  }
  const base = WORKLOAD_PROFILES[normalized];
  return {
    ...base,
    seedRows: Math.min(base.seedRows, HARD_LIMITS.seedRows),
    maxEnquiryBurst: Math.min(base.maxEnquiryBurst, HARD_LIMITS.maxEnquiryBurst),
    pdfIterations: Math.min(base.pdfIterations, HARD_LIMITS.pdfIterations),
    scannerBurst: Math.min(base.scannerBurst, HARD_LIMITS.scannerBurst),
    enduranceCycles: Math.min(base.enduranceCycles, HARD_LIMITS.enduranceCycles),
    concurrentRequests: Math.min(base.concurrentRequests, HARD_LIMITS.concurrentRequests),
  };
}

export function percentile95(samplesMs: number[]): number {
  if (samplesMs.length === 0) return 0;
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return Number(sorted[idx].toFixed(2));
}

export interface BrowserLabVitals {
  isLabProxy: true;
  domInteractiveMs: number;
  loadEventEndMs: number;
  fcpMs: number | null;
  lcpProxyMs: number | null;
  cls: number;
  transferBytes: number;
  jsHeapUsedMb: number | null;
}

/**
 * Measures Chromium/browser laboratory performance timing proxies.
 * Explicitly labeled `isLabProxy: true` so lab timings are never confused with production Real User Monitoring.
 */
export async function collectBrowserWebVitals(page: Page): Promise<BrowserLabVitals> {
  return page.evaluate(async () => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const fcpEntry = performance.getEntriesByName("first-contentful-paint")[0];
    let cls = 0;
    let lcpProxyMs: number | undefined;

    try {
      const poCls = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
          if (!entry.hadRecentInput && typeof entry.value === "number") cls += entry.value;
        }
      });
      poCls.observe({ type: "layout-shift", buffered: true });

      const poLcp = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        if (entries.length > 0) lcpProxyMs = entries[entries.length - 1].startTime;
      });
      poLcp.observe({ type: "largest-contentful-paint", buffered: true });

      await new Promise((r) => setTimeout(r, 150));
      poCls.disconnect();
      poLcp.disconnect();
    } catch {
      // Non-Chromium engines (Firefox/WebKit) do not expose layout-shift/LCP observers identically
    }

    const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const transferBytes = resources.reduce((sum, r) => sum + (r.transferSize || 0), nav?.transferSize || 0);
    const mem = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
    const jsHeapUsedMb = mem?.usedJSHeapSize ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null;

    return {
      isLabProxy: true as const,
      domInteractiveMs: Number((nav?.domInteractive ?? 0).toFixed(2)),
      loadEventEndMs: Number((nav?.loadEventEnd ?? 0).toFixed(2)),
      fcpMs: fcpEntry ? Number(fcpEntry.startTime.toFixed(2)) : null,
      lcpProxyMs: lcpProxyMs !== undefined ? Number(lcpProxyMs.toFixed(2)) : null,
      cls: Number(cls.toFixed(4)),
      transferBytes,
      jsHeapUsedMb,
    };
  });
}
