# WO-1136 — DeckLink input START can leave the input dead: re-PLAY races the old producer's teardown
**Area:** video-io, audio, amcp
**Status: DONE (30.11: the race recurred in the soak and the retry recovered it)**

Found by the WO-1135 GUI soak (no owner report). The Audio tab's **START** on a DeckLink input
(`POST /api/audio/inputs/start`, "Start / restart this input's capture") can leave that input with an empty
layer. Its dedicated channel goes black and every look that routes it shows nothing. It stays like that until someone presses START again or
node restarts.

## Investigation

- Soak event `decklink-start` 28.11 08:21:31 UTC (DeckLink 1, x=350). Caspar log
  `~/highascg/log/caspar_2026-11-28.log`, 09:21:31 CET:
  ```
  .314 Received STOP 4-1            → 202 STOP OK
  .315 Received MIXER 4-1 CLEAR     → 202 MIXER OK
  .315 Received PLAY 4-1 DECKLINK 1
  .339 [error] decklink_producer.cpp(578) … DeckLink 8K Pro [1|1080p5000] Could not enable video input.  (EnableVideoInput)
  .359 404 PLAY FAILED
  .808 DeckLink 8K Pro [1|1080p5000] Destroyed.      ← the OLD producer, ~0.5 s after the STOP ack
  ```
  `INFO 4` afterwards: layer 1 foreground `empty`. Caspar threads dropped 249 → 214 (the producer's threads) and stayed
  there.
- The same sequence on the same port at 00:57:41 succeeded: new producer `Initialized` at .786, old one `Destroyed` at
  42.279. Caspar acks STOP before the old producer is torn down (asynchronously, ~0.5 s). Whether the new
  `EnableVideoInput` wins depends on how far that teardown has got. 8 STARTs in the soak, 1 lost.
- `src/audio/live-input-start.js` sends STOP + MIXER CLEAR + PLAY back to back and calls
  `tryPlayDecklinkInput(…, { assumeReleased: true })`. The doc comment in `src/config/routing-setup-decklink-inputs.js`
  claimed the device is "provably free at that point". It is not. A failed PLAY here returned 502 to the client and
  was never added to `_decklinkInputsStatus.failed`, so the 20 s WO-316 retry loop never picked it up either.

## What was done

- `src/audio/live-input-start.js`: after a failed re-PLAY, retry it after 250 / 500 / 1000 / 1500 ms
  (`DECKLINK_REACQUIRE_RETRY_MS`, ~3.25 s total, well past the ~0.5 s teardown). It still uses `assumeReleased: true`,
  so the asserted STOP / CLEAR / PLAY sequence and WO-316's "no INFO probe on a deliberate re-acquire" stay as they were. A
  genuinely dead source (no camera) still reports 502 after the window. Third parameter `opts.retryDelaysMs` lets tests
  run the retries without waiting.
- `src/config/routing-setup-decklink-inputs.js`: corrected the `assumeReleased` doc ("NOT provably free … the caller
  retries").
- `tools/smoke/smoke-live-input-stop-start.test.js`: new cases. (1) The first PLAY fails with 404 and the retry succeeds:
  ok, sequence STOP, CLEAR, PLAY, PLAY. (2) The default retry window is 2–5 s. The dead-source case now runs with zero
  delays and asserts first PLAY + one per delay.

Why retry rather than wait for the old producer to go (INFO polling until the layer is empty): the layer reads `empty`
immediately after STOP while the card is still held. Only the PLAY itself tells whether the card is free.

## What was VERIFIED

- `node --test tools/smoke/smoke-live-input-stop-start.test.js tools/smoke/smoke-wo316-decklink-already-open.test.js`
  31/31. Curated offline suite (`tools/ci/run-offline-tests.js`): 7565 pass, 0 fail, 5 skipped (the ⚠ lines are the
  known WO-983 / WO-986 todos).
- Box 28.11 09:46: node restarted (`kill -TERM` MainPID 3755 → 1513566). Node's startup input setup re-PLAYed
  `4-1 DECKLINK 1` (09:46:09 `Initialized`), then `POST /api/audio/inputs/start {kind:decklink, slot:1}` through the new
  code returned `ok:true` (09:46:13, first PLAY won this time). `INFO 4` layer 1 = `producer decklink, path 1,
  has_signal true`. The WO-1135 soak kept running across the node restart.
- **Recovered on the box, 30.11.** WO-1135 soak START #14 (DeckLink 2, x=438), `~/highascg/log/caspar_2026-11-30.log`:
  ```
  02:03:14.231 Received STOP 5-2 / PLAY 5-2 DECKLINK 2
  02:03:14.239 [error] DeckLink 8K Pro [2|1080p5000] Could not enable video input.
  02:03:14.259 404 PLAY FAILED
  02:03:14.510 Received PLAY 5-2 DECKLINK 2        ← first retry (+250 ms)
  02:03:14.518 DeckLink 8K Pro [2|1080p5000] Initialized
  02:03:14.519 202 PLAY OK
  02:03:14.726 DeckLink 8K Pro [2|1080p5000] Destroyed.   ← the old producer
  ```
  The soak logged no action error. Afterwards `INFO 5` = decklink, path 2, has_signal true. Before the fix this exact sequence
  left DeckLink 1 dead for 85 min (28.11). Since the fix the soak ran 7 STARTs on all three ports: 6 won the first PLAY,
  and 1 lost it and recovered on the first retry (counts from the soak events.jsonl).
