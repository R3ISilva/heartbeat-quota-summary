import { useState } from "react";
import { Text, TextInput } from "react-native";
import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { heartbeatStatus, preferences } from "../shared/heartbeat";

const phases = {
  disabled: "Disabled",
  waiting: "Waiting for the next heartbeat",
  quota: "Paused for provider quota",
  sending: "Running heartbeat",
  error: "Could not check or complete the heartbeat",
};

export function HeartbeatSettings(props: PluginSurfaceProps) {
  const settings = useSettings(preferences);
  if (settings.status !== "ready") {
    return (
      <Text style={{ color: props.theme.colors.foreground }}>
        {settings.status === "loading" ? "Loading heartbeat settings…" : settings.error}
      </Text>
    );
  }
  return <HeartbeatForm key={settings.revision} {...props} settings={settings} />;
}

function HeartbeatForm({
  theme,
  host,
  settings,
}: PluginSurfaceProps & { settings: Extract<ReturnType<typeof useSettings<typeof preferences.schema>>, { status: "ready" }> }) {
  const [draft, setDraft] = useState(settings.values);
  const [interval, setInterval] = useState(String(settings.values.intervalMinutes));
  const readStatus = useRpc(heartbeatStatus);
  const { data: status, isError } = useQuery({
    queryKey: ["heartbeat-quota-summary", host.id],
    queryFn: () => readStatus({}),
    refetchInterval: 5_000,
  });
  const result = preferences.schema.safeParse({ ...draft, intervalMinutes: Number(interval) });
  const canSave = result.success && (!draft.enabled || Boolean(draft.agentId.trim() && draft.prompt.trim()));
  const label = status ? phases[status.phase] : isError ? "Status unavailable" : "Loading status…";
  const outage = status?.phase === "quota"
    ? `${status.skipped} skipped · ${status.failed} quota failures`
    : undefined;

  return (
    <SettingsSection title="Quota-aware heartbeat">
      <SettingsCard>
        <SettingsRow label={label} hint={outage} />
        <SettingsSwitch
          label="Enable heartbeat"
          hint="Pause the equivalent heartbeat in Paseo’s Heartbeats menu before enabling this scheduler."
          value={draft.enabled}
          onValueChange={(enabled) => setDraft((value) => ({ ...value, enabled }))}
        />
        <SettingsInput
          label="Agent ID"
          initialValue={draft.agentId}
          onChangeText={(agentId) => setDraft((value) => ({ ...value, agentId }))}
        />
        <SettingsInput label="Interval in minutes" initialValue={interval} onChangeText={setInterval} />
        <SettingsRow label="Heartbeat prompt">
          <TextInput
            accessibilityLabel="Heartbeat prompt"
            multiline
            value={draft.prompt}
            onChangeText={(prompt) => setDraft((value) => ({ ...value, prompt }))}
            style={{
              minHeight: 76,
              padding: 8,
              textAlignVertical: "top",
              color: theme.colors.foreground,
              backgroundColor: theme.colors.surface2,
              borderRadius: 6,
              fontSize: theme.fontSize?.base ?? 14,
            }}
          />
        </SettingsRow>
        <SettingsInput
          label="Daemon home"
          hint="Leave empty for the default local daemon. Set an absolute path for a custom daemon home."
          initialValue={draft.daemonHome}
          onChangeText={(daemonHome) => setDraft((value) => ({ ...value, daemonHome }))}
        />
        <SettingsAction
          label="Heartbeat settings"
          actionLabel="Save"
          disabled={!canSave || settings.saving}
          error={settings.saveError ?? undefined}
          onPress={() => {
            if (canSave) void settings.save(result.data, settings.revision);
          }}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
