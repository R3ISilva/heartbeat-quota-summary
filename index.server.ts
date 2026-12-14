import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { heartbeatStatus, preferences } from "./shared/heartbeat";
import { dueTicks, quotaError, recoveryPrompt, type Progress } from "./server/heartbeat";
import { agentQuota, cli, sendHeartbeat } from "./server/paseo";

const minute = 60_000;
const emptyProgress = { skipped: 0, failed: 0, pausedAt: null };
type Phase = "disabled" | "waiting" | "quota" | "sending" | "error";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(preferences);
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let progress: Progress | undefined;
  let phase: Phase = "disabled";
  let timer: ReturnType<typeof setTimeout>;
  let running: Promise<void> | undefined;
  let tickController: AbortController | undefined;
  let revision: string | undefined;
  let settingsChanged = false;
  let checkAt: number | undefined;

  server.handle(heartbeatStatus, async () => ({
    phase,
    skipped: progress?.skipped ?? 0,
    failed: progress?.failed ?? 0,
    nextAt: progress?.nextAt ?? null,
  }));

  async function tick(signal: AbortSignal) {
    const current = await settings.read();
    if (signal.aborted) return;
    if (current.status !== "ready") {
      phase = "error";
      return;
    }
    const { enabled, agentId, intervalMinutes, prompt, daemonHome } = current.values;
    if (!enabled || !agentId || !prompt.trim()) {
      phase = "disabled";
      progress = undefined;
      revision = undefined;
      checkAt = undefined;
      return;
    }

    const daemonDirectory = daemonHome || process.env.PASEO_HOME || join(homedir(), ".paseo");
    const directory = join(daemonDirectory, "heartbeat-quota-summary");
    const statePath = join(directory, "progress.json");
    const identity = createHash("sha256").update(JSON.stringify(current.values)).digest("hex");
    const interval = intervalMinutes * minute;

    async function save(next: Progress) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const tempPath = `${statePath}.${process.pid}.tmp`;
      await writeFile(tempPath, JSON.stringify({ identity, revision: current.revision, ...next }), { mode: 0o600 });
      await rename(tempPath, statePath);
      progress = next;
    }

    if (revision !== current.revision || !progress) {
      let previous: (Progress & { identity: string; revision: string }) | undefined;
      try {
        previous = JSON.parse(await readFile(statePath, "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      if (previous?.identity === identity && previous.revision === current.revision) {
        progress = previous;
      } else {
        await save({ ...emptyProgress, nextAt: Date.now() + interval });
      }
      revision = current.revision;
    }

    const active = progress;
    if (!active) return;
    phase = active.pausedAt === null ? "waiting" : "quota";
    checkAt = active.pausedAt === null && active.failed + active.skipped === 0
      ? active.nextAt
      : active.checkAt;
    if (checkAt && checkAt > Date.now()) return;

    const quota = await agentQuota(daemonDirectory, agentId, active.pausedAt, signal);
    if (signal.aborted || settingsChanged) return;
    const due = dueTicks(active.nextAt, Date.now(), interval);
    const nextAt = active.nextAt + due * interval;

    if (quota.status === "exhausted" || (active.pausedAt !== null && quota.status === "unknown")) {
      phase = "quota";
      checkAt = Math.max(Date.now() + minute, quota.status === "exhausted" ? quota.resetsAt ?? 0 : 0);
      await save({
        ...active,
        nextAt,
        skipped: active.skipped + due,
        pausedAt: active.pausedAt ?? Date.now(),
        checkAt,
      });
      return;
    }

    const pending = active.pausedAt === null
      ? active
      : { ...active, skipped: active.skipped + due, pausedAt: null, checkAt: undefined, nextAt };
    if (pending !== active) await save(pending);
    phase = "waiting";

    const agent = await cli(daemonDirectory, ["agent", "inspect", agentId], signal) as {
      Id: string;
      Status: string;
      Archived: string | boolean;
    };
    if (signal.aborted || settingsChanged) return;
    if (agent.Id !== agentId || agent.Archived === true || agent.Archived === "true") {
      phase = "error";
      return;
    }
    if (!["idle", "error", "closed"].includes(agent.Status.toLowerCase())) {
      checkAt = Date.now() + minute;
      return;
    }

    // Persist the dispatch decision first so a daemon crash cannot replay an accepted prompt.
    await save({ ...emptyProgress, nextAt });
    if (signal.aborted || settingsChanged) return;
    phase = "sending";
    const result = await sendHeartbeat(daemonDirectory, agentId, recoveryPrompt(prompt, pending), signal);
    if (signal.aborted || settingsChanged) return;
    const failure = result.error?.message ?? result.message ?? "";
    if ((result.status === "error" || result.error) && quotaError(`${result.error?.code ?? ""} ${failure}`)) {
      phase = "quota";
      checkAt = Date.now() + minute;
      await save({ ...pending, nextAt, failed: pending.failed + 1, pausedAt: Date.now(), checkAt });
      return;
    }
    phase = result.status === "completed" ? "waiting" : "error";
    checkAt = nextAt;
  }

  function run() {
    if (signal.aborted || running) return;
    settingsChanged = false;
    const controller = new AbortController();
    tickController = controller;
    running = tick(controller.signal).catch(() => {
      if (!controller.signal.aborted) phase = "error";
    }).finally(() => {
      running = undefined;
      tickController = undefined;
      if (signal.aborted || (phase === "disabled" && !settingsChanged)) return;
      const earliest = checkAt ? Math.min(checkAt - Date.now(), 2_147_000_000) : 0;
      const delay = Math.max(earliest, phase === "quota" || phase === "error" ? minute : 5_000);
      timer = setTimeout(run, settingsChanged ? 0 : delay);
    });
  }

  const unsubscribe = settings.subscribe(() => {
    settingsChanged = true;
    tickController?.abort();
    clearTimeout(timer);
    run();
  });
  run();

  return async () => {
    lifecycle.abort();
    tickController?.abort();
    unsubscribe();
    clearTimeout(timer);
    await running;
  };
}
