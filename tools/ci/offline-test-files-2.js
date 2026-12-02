'use strict'

/** The curated offline CI test bundle, continued (offline-test-files.js reached the 500-line limit). New files here. */
module.exports = [
	'tools/smoke/smoke-wo770-vr-session.test.js',
	'tools/smoke/smoke-wo792-vr-desk-panel.test.js',
	'tools/smoke/smoke-wo796-magicq-show.test.js',
	'tools/smoke/smoke-wo797-fixtures-watch.test.js',
	'tools/smoke/smoke-wo772-media-sent-resync.test.js',
	'tools/smoke/smoke-wo779-hdmi-sinks.test.js',
	'tools/smoke/smoke-wo779-iec958-selected-output.test.js',
	'tools/smoke/smoke-wo781-look-preset-destinations.test.js',
	'tools/smoke/smoke-wo782-preset-recall-one-play-batch.test.js',
	'tools/smoke/smoke-wo784-virtual-channels-not-on-wire.test.js',
	'tools/smoke/smoke-wo785-gdtf-share-recognition.test.js',
	'tools/smoke/smoke-wo787-timeline-preview-and-scrub.test.js',
	'tools/smoke/smoke-wo789-timeline-live-preview.test.js',
	'tools/smoke/smoke-wo798-times-overlay-redraw.test.js',
	'tools/smoke/smoke-wo790-timeline-scrub-pacing.test.js',
	'tools/smoke/smoke-wo802-node-only-links.test.js',
	'tools/smoke/smoke-wo803-pgm-layer-readback.test.js',
	'tools/smoke/smoke-wo804-rig-calibrate.test.js',
	'tools/smoke/smoke-wo764-head-pose-solve.test.js',
	'tools/smoke/smoke-wo765-rig-export-mvr.test.js',
	'tools/smoke/smoke-alsamixer-terminal.test.js',
	'tools/smoke/smoke-wo800-per-layer-audio.test.js',
	'tools/smoke/smoke-wo807-pixel-map.test.js',
	'tools/smoke/smoke-wo807-pixel-map-loopback.test.js',
	'tools/smoke/smoke-wo807-pixel-map-propose.test.js',
	'tools/smoke/smoke-wo805-supervisor-exit-wait.test.js',
	'tools/smoke/smoke-wo805-inventory-once.test.js',
	'tools/smoke/smoke-wo918-server-fixes.test.js',
	'tools/smoke/smoke-wo805-amcp-ready-wake.test.js',
	'tools/smoke/smoke-wo805-apply-nvidia-deferred.test.js',
	'tools/smoke/smoke-wo805-custom-mode-once.test.js',
	'tools/smoke/smoke-wo805-nvidia-sync-display-id.test.js',
	'tools/smoke/smoke-wo805-fast-kill-spares-relaunch.test.js',
	'tools/smoke/smoke-wo811-auth-server-paths.test.js',
	'tools/smoke/smoke-wo811-auth-clients.test.js',
	'tools/smoke/smoke-wo811-template-credentials.test.js',
	'tools/smoke/smoke-wo811-os-password.test.js',
	'tools/smoke/smoke-wo813-look-custom-clip-start.test.js',
	'tools/smoke/smoke-wo813-trim-out-osc-window.test.js',
	'tools/smoke/smoke-wo813-web-clip-trim.test.js',
	'tools/smoke/smoke-wo814-take-order-play-last.test.js',
	'tools/smoke/smoke-cut-ignores-picker-duration.test.js',
	'tools/smoke/smoke-wo818-notchlc-warning.test.js',
	'tools/smoke/smoke-wo822-no-https-proxy.test.js',
	'tools/smoke/smoke-wo821-hardware-hold.test.js',
	'tools/smoke/smoke-wo823-load-from-file-keeps-rig.test.js',
	'tools/smoke/smoke-wo824-import-keeps-open-project.test.js',
	'tools/smoke/smoke-wo918-project-switch.test.js',
	'tools/smoke/smoke-wo919-sweep-followups.test.js',
	'tools/smoke/smoke-wo801-monitor-pair.test.js',
	'tools/smoke/smoke-wo800-web-layer-levels.test.js',
	'tools/smoke/smoke-wo827-web-deck-import-repaint.test.js',
	'tools/smoke/smoke-wo828-timeline-look-take-deviations.test.js',
	'tools/smoke/smoke-wo828-d9-cut-timeline-hold.test.js',
	'tools/smoke/smoke-wo829-timeline-wrap-and-reroute.test.js',
	...require('./offline-test-files-3'), // WO-836: the uncurated-smoke sweep
	'tools/smoke/smoke-wo580-shader-live-speed.test.js',
	'tools/smoke/smoke-wo879-tap-tempo.test.js',
	'tools/smoke/smoke-wo884-fft-follows-routed-slot.test.js',
	'tools/smoke/smoke-wo886-dock-app-working-dir.test.js',
	'tools/smoke/smoke-wo887-live-thumb-session.test.js',
	'tools/smoke/smoke-wo888-caspar-sync-follows-pgm.test.js',
	'tools/smoke/smoke-wo893-pixel-map-smooth.test.js',
	'tools/smoke/smoke-wo897-pixel-map-frame-tick.test.js',
	'tools/smoke/smoke-wo898-audio-only-tiny-mode.test.js',
	'tools/smoke/smoke-wo902-compose-no-foreign-retile.test.js',
	'tools/smoke/smoke-wo903-pointer-confine-spans-operator-heads.test.js',
	'tools/smoke/smoke-wo904-undo-snapshot-off-edit-path.test.js',
	'tools/smoke/smoke-wo905-live-deck-per-screen-scroll.test.js',
	'tools/smoke/smoke-wo907-client-free-running-render.test.js',
	'tools/smoke/smoke-wo908-visuals-ab-banks.test.js',
	'tools/smoke/smoke-wo909-apc40-profile.test.js',
	'tools/smoke/smoke-wo915-pixel-map-bus.test.js',
	'tools/smoke/smoke-wo916-pixel-map-console.test.js',
	'tools/smoke/smoke-wo917-pixel-map-intensity.test.js',
	'tools/smoke/smoke-wo920-operator-gui-monitor-2.test.js',
	'tools/smoke/smoke-wo919-xrandr-unplanned-heads.test.js',
	'tools/smoke/smoke-wo919-web-follows-server-show.test.js',
	'tools/smoke/smoke-wo919-n2-stale-edit-saved.test.js',
	'tools/smoke/smoke-wo922-ingest-utf8-names.test.js',
	'tools/smoke/smoke-wo933-fanout-checks-before-replay.test.js',
	'tools/smoke/smoke-wo962-layer-transport.test.js',
	'tools/smoke/smoke-wo973-clip-speed.test.js',
	'tools/smoke/smoke-wo974-timecode-math.test.js', // WO-974 LTC in/out
	'tools/smoke/smoke-wo974-ltc-lock-chase.test.js',
	'tools/smoke/smoke-wo974-ltc-roundtrip.test.js', // skips without libltc11
	'tools/smoke/smoke-wo1058-ltc-alsa-pacing.test.js', // skips without libltc11
	'tools/smoke/smoke-wo1060-ltc-per-timeline.test.js',
	'tools/smoke/smoke-wo1092-ltc-out.test.js', // WO-1092 LTC out settings, channel share, keeping-up (libltc parts skip)
	'tools/smoke/smoke-wo974-timeline-still-seek.test.js', // Caspar never answers CALL SEEK on an image
	'tools/smoke/smoke-wo975-nvidia-sync-auto.test.js',
	'tools/smoke/smoke-wo1084-next-show-setup.test.js', // WO-1084 screens not plugged in are not started
	'tools/smoke/smoke-wo1085-handover-core.test.js', // WO-1085 Auto follow spot handover
	'tools/smoke/smoke-wo1085-handover-engine.test.js',
	'tools/smoke/smoke-wo1096-npm-licenses.test.js', // WO-1096 npm licence allowlist gate (wetransfert "none" fails)
	'tools/smoke/smoke-wo1096-no-nintendo-template.test.js', // WO-1096: template/mario (Nintendo sprites/sounds) dropped; guard by path and asset hash
	'tools/smoke/smoke-wo1096-iso-redistribution-excludes.test.js', // WO-1096: ISO excludes for what is not ours to ship / host-private + verifier
	'tools/smoke/smoke-wo1096-licence-tree.test.js', // WO-1096 F: COMPLIANCE-ISO truth, stack licence texts, SOURCES.md source offer, verifier + NDI attribution
	'tools/smoke/smoke-wo1096-shader-licences.test.js', // WO-1096 B: every shipped shader carries author/source/licence; manifest; retired ids stay out
	'tools/smoke/smoke-wo1096-lower-thirds-no-gsap.test.js', // WO-1096 D: GSAP removed; lt-tween.js eases/timeline maths, legacy studio-export upgrade
	'tools/smoke/smoke-wo1097-desk-feed.test.js', // WO-1097 desk feed: final fronts' pan/tilt/dimmer to the LD's desk (mirror byte-for-byte, hold, refusals, CSV)
	'tools/smoke/smoke-wo1103-puppet-humans.test.js', // WO-1103 human test puppets: body / walk / own:<slug> API, MIT asset manifest + notices + recipe, never-distributed excludes, Godot wiring
	'tools/smoke/smoke-wo1103-dna-convert.test.js', // WO-1103 MetaHuman DNA → GLB converter against a synthetic stand-in dna module (own data)
	'tools/smoke/smoke-wo1104-drape.test.js', // WO-1104 drape stage object: geometry twin numbers, save path, MVR export + re-import, games' bake + obstacle
	'tools/smoke/smoke-wo1144-gpu-saved-label.test.js', // WO-1144 a saved auto GPU label (live suffix) no longer freezes the rear panel's label
]
