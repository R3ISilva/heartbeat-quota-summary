export type Quota =
  | { status: "available" | "unknown" }
  | { status: "exhausted"; resetsAt: number | null };

export interface Progress {
  nextAt: number;
  skipped: number;
  failed: number;
  pausedAt: number | null;
  checkAt?: number;
}

type UsageWindow = { remainingPct?: number; usedPct?: number; resetsAt?: string };
type UsageReport = {
  refreshDeferred?: unknown;
  fetchedAt?: string;
  successfulAt?: string;
  report?: { status?: string; windows?: UsageWindow[] };
};

export function readQuota(data: unknown, after: number | null): Quota {
  if (!Array.isArray(data) || data.length !== 1) return { status: "unknown" };
  const report: UsageReport | undefined = data[0];
  const windows = report?.report?.windows;
  if (report?.report?.status !== "available" || !windows?.length || report.refreshDeferred) {
    return { status: "unknown" };
  }
  if (after !== null && !(Date.parse(report.successfulAt ?? report.fetchedAt ?? "") > after)) {
    return { status: "unknown" };
  }
  const exhausted = windows.filter(({ remainingPct, usedPct }) =>
    remainingPct === 0 || (usedPct ?? 0) >= 100
  );
  if (exhausted.length) {
    const resets = exhausted.map(({ resetsAt }) => Date.parse(resetsAt ?? "")).filter(Number.isFinite);
    return { status: "exhausted", resetsAt: resets.length ? Math.max(...resets) : null };
  }
  if (windows.every(({ remainingPct, usedPct }) =>
    typeof remainingPct === "number" ? remainingPct > 0 : typeof usedPct === "number" && usedPct < 100
  )) {
    return { status: "available" };
  }
  return { status: "unknown" };
}

export function quotaError(message: string): boolean {
  return /(?:usage_limit_reached|insufficient_quota|quota_exceeded|quota (?:has been )?exceeded|(?:exceeded|exhausted|reached) (?:your |the )?(?:current )?(?:usage |subscription )?quota|hit your (?:usage |(?:\d+[- ]hour )?)limit|(?:usage|subscription) limit (?:reached|exceeded))/i.test(message);
}

export function dueTicks(nextAt: number, now: number, interval: number): number {
  return now < nextAt ? 0 : Math.floor((now - nextAt) / interval) + 1;
}

export function recoveryPrompt(prompt: string, { failed, skipped }: Progress): string {
  const summary: string[] = [];
  if (failed === 1) summary.push("I tried the heartbeat once and it failed because of quota.");
  if (failed > 1) summary.push(`I tried the heartbeat ${failed} times and each attempt failed because of quota.`);
  if (skipped === 1) summary.push("I skipped one scheduled heartbeat because of quota.");
  if (skipped > 1) summary.push(`I skipped ${skipped} scheduled heartbeats because of quota.`);
  return summary.length ? `${summary.join(" ")}\n\n${prompt}` : prompt;
}
