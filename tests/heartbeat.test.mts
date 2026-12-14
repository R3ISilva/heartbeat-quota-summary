import assert from "node:assert/strict";
import { test } from "node:test";
import { dueTicks, quotaError, readQuota, recoveryPrompt } from "../server/heartbeat.ts";

test("the latest exhausted quota window gates recovery, and optional credits do not", () => {
  const resetsAt = "2026-12-19T20:18:42.000Z";
  const report = {
    successfulAt: "2026-12-14T15:00:00.000Z",
    report: {
      status: "available",
      windows: [
        { remainingPct: 0, resetsAt: "2026-12-14T15:30:00.000Z" },
        { usedPct: 100, resetsAt },
      ],
      balances: [{ remaining: 0, unit: "credits" }],
    },
  };
  assert.deepEqual(readQuota([report], null), { status: "exhausted", resetsAt: Date.parse(resetsAt) });
  assert.deepEqual(readQuota([report], Date.parse(report.successfulAt)), { status: "unknown" });
  report.report.windows = [{ remainingPct: 10, resetsAt }, { usedPct: 25, resetsAt }];
  assert.deepEqual(readQuota([report], null), { status: "available" });
  assert.deepEqual(readQuota([{ ...report, refreshDeferred: { reason: "throttled" } }], null), { status: "unknown" });
  assert.deepEqual(readQuota([report, report], null), { status: "unknown" });
});

test("elapsed slots are counted arithmetically without shifting the cadence", () => {
  assert.equal(dueTicks(60_000, 59_999, 60_000), 0);
  assert.equal(dueTicks(60_000, 60_000, 60_000), 1);
  assert.equal(dueTicks(60_000, 191_000, 60_000), 3);
});

test("one recovery message reports actual failures and skips and includes the original prompt once", () => {
  const prompt = "Check the watch job and continue.";
  const base = { nextAt: 4000, pausedAt: 1000 };
  assert.equal(recoveryPrompt(prompt, { ...base, failed: 1, skipped: 3 }),
    "I tried the heartbeat once and it failed because of quota. I skipped 3 scheduled heartbeats because of quota.\n\nCheck the watch job and continue.");
  assert.equal(recoveryPrompt(prompt, { ...base, failed: 0, skipped: 0 }), prompt);
  assert.equal(recoveryPrompt(prompt, { ...base, failed: 0, skipped: 1 }),
    "I skipped one scheduled heartbeat because of quota.\n\nCheck the watch job and continue.");
  assert.equal(quotaError("You've hit your usage limit"), true);
  assert.equal(quotaError("HTTP 429: too many requests"), false);
  assert.equal(quotaError("Agent disconnected"), false);
});
