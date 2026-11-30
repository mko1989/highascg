extends VSplitContainer
## WO-863 — the Visuals tab (owner 30.10): the canvas (the visual's output, at the chosen screen's aspect) centred at the top,
## under it the work area (visuals_workarea.gd) — 3D (an orbit camera into the same world) or Flow (the audio → parameter graph). The Inspector page
## holds the base parameters and Output; Send publishes the canvas into shm ring `visuals` (WO-743) and plays it on the screen's
## PGM channel (`PLAY ch-layer SHM NAME visuals`, WO-742). Audio: the WO-861 parts in every `audio_fft` WS frame, moved by
## Sync (WO-866, visuals_sync.gd); the page's sensitivity sliders set the box's detectors.

const M := preload("res://features/visuals/visuals_model.gd")
const Flow := preload("res://features/visuals/visuals_flow.gd")
const WorkArea := preload("res://features/visuals/visuals_workarea.gd")
const Page := preload("res://features/visuals/visuals_page.gd")
const Sync := preload("res://features/visuals/visuals_sync.gd")
const Launcher := preload("res://features/visuals/game_launcher.gd")
const Catalog := preload("res://features/visuals/visuals_catalog.gd")
const Mixer := preload("res://features/visuals/visuals_mixer.gd")
const Probes := preload("res://features/visuals/visuals_probes.gd")
const Air := preload("res://features/visuals/visuals_air.gd")
const FcSpec := preload("res://features/visuals/fc_spectrogram.gd")
const ShowCtl := preload("res://features/visuals/visuals_show_ctl.gd")
const ShaderMode := preload("res://features/visuals/visuals_shader_mode.gd")
const CamCtl := preload("res://features/visuals/visuals_camera_ctl.gd")
const Dj := preload("res://features/visuals/visuals_dj.gd")
const Publisher := preload("res://features/shm_out/viewport_publisher.gd")
const InspectorPanel := preload("res://app/inspector_panel.gd")
const AUDIO_STALE_MS := 1000

var slice := {}
var out_vp: SubViewport  # the canvas: the mixer's two decks mixed (WO-877)
var mixer: Mixer
var scene: Node:  # the live deck (visuals_deck.gd, WO-890: the layer stack): params, fire(), errors()
	get:
		return mixer.deck()
var sel := -1  # WO-890: the selected layer (Shift-drops and Sources double-clicks replace it; the 3D view looks into it)
var flow: Flow  # work.flow
var work: WorkArea  # under the canvas: the mode bar (3D, Flow, …) and the picked mode's panel
var page: Page
var publisher: Publisher
var ring_name := M.RING  # dev: --visuals-ring=<name>, so a probe client never writes the operator's ring
var sending := {}  # {channel, layer} while on air
var _buses := {}
var _audio_at := -AUDIO_STALE_MS
var _env := {}
var _sync_state := Sync.new_state()
var _sens_post: SceneTreeTimer
var _sens_want := {}
var _trace := {}
var _canvas: TextureRect
var _shader_list := []  # WO-874: GET /api/shaders rows, fetched once the Shader scene is first used
var _shader_seq := 0
var launcher := Launcher.new()  # WO-876: the Game scene's window
var _game_error := ""
var _shader_cache := {}  # WO-877: id → config, so a look's shader is ready before its fade starts
var show_ctl: ShowCtl  # WO-877/878: looks, autopilot, master, show keys
var cam_ctl: CamCtl  # WO-896: the 3D view's orbit → the output camera ("Drive output"), saved per look
var midi: Node  # WO-900: visuals_midi.gd
var dj: Dj  # WO-908: A/B banks (the PRV view and the bar under the canvas)
var solo: Node  # WO-1051: visuals_solo.gd — stack positions as their own rings (Sources ▸ Live)


func _ready() -> void:
	mixer = Mixer.new()
	add_child(mixer)
	out_vp = mixer.out_vp
	_canvas = TextureRect.new()
	_canvas.texture = out_vp.get_texture()
	_canvas.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_canvas.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	_canvas.custom_minimum_size.y = 240
	_canvas.tooltip_text = "The visual's output — drop a visual from Sources ▸ Visuals here: a new layer on top (Shift: replaces the selected layer); Send (Inspector) puts it on the screen"
	dj = Dj.new(self)  # (its drop targets: the canvas and the PRV view)
	add_child(dj)
	add_child(dj.wrap(_canvas))
	add_to_group("visuals_canvas")  # WO-885: Sources ▸ Visuals double-click
	work = WorkArea.new()
	add_child(work)
	work.add_mode("shader", "Shader", ShaderMode.new(self), "Shader: the selected layer's shader controls · a change recompiles it")  # WO-894
	if Config.args.has("visuals-mode"):  # dev (WO-1000): --visuals-mode=shader opens a mode at launch (box checks without the pointer)
		work.set_mode.call_deferred(str(Config.args["visuals-mode"]))
	mixer.switched.connect(func(_d: Node) -> void: _orbit_world())  # the orbit follows the live deck
	flow = work.flow
	flow.changed.connect(func(g: Dictionary) -> void:
		slice.graph = M.normalize_graph(g)
		_store())
	page = Page.new()
	page.params_changed.connect(func(p: Dictionary) -> void:
		slice.params = M.params_of(p)
		_store())
	page.output_changed.connect(func(o: Dictionary) -> void:
		slice.output = solo.keep(slice.output, o)
		_resize()
		_store())
	page.send_toggled.connect(func(on: bool) -> void: send(on))
	page.ring_toggled.connect(func(on: bool) -> void:
		slice.output.ring = on
		_store()
		_sync_send_ui(_sync_ring()))
	page.layers_changed.connect(func(ls: Array) -> void:  # WO-890: fader, mute, blend, order, ✕ — in place on the live deck
		M.with_layers(slice, ls)
		sel = page.layer_list.sel
		_go(false)
		_store()
		page.set_state(slice, _cm()))
	page.layer_selected.connect(func(i: int) -> void:
		sel = i
		if midi != null and midi.get("clips") != null:
			midi.clips.new_slot = -1  # WO-1047: a picked layer disarms Sel's new slot
		_orbit_world())
	page.visual_dropped.connect(drop_visual)
	page.burst_pressed.connect(func() -> void: mixer.deck_of(mixer.air()).fire())  # WO-908: on the canvas
	show_ctl = ShowCtl.new(self)
	add_child(show_ctl)
	work.add_mode("playlist", "Visual playlist", show_ctl.plist.panel, ShowCtl.PlaylistCtl.HINT)  # WO-895
	cam_ctl = CamCtl.new(self)
	add_child(cam_ctl)
	midi = preload("res://features/visuals/visuals_midi.gd").new(self, _g("Config") != null)  # WO-900: MIDI controller
	add_child(midi)
	page.game_play.connect(_play_game)
	if _g("Config") != null and not _g("Config").args.keys().any(func(k: String) -> bool: return k.begins_with("probe") or k == "check"):
		# the operator's GUI (not a test's tab or a probe client, which would close it on quit): adopt a window left by a restart
		launcher.pid_file = Launcher.expand(Launcher.PID_FILE)
		launcher.adopt()
	var tick := Timer.new()  # WO-876: the game window's state (closed by hand, starting, on the ring)
	tick.wait_time = 1.0
	tick.timeout.connect(_game_status)
	tick.timeout.connect(func() -> void: show_ctl.status())
	add_child(tick)
	tick.start()
	page.sync_changed.connect(func(ms: float) -> void:
		slice.sync = ms
		_store())
	page.sensitivity_changed.connect(_post_sensitivity)
	publisher = Publisher.new()
	add_child(publisher)
	if _g("Config") and _g("Config").args.has("visuals-ring"):
		ring_name = str(_g("Config").args["visuals-ring"])
	solo = preload("res://features/visuals/visuals_solo.gd").new(self)
	if _g("Ws"):
		_g("Ws").on("change", func(d: Variant) -> void: Air.show_cleared(self, d))  # WO-919 F11
		_g("Ws").on("audio_fft", func(d: Variant) -> void:
			_buses = M.buses_of(d)
			mixer.audio_frame(d)
			FcSpec.shared().frame_from_ws(d)  # WO-999: FragCoord's u_audio history
			_audio_at = Time.get_ticks_msec()
			show_ctl.audio(d)
			Sync.observe(_sync_state, d, _buses, _audio_at))
	if _g("Store"):
		_g("Store").project_changed.connect(func(_p: Dictionary) -> void: _load())
		_g("Store").changed.connect(func(path: String, v: Variant) -> void:
			if path == "*" or path == "channelMap":
				_load()
			elif path == "caspar.connection" and v is Dictionary:
				caspar_link(bool(v.get("connected", false))))
	visibility_changed.connect(_on_shown)
	_load()
	_get_sensitivity.call_deferred()
	_on_shown()
	if _g("Config"):  # not under the test runner (it shares user://)
		_resume_send.call_deferred()
	if _g("Config") and _g("Config").args.has("probe-visuals-send"):  # dev: --probe-visuals-send=<screen index>:<seconds>
		(func() -> void: Probes.send(self, str(_g("Config").args["probe-visuals-send"]))).call_deferred()
	if _g("Config") and _g("Config").args.has("probe-visuals-onair"):  # dev: --probe-visuals-onair=<dir> (+ -channel)
		(func() -> void: Probes.onair(self, str(_g("Config").args["probe-visuals-onair"]))).call_deferred()
	if _g("Config") and _g("Config").args.has("probe-visuals-auto"):  # dev: --probe-visuals-auto=<seconds> (WO-878)
		(func() -> void: Probes.autopilot(self, float(_g("Config").args["probe-visuals-auto"]))).call_deferred()
	if _g("Config") and _g("Config").args.has("probe-visuals-shots"):  # dev: --probe-visuals-shots=<dir> (WO-873)
		(func() -> void: Probes.shots(self, str(_g("Config").args["probe-visuals-shots"]))).call_deferred()
	if _g("Config") and _g("Config").args.has("probe-visuals-ring"):  # dev: --probe-visuals-ring=<s>[:scene[:size[:shader]]] (WO-883)
		(func() -> void: Probes.ring(self, str(_g("Config").args["probe-visuals-ring"]))).call_deferred()
	if _g("Config") and _g("Config").args.has("probe-visuals-shaders"):  # dev: --probe-visuals-shaders=<dir> (WO-874)
		(func() -> void: Probes.shaders(self, str(_g("Config").args["probe-visuals-shaders"]))).call_deferred()
	if _g("Config") and _g("Config").args.has("probe-visuals-shader"):  # dev: --probe-visuals-shader=<dir>[:<shader id>] (WO-894)
		(func() -> void: load("res://features/visuals/visuals_probe_shader.gd").run(self, str(_g("Config").args["probe-visuals-shader"]))).call_deferred()
	if _g("Config") and _g("Config").args.has("probe-visuals-playlist"):  # dev: --probe-visuals-playlist=<dir> (WO-895)
		(func() -> void: load("res://features/visuals/visuals_playlist_probe.gd").run(self, str(_g("Config").args["probe-visuals-playlist"]))).call_deferred()
	if _g("Config") and _g("Config").args.has("probe-visuals-orbit"):  # dev: --probe-visuals-orbit=<dir> (WO-896)
		(func() -> void: preload("res://features/visuals/visuals_probe_orbit.gd").run(self, str(_g("Config").args["probe-visuals-orbit"]))).call_deferred()
	if _g("Config") and _g("Config").args.has("probe-midi") and str(_g("Config").args["probe-midi"]) != "off":  # dev: --probe-midi=<dir>[:real] (WO-900); =off: MIDI closed, no script
		(func() -> void: load("res://features/visuals/visuals_midi_probe.gd").run(self, str(_g("Config").args["probe-midi"]))).call_deferred()


func _notification(what: int) -> void:  # WO-891: PREDELETE, not _exit_tree — moving the tab to the second window re-parents it
	if what == NOTIFICATION_PREDELETE:
		launcher.stop()
		if is_instance_valid(page) and not page.is_inside_tree():  # never adopted by the Inspector
			page.free()


## Autoloads by name: the headless test runner has none (the tab still builds there).
func _g(name: String) -> Node:
	return get_tree().root.get_node_or_null(name) if is_inside_tree() else null


func _project() -> Variant:
	return _g("Store").project if _g("Store") else {}


func _cm() -> Variant:
	return _g("Store").get_value("channelMap", {}) if _g("Store") else {}


func _load() -> void:
	slice = M.slice_of(_project())
	flow.set_graph(slice.graph)
	show_ctl.from_slice()
	dj.from_slice()
	_go(false)
	page.set_state(slice, _cm())
	_resize()
	_sync_send_ui(_sync_ring())


## WO-876: open (or close) the picked game's window on the screen this client is on.
func _play_game(on: bool) -> void:
	_game_error = launcher.play(slice.game, get_window().current_screen) if on else ""
	if not on:
		launcher.stop()
	_game_status()


func _game_status() -> void:
	if not slice.layers.any(func(l: Dictionary) -> bool: return l.scene == "game") and not launcher.running():
		return
	var live: bool = scene.scenes().any(func(l: Node3D) -> bool: return l.has_method("live") and l.live())
	var text := _game_error if _game_error != "" else Launcher.ready_error(str(slice.get("game", "")))
	if launcher.running():
		text = ("Playing in its own window — arrows, X = A, Z = B, Enter = Start, Shift = Select; a gamepad works too"
			if live else "Starting the game window…")
	elif text == "":
		text = "Play opens the game in its own window on this screen"
	page.set_game_status(launcher.running(), text)


## WO-877: the slice's layers on stage. Not `force` (WO-890: an edit, a drop): the live deck takes it in place, new and
## removed layers fading over `fade`; `force` (a look): the decks crossfade (visuals_mixer.gd). Shaders are fetched first, so a
## layer never fades in dark.
func _go(force := false) -> void:
	if is_inside_tree():
		get_tree().call_group("visuals_list", "mark_live", slice)  # WO-885: Sources ▸ Visuals highlights what runs
	_shader_seq += 1
	var seq := _shader_seq
	var cfgs := {}
	for l in slice.layers:
		if l.scene == "shader" and str(l.get("shader", "")) != "" and not cfgs.has(l.shader):
			cfgs[l.shader] = await _shader_config(str(l.shader))
			if seq != _shader_seq:
				return  # a newer pick is on its way
	mixer.go(slice.layers, cfgs, slice.fade, force, cam_ctl.pose())  # WO-896: the camera pose goes with the stack
	cam_ctl.from_slice()
	_orbit_world()
	if slice.layers.any(func(l: Dictionary) -> bool: return l.scene == "shader"):
		_shader_status()


## WO-885/890: a Sources ▸ Visuals row dropped on the canvas or the layer list: `target` -1 = a new layer on top, else that
## layer's picture replaced. In place like any edit (unchanged layers keep running); an open game window follows a new ROM.
func drop_visual(payload: Dictionary, target := -1) -> void:
	var game := str(slice.get("game", ""))
	var r := Catalog.apply_drop(slice, payload, target)
	page.layer_list.set_note(r.note)
	if r.index < 0:
		return
	slice = r.slice
	sel = r.index
	page.layer_list.sel = sel
	_go(false)
	_store()
	page.set_state(slice, _cm())
	if launcher.running() and str(slice.get("game", "")) != game:
		_play_game(true)


## WO-890: a Sources ▸ Visuals double-click: replaces the selected layer (the top one when none is), or the first layer.
func run_visual(payload: Dictionary) -> void:
	drop_visual(payload, _target())


func _target() -> int:
	return sel if sel >= 0 and sel < slice.layers.size() else slice.layers.size() - 1


## WO-890: the 3D view's orbit camera looks into the selected layer's world (each layer has its own).
func _orbit_world() -> void:
	if work != null:
		work.look_into(scene.world_of(sel))


## WO-894: the Shader mode's recompile of library shader `id` from its working GLSL; "" or the compile error.
func set_shader_cfg(id: String, cfg: Dictionary) -> String:
	_shader_cache[id] = cfg
	return ShaderMode.recompile(scene, slice.layers, id, cfg)


## WO-874: a library shader's config (GET /api/shaders/:id), cached; null without the box.
func _shader_config(id: String) -> Variant:
	if _shader_cache.has(id):
		return _shader_cache[id]
	var api: Variant = _g("DevicesTarget").box_api if _g("DevicesTarget") else null
	if api == null:
		return null
	var r: Dictionary = await api.get_json("/api/shaders/" + id.uri_encode())
	if not r.get("ok") or not r.get("data") is Dictionary:
		return {"id": id}
	_shader_cache[id] = r.data
	return r.data


## WO-874: the picker's list (fetched once) and why the Shader scene is dark, if it is.
func _shader_status() -> void:
	var api: Variant = _g("DevicesTarget").box_api if _g("DevicesTarget") else null
	if api == null:
		page.set_shader_status("No box connection: the shader library lives on the box.")
		return
	if _shader_list.is_empty():
		var l: Dictionary = await api.get_json("/api/shaders")
		if l.get("ok") and l.get("data") is Dictionary and l.data.get("shaders") is Array:
			_shader_list = l.data.shaders
			page.set_shaders(_shader_list)
	if slice.layers.any(func(l: Dictionary) -> bool: return l.scene == "shader" and str(l.get("shader", "")) == ""):
		page.set_shader_status("Pick a shader: drop one from Sources ▸ Visuals on the layer.")
	else:
		var e: Dictionary = scene.errors()
		page.set_shader_status("" if e.is_empty() else "Shader on layer %d: %s" % [e.keys()[0] + 1, e.values()[0]], e)


func _store() -> void:
	var p: Variant = _project()
	if not p is Dictionary or _g("ProjectSync") == null:
		return
	p["visuals"] = slice.duplicate(true)
	_g("ProjectSync").mark_dirty()


## The canvas renders at the chosen height and the screen's aspect (programResolutions).
func _resize() -> void:
	var cm: Variant = _cm()
	var res: Array = cm.get("programResolutions", []) if cm is Dictionary and cm.get("programResolutions") is Array else []
	var i := int(slice.output.screen)
	var r: Dictionary = res[i] if i < res.size() and res[i] is Dictionary else {}
	mixer.resize(M.render_size(int(slice.output.size), float(r.get("w", 0)), float(r.get("h", 0))))


func _process(delta: float) -> void:
	var live := Time.get_ticks_msec() - _audio_at < AUDIO_STALE_MS
	_trace.clear()
	var buses: Dictionary = Sync.apply(_sync_state, _buses, slice.sync, Time.get_ticks_msec()) if live else M.buses_of(null)
	scene.params = M.evaluate(slice.graph, buses, slice.params, _env, delta, _trace)
	dj.step(buses, delta)
	mixer.step(delta)
	show_ctl.step(delta)
	if work.mode == "flow" and is_visible_in_tree():
		flow.show_levels(_trace)
	work.step()


func _get_sensitivity() -> void:
	var dt := _g("DevicesTarget")
	if dt == null or dt.box_api == null:
		return
	var r: Dictionary = await dt.box_api.get_json("/api/audio/parts-sensitivity")
	if r.get("ok") and r.get("data") is Dictionary and r.data.get("sensitivity") is Dictionary:
		page.set_sensitivity(r.data.sensitivity)


## Slider drags post at most every 250 ms; the last value always goes out.
func _post_sensitivity(map: Dictionary) -> void:
	_sens_want = map
	if _sens_post != null or _g("DevicesTarget") == null:
		return
	_sens_post = get_tree().create_timer(0.25)
	await _sens_post.timeout
	_sens_post = null
	await _g("DevicesTarget").box_api.post_json("/api/audio/parts-sensitivity", _sens_want)


## Shown or publishing (on air or a Live source) → render every frame; otherwise the canvas sleeps.
func _on_shown() -> void:
	var shown := is_visible_in_tree() or publisher.sink != null
	mixer.set_running(shown)
	set_process(shown)
	if InspectorPanel.current == null:
		return
	if is_visible_in_tree():  # publishing keeps the canvas rendering, but the page belongs to this tab only
		InspectorPanel.current.present(page)
	else:
		InspectorPanel.current.release(page)


## "" when this client can write the ring (on the box, with libhshm_sink), else why not.
func can_publish() -> String:
	if _g("DevicesTarget") == null or not _g("DevicesTarget").on_box():
		return "Send works on the box itself (the ring is local shared memory)."
	if not Publisher.available():
		return "libhshm_sink is not loaded (godot/extensions/hshm/build.sh)."
	return ""


func can_send() -> String:
	var why := can_publish()
	if why == "" and page.screen_channel() <= 0:
		return "No screen destination."
	return why


## The output screen's channel rate (programResolutions), the ring's fps.
func _fps() -> int:
	var cm: Variant = _cm()
	var res: Array = cm.get("programResolutions", []) if cm is Dictionary and cm.get("programResolutions") is Array else []
	var i := int(slice.output.screen)
	return int(res[i].get("fps", 50)) if i < res.size() and res[i] is Dictionary else 50


## WO-883: the ring runs while the canvas is a Live source (output.ring) or on air; returns "" or why it could not start.
func _sync_ring() -> String:
	var want: bool = slice.output.get("ring") == true or not sending.is_empty()
	var why := ""
	if want and publisher.sink == null:
		why = can_publish()
		if why == "":
			why = publisher.start(out_vp, ring_name, _fps())
	elif not want and publisher.sink != null:
		publisher.stop()
	solo.sync()
	_on_shown()
	return why if slice.output.get("ring") == true else ""


func send(on: bool) -> void:
	if on and sending.is_empty():
		var why := can_send()
		if why == "" and publisher.sink == null:
			why = publisher.start(out_vp, ring_name, _fps())
		if why == "":
			var ch := page.screen_channel()
			var r: Dictionary = await _g("DevicesTarget").box_api.post_json("/api/play", M.play_body(ch, int(slice.output.layer), ring_name))
			if r.ok:
				sending = {"channel": ch, "layer": int(slice.output.layer)}
				_on_air_mark(sending)
			else:
				why = "PLAY failed: %s" % str(r.get("error", r.get("status", "")))
		_sync_ring()  # a failed Send leaves the ring only when it is a Live source
		_sync_send_ui(why)
	elif not on and not sending.is_empty():
		await _g("DevicesTarget").box_api.post_json("/api/stop", M.stop_body(sending.channel, sending.layer))
		sending = {}
		_on_air_mark({})
		_sync_ring()
		_sync_send_ui("")
	_on_shown()


## WO-880: "on air" survives the client. Send writes on_air_path, Send off removes it; a client started while it exists (a
## crash relaunch by run-client.sh, or a restart) sends again once the box answers — Caspar's shm producer holds the last
## frame meanwhile and takes the new ring on its own. Only Send off ends it.
var on_air_path := "user://visuals_on_air.json"  # a test points it elsewhere


func _on_air_mark(on: Dictionary) -> void:
	if on.is_empty():
		DirAccess.remove_absolute(ProjectSettings.globalize_path(on_air_path))
		return
	var f := FileAccess.open(on_air_path, FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify(on))


func _resume_send() -> void:
	if not FileAccess.file_exists(on_air_path):
		return
	for i in 60:  # the server may still be starting: up to ~2 min
		if not is_inside_tree() or not sending.is_empty():
			return
		if can_send() == "" and _g("Store") and not (_project() as Dictionary).is_empty():
			print("[visuals] on air before this client started — sending again")
			await send(true)
			if not sending.is_empty():
				return
		await get_tree().create_timer(2.0).timeout


## WO-914: PLAY the shm layer again when Caspar's AMCP link comes back (visuals_air.gd); WO-919 F11: a cleared show ends Send.
var _caspar_up := true
var replay_api: Variant = null  # tests: stands in for DevicesTarget.box_api


func caspar_link(up: bool) -> void:
	await Air.caspar_link(self, up)


func _sync_send_ui(why: String) -> void:
	var on := not sending.is_empty()
	var note := why
	if note == "" and on:
		note = "On air: ring %s → ch %d layer %d at %dx%d." % [ring_name, sending.channel, sending.layer, out_vp.size.x, out_vp.size.y]
	elif note == "" and publisher.sink != null:
		note = "Live source shm://%s at %dx%d — drag it from Sources ▸ Live onto a look." % [ring_name, out_vp.size.x, out_vp.size.y]
	elif note == "":
		note = can_send()
	# WO-1138: the stored Live source, not "ring open" (Send holds the main ring open; showing that, a click turned it off again)
	page.set_sending(on, can_send() == "", note, slice.output.get("ring") == true and publisher.sink != null, can_publish() == "")
