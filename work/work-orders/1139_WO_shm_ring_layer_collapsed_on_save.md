# WO-1139 — Look layers playing a shm ring break after a save: shm://visuals stored as shm:/visuals → 404 on take
**Area:** engine, media
**Status: DONE (30.11.26 — fixed at save and at playback; SOAK visuals takes play again on the box)**

Found by the [WO-1137](./1137_WO_caspar_leak_gui_soak_visuals_shm.md) soak (no owner report). Affects every look with a Visuals ring
layer (WO-883 `shm://visuals`, WO-1051 `shm://visuals-L<n>`).

## Investigation

- 3 h check-in screenshot (30.11 12:53): Live tab banner `TAKE ⚠ 4 command(s) failed during take — first: LOADBG 3-10
  SHM:/VISUALS → 404 LOADBG FAILED`. SOAK visuals was staged and PRV was black.
- Caspar log `~/highascg/log/caspar_2026-11-30.log`:
  - 11:45–12:10: every SOAK visuals stage / take sent `LOADBG 3-10 SHM NAME visuals …` and played.
  - From 12:15: `CINF SHM:/VISUALS` + `LOADBG 3-10 SHM:/VISUALS IN 0` → `[error] File not found.` / `404 LOADBG FAILED`,
    4 per stage (one per ring layer). 60 failures by 12:52.
- The stored look already held `{"type":"shm","value":"shm:/visuals"}`, with one slash. Older autosaves show the same
  damage: `projects/narvil.json` and `mhp_harder.json` hold `shm:/visuals`. So this is not new; any project that played
  the Visuals canvas from a look was affected.
- Cause: `src/media/project-media-root.js` `normalizeSourceRef()`, which runs on every project persist
  (`src/engine/project-scenes.js:318` `normalizeProjectMediaRefs`). It skips a fixed list of URL schemes (`https?|rtsp|…|route`),
  and `shm:` was not on it. So a ring value went through `normalizeMediaIdForProject` → `normalizeMediaIdKey`
  (`local-media-paths.js:64`, `.replace(/\/+/g, '/')`) and `shm://visuals` became `shm:/visuals`.
  - Playback checks `^shm://` in two places: `caspar-cls-id.js:28` (WO-744 kept the `//` there for this very reason) and
    `amcp-command-plan.js:34`. The collapsed value matched neither, so it was resolved as a media file. Uppercased by the
    CLS id, it became `SHM:/VISUALS`.
  - Takes worked until the in-memory project was replaced by a persisted (normalized) copy, which happened at 12:15.
- The same scheme list is missing `shm` in `expandMediaIdToMediaRoot` (cluster media needs) and in
  `media-reference-rewrite.js` `URL_LIKE` (media rename / gather).

## What was done

- `src/media/project-media-root.js` `normalizeSourceRef()`:
  - `shm:` values are left alone.
  - A value already collapsed (`^shm:/+<name>$`) gets its `//` back. Healing on save repairs old projects on their next
    autosave, so nobody has to rebuild a look.
- `expandMediaIdToMediaRoot()`: a `shm:` value is returned as is.
- `src/media/media-reference-rewrite.js`: `URL_LIKE` now includes `shm`, so a ring is never treated as a media reference.
- Healing on save was not enough by itself. The project file healed at 13:15, but takes at 13:17 still sent
  `SHM:/VISUALS`: `take-look` reads the look from the live deck's `sceneSnapshots` (`resolveLiveSceneById`), and the
  client keeps pushing its own copy there, still collapsed. So playback accepts the collapsed form too:
  - `src/media/caspar-cls-id.js` `resolveClipForAmcpLoad()`: `shm:/<name>` → `shm://<name>`, before the media-file lookup.
  - `src/engine/scene-native-fill.js`: no CINF for `shm:/` (it was `shm://` only, so it went out as `CINF SHM:/VISUALS`).
- `amcp-command-plan.js` stays strict (`shm://` only): every caller resolves the clip first.
- `tools/smoke/smoke-wo744-shm-sources.test.js`: `resolveClipForAmcpLoad('shm:/vj')` → `shm://vj`, and the plan for a collapsed
  `shm:/vj-L2` is `LOADBG 1-20 SHM NAME vj-L2`. The source-text pin on the CINF skip now matches `shm:/`.
- `tools/smoke/smoke-project-media-root.test.js`: new case. `normalizeProjectMediaRefs` keeps `shm://visuals`, heals
  `shm:/visuals-L2` → `shm://visuals-L2`, and still makes a media id project-relative. `expandMediaIdToMediaRoot('shm://visuals')`
  returns it unchanged.

## What was VERIFIED

- `node --test tools/smoke/smoke-project-media-root.test.js`: 10/10. With the old `project-media-root.js`, the new case
  fails.
- `smoke-wo744-shm-sources.test.js` + `smoke-project-media-root.test.js`: 13/13. With the old `caspar-cls-id.js` 1 fails,
  and with the old `scene-native-fill.js` 1 fails.
- Box, save side: node restarted 30.11 12:55:17 (MainPID 1513566 → 3266911). The first autosave after that (13:15:59) wrote
  `shm://visuals`, `-L2`, `-L3`, `-L4` back into SOAK visuals, in both `/api/project` and
  `projects/_autosave/90c_pgrp_hilton_wawer.json`.
- Box, playback side: node restarted 13:19:21 (→ 3314620), then `POST /api/scene/take-look` SOAK visuals → preview.
  Caspar log: `LOADBG 3-10 SHM NAME visuals`, `3-11 … visuals-L4`, `3-12 … visuals-L3`, `3-13 … visuals-L2`, then PLAY ×4, no
  404. `INFO 3`: the 4 layers report `visuals…` with `signal true`.
