# WO-1138 — Visuals: with Send on, the Live source switch cannot be turned back on
**Area:** godot-client
**Status: DONE (30.11.26 — Godot suite 30126 / 0, new assert mutation-checked; box: the switch read off on air, one click brought Live source and rings L2–L4 back)**

Found by the [WO-1137](./1137_WO_caspar_leak_gui_soak_visuals_shm.md) soak setup (no owner report).

## Investigation

- Live source ON, solo routes L2–L4, Send ON (ch 2 layer 1). The driver clicked Live source off, waited, and clicked it
  again. Afterwards the switch showed ON. The project, though, had `output.ring: false`, `/dev/shm` held only
  `highascg-visuals`, and Caspar's `visuals-L2..L4` layers were `signal false`.
- `visuals_tab.gd` `_sync_send_ui()` passed `publisher.sink != null` as the switch state (`visuals_page.gd`
  `set_sending(…, ring, …)` sets `_ring.button_pressed` quietly). Send keeps the main ring open whatever Live source says
  (`_sync_ring()`: `want = output.ring or sending`). So after a click turned Live source off, the switch was set back to
  pressed at once. The next click un-pressed it, which emits `toggled(false)` again. On air the switch could never turn
  Live source on: the layer rings stayed closed and any look playing them stayed empty until Send was turned off.

## What was done

- `godot/client/features/visuals/visuals_tab.gd` `_sync_send_ui()`: the switch shows the stored setting, i.e.
  `slice.output.ring == true and publisher.sink != null`. Off without a sink still shows off, with the reason in the
  note, as before.
- `godot/client/tests/test_visuals_model.gd` `test_tab_builds_headless`: a fake sink with Send on.
  - `ring` false → the switch reads off.
  - `ring` true → the switch reads on.

## What was VERIFIED

- Godot suite `run-client.sh --test`: 30126 passed, 0 failed. With the fix reverted: 30125 / 1, and the failure is
  `Send on + Live source off: the switch shows off (WO-1138)`.
- Box, GUI relaunched on the fix with Send resumed (WO-880):
  - The switch showed off, matching `ring:false`.
  - One click: switch on, `output.ring: true`, rings `visuals`, `-L2`, `-L3`, `-L4` back in `/dev/shm`.
  - The soak driver's `visLive` (off 5–40 s → on): switch on, all 4 rings back. `INFO 2` had all shm layers at
    `signal true`.
