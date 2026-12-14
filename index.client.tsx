import type { PluginClientContext } from "@getpaseo/plugin/client";
import { HeartbeatSettings } from "./client/settings";

export default function contribute(client: PluginClientContext) {
  return client.addSettingsScreen({
    id: "heartbeat",
    title: "Heartbeat",
    icon: "HeartPulse",
    Component: HeartbeatSettings,
  });
}
