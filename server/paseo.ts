import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { readQuota, type Quota } from "./heartbeat";

const exec = promisify(execFile);

export async function cli(home: string, args: string[], signal: AbortSignal, timeout = 30_000): Promise<unknown> {
  const env = { ...process.env };
  delete env.PASEO_AGENT_ID;
  const { stdout } = await exec(env.PASEO_CLI || "paseo", [...args, "--home", home, "--json"], {
    env,
    signal,
    timeout,
    windowsHide: true,
  });
  return JSON.parse(stdout);
}

export async function agentQuota(home: string, agentId: string, after: number | null, signal: AbortSignal): Promise<Quota> {
  try {
    return readQuota(await cli(home, ["usage", "ls", "--agent", agentId, "--refresh"], signal), after);
  } catch {
    return { status: "unknown" };
  }
}

export async function sendHeartbeat(home: string, agentId: string, prompt: string, signal: AbortSignal) {
  const directory = await mkdtemp(join(tmpdir(), "paseo-heartbeat-"));
  const promptFile = join(directory, "prompt.txt");
  let response: unknown;
  try {
    await writeFile(promptFile, prompt, { mode: 0o600 });
    response = await cli(home, ["agent", "send", agentId, "--behavior", "queue", "--prompt-file", promptFile], signal, 605_000);
  } catch (error) {
    // Decode the CLI's JSON diagnostic without logging file paths or prompt contents.
    try {
      response = JSON.parse((error as { stdout?: string }).stdout ?? "");
    } catch {
      return { status: "error", message: "" };
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  return response as { status?: string; message?: string; error?: { code?: string; message?: string } };
}
