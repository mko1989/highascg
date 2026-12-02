# WO-1144 — Devices: a webpage "as CG" source could not be removed; GPU ports kept a frozen "(no mode)" label
**Area:** godot-client, web-client
**Status: DONE (02.12: Godot suite + smokes; on the box: sli.do source removed through the new ✕, rear panel shows live labels)**

Owner 02.12: "In the gui in devices tab there is stale web source that doesn't want to get away. One of the GPU ports
shows no mode even though it's connected and working."

## Investigation

**Stale web source.**
- Devices → "Add live input" listed `https://wall.sli.do/event/666NHN…&utm_source=slidoadmin (CG)` / `Webpage`.
  It is `config/general.json` `extraLiveSources[0]`: `{type: browser, browserAsCg: true, value: <url>}`. The same row
  was the WO-1134 test case.
- A webpage added "as CG" is not a host channel (`isWebpageHostCandidate` returns false for `browserAsCg`,
  `src/config/host-live-sources.js:36`), so the Devices tab draws no destination card for it.
- `band_rows` (`godot/client/features/devices/live_input_model.gd:336`) lists it in the band with `connectorId: ""`.
  `destinations_panel.gd` disables a band button without a connector.
- The only remove action for a live source is in the host-channel inspector (`host_live_controls.gd` `_remove_live` →
  `HS.remove_live_plan` → `POST /api/device-view {removeExtraLiveSource: {value}}`). A source with no card has no
  inspector, so the GUI had no way to remove it.

**"(no mode)" on a working port.**
- The rear panel showed `DP 0/1 · DP-0 (no mode)` and `DP 6/7 · DP-6`. The live data said otherwise:
  - xrandr: DP-0 connected at 5760x1536@50, DP-6 disconnected;
  - `GET /api/device-view` `live.gpu.displays`: DP-0 resolution 5760x1536.
- Feeding that payload to `gpu_entries.gd` `from_topology` (headless probe) gives `DP 0/1 · DP-0` and `DP 6/7`, which
  is correct.
- The panel instead showed the saved layout prefs. `config/.highascg-state.json` `clientPrefs.gpuLayout`:
  `gpu_p0.label = "DP 0/1 · DP-0 (no mode)"`, `gpu_p3.label = "DP 6/7 · DP-6"`.
- `gpu_layout.gd` `layout_items` saves each row's label as shown, and the shown label carries live state.
  `merge` / the inferred rows then treat any saved label as the operator's own name (`gpu_layout.gd:49, :68`).
  So whatever the ports looked like when the layout was last saved stayed on screen.
- The web client does the same (`client/lib/device-view-gpu-port-merge.js` `saved?.label ? …`).

## What was done

- Godot `live_input_model.gd` `band_rows`: an `extraLiveSources` row with no connector but a value gets
  `removeValue`. This is a Godot-only key; the web-parity golden test drops it before comparing.
- Godot `destinations_panel.gd`:
  - such rows get a ✕ that asks for confirmation, then POSTs the same `removeExtraLiveSource {value}` as the inspector,
    then reloads with `refresh_requested`. A connector-less source has no Caspar channel, so no restart is flagged.
  - The confirm dialog wraps its text (560 px wide), so a long URL no longer widens it off the screen.
- Godot `gpu_layout.gd` `custom_label(saved, pairs)`, and web `customGpuLabel` (`device-view-gpu-port-merge.js`, with
  `labelForTopologyPairs` now exported). A saved label is ignored when it is the auto label for the port's pair: the
  pair label alone, or with ` · <connector>` and an optional ` (no mode)`. Anything else is the operator's own name
  and still wins.

  Why read-side and not stop saving labels: the layout editor saves operator names through the same field, and
  existing saved prefs (this box) needed no migration.
- Tests:
  - `godot/client/tests/test_devices_live_input.gd` `test_band_rows_remove_value` (removeValue rules, the POST, the
    reload-only path);
  - `test_devices_gpu_layout.gd` `test_custom_label_ignores_saved_auto_labels` (rules plus the box's saved prefs
    through `column`);
  - `tools/smoke/smoke-wo1144-gpu-saved-label.test.js` (web helper and both merge paths), added to the curated list.

## What was VERIFIED

- Godot suite: 30141 passed, 0 failed. The new smoke and every GPU-port smoke pass.
- **Box, 02.12** (GUI relaunched on the live tree, Devices tab):
  - Rear panel GPU labels: `DP 0/1 · DP-0`, `DP 2/3 · DP-2`, `DP 4/5 · DP-4`, `DP 6/7` (was `… (no mode)` and
    `DP 6/7 · DP-6`).
  - The sli.do row shows a ✕. Clicking it and confirming (Remove) left `general.json` with `extraLiveSources = []`
    and every other key unchanged; the band reads "No live inputs yet".
  - After the reload-only change: a throwaway CG source `https://example.invalid/wo1144-test-page?…` (added over the
    API) was removed through ✕. The confirm text wraps, the panel reloaded, and "Apply Caspar config (restart)" stayed
    normal (with the first build it turned orange).
- Web client: rebuilt (`npm run build:client`). The web Devices view was not opened in a browser.
