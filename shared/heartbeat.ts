import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const preferences = defineSettings({
  id: "heartbeat",
  scope: "host",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(false),
    agentId: z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/).or(z.literal("")).default(""),
    intervalMinutes: z.number().int().min(1).max(10_080).default(15),
    daemonHome: z.string().trim().refine((value) => !value || /^(?:\/|[A-Za-z]:[\\/])/.test(value), "Use an absolute path").default(""),
    prompt: z.string().max(32_000).default(""),
  }),
});

export const heartbeatStatus = defineRpc({
  name: "heartbeat.status",
  input: z.object({}),
  output: z.object({
    phase: z.enum(["disabled", "waiting", "quota", "sending", "error"]),
    skipped: z.number().int(),
    failed: z.number().int(),
    nextAt: z.number().nullable(),
  }),
});
