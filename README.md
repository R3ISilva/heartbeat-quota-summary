# Heartbeat quota summary

Run a recurring watch prompt for one agent per Paseo daemon. When the agent's provider quota is exhausted, the plugin pauses sends. Once Paseo reports that quota is available again, the plugin sends one catch-up prompt with a summary of the skipped heartbeats and attempts that failed because of quota.

![Paseo settings for the quota-aware heartbeat](assets/settings.png)

## Install

Use Paseo 0.21.3 or later on the app and daemon. Enable trusted plugins for the target daemon, then run:

```sh
paseo plugin install github:R3ISilva/heartbeat-quota-summary
```

The `paseo` CLI must be available as an executable to the daemon process. Windows support is unverified. The selected agent needs a provider usage report in Paseo for the plugin to confirm quota recovery.

## Set up the heartbeat

1. Pause the target agent's built-in heartbeat in Paseo to avoid running two recurring prompts.
2. Open **Settings → Plugins → Heartbeat quota summary** on the target daemon.
3. Fill in **Agent ID**, **Interval in minutes** (1–10,080), and **Heartbeat prompt**. If the daemon uses a custom Paseo home, enter its absolute path under **Daemon home**.
4. Turn on **Enable heartbeat** and select **Save**. Check the same screen for its status or turn it off there to stop future sends.

![Paseo settings show the heartbeat paused for provider quota](assets/paused.png)

While paused, the scheduler waits for the latest known reset among exhausted quota windows. It checks again after one minute when the reset time is unknown. A fresh report confirming available quota ends the pause. The scheduler saves its next tick and quota counts before dispatch to avoid replay across a restart. An interrupted or uncertain dispatch is left to the next tick.

Paseo stores the prompt in the plugin settings. The scheduler stores timing and quota counts in `heartbeat-quota-summary/progress.json` under the daemon home. The plugin hands the prompt to the local CLI through a permission-restricted temporary file and removes it after the CLI exits. The watch prompt and any catch-up summary become part of the selected agent's conversation and are sent to its provider when the agent runs.

## Development

```sh
npm ci
npm run typecheck
npm test
```
