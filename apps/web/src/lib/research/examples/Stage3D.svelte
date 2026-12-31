<script lang="ts">
	/*
	 * The example viewer's 3D stage: a three.js viewport (stage.ts, imported when it opens) with Orbit / Pan / Zoom,
	 * Lit / Wire, an A/B split of two variants under one camera with a divider to drag and each side's measured
	 * number, the renderer's numbers (fps, draw calls, triangles), an axes gizmo, and a timeline when the scene has
	 * animation clips. Without WebGL it says so. The engine is made here, from its canvas, and disposed with it:
	 * the params come in by props, compile errors go out by `onshader`.
	 */
	import { untrack } from "svelte";
	import { EmptyState, Icon } from "@yard/shared/ui";
	import { formatMeasurement, measurementsFor, type ExampleManifest, type ExampleVariant } from "./manifest.ts";
	import type { Resolved } from "./sources.ts";
	import { createStage, webglAvailable, type GizmoAxis, type SideParams, type Stage, type StageMode, type StageStats, type StageTool } from "./stage.ts";

	interface Props {
		manifest: ExampleManifest;
		/** The variants it can compare; two or more offer the A/B split. */
		variants: ExampleVariant[];
		/** What each variant draws, by its id (stage sources, or why not yet). */
		sources: Record<string, Resolved>;
		/** Each variant's values, by its id. */
		params: Record<string, SideParams>;
		onshader?: (errors: string[]) => void;
		/** Narrow: the tools keep their icons only. */
		compact?: boolean;
	}

	let { manifest, variants, sources, params, onshader, compact = false }: Props = $props();

	let canvas = $state<HTMLCanvasElement>(); // ui-state: the viewport's canvas element
	let view = $state<HTMLDivElement>(); // ui-state: the stage element, for its size and colours
	let width = $state(0); // ui-state: the viewport's size, for the renderer
	let height = $state(0); // ui-state: the viewport's size, for the renderer
	let stage = $state<Stage | null>(null); // ui-state: the viewport's engine, made from its canvas
	let nogl = $state(false); // ui-state: this browser draws no WebGL
	let failure = $state<string | null>(null); // ui-state: why the scene did not load
	let loading = $state(true); // ui-state: the scene is loading
	let tool = $state<StageTool>("orbit"); // ui-state: what a drag does
	let mode = $state<StageMode>("lit"); // ui-state: Lit or Wire
	let ab = $state(true); // ui-state: the A/B split is on
	let split = $state(0.5); // ui-state: where the divider is
	let stats = $state<StageStats | null>(null); // ui-state: the renderer's last numbers
	let axes = $state<GizmoAxis[]>([]); // ui-state: the gizmo as the camera sees it
	let clips = $state<{ name: string; duration: number }[]>([]); // ui-state: the scene's animation clips
	let clip = $state(0); // ui-state: the clip on the timeline
	let time = $state(0); // ui-state: where the clip is
	let playing = $state(false); // ui-state: the clip plays

	const canSplit = $derived(variants.length >= 2);
	/** Too narrow for the tools' names. */
	const tight = $derived(compact || (width > 0 && width < 560));
	const left = $derived(variants[0]);
	const right = $derived(canSplit && ab ? variants[1] : undefined);
	const duration = $derived(clips[clip]?.duration ?? 0);

	const headline = (v: ExampleVariant | undefined) => {
		const x = v ? measurementsFor(manifest, v.id)[0] : undefined;
		return x ? formatMeasurement(x) : "";
	};

	// The engine, made once the canvas is there; gone with it.
	$effect(() => {
		const el = canvas;
		if (!el) return;
		if (!webglAvailable()) {
			nogl = true;
			return;
		}
		let gone = false;
		let made: Stage | null = null;
		createStage(el, {
			onstats: (s) => (stats = s),
			onclips: (list) => {
				clips = list;
				clip = 0;
			},
			ontime: (t, p) => {
				time = t;
				playing = p;
			},
			onshader: (errors) => onshader?.(errors),
			ongizmo: (a) => (axes = a),
		}).then(
			(s) => {
				if (gone) return s.dispose();
				made = s;
				stage = s;
			},
			(err: unknown) => {
				nogl = true;
				failure = (err as Error)?.message ?? null;
			},
		);
		return () => {
			gone = true;
			made?.dispose();
			stage = null;
		};
	});

	// Colours from the stage's own tokens (a dark island): the clear colour and the wire.
	$effect(() => {
		if (!stage || !view) return;
		const css = getComputedStyle(view);
		stage.setColors({ background: css.getPropertyValue("--sunken") || css.getPropertyValue("--bg"), wire: css.getPropertyValue("--accent") });
	});

	$effect(() => {
		if (stage && width && height) stage.resize(width, height);
	});

	// A new example or variant pair loads again; a param only changes what is there.
	const sa = $derived(left ? sources[left.id] : undefined);
	const sb = $derived(right ? sources[right.id] : undefined);
	$effect(() => {
		const s = stage;
		const a = sa;
		const b = sb;
		if (!s || !a) return;
		onshader?.([]);
		if (a.state === "error" || b?.state === "error") {
			failure = a.state === "error" ? a.error : b?.state === "error" ? b.error : null;
			loading = false;
			return;
		}
		if (a.state !== "ok" || (b && b.state !== "ok")) {
			loading = true;
			return;
		}
		failure = null;
		loading = true;
		const p = untrack(() => [params[left!.id]!, right ? (params[right.id] ?? null) : null] as [SideParams, SideParams | null]);
		s.load(a.source, b?.state === "ok" ? b.source : null, p).then(
			() => (loading = false),
			(err: unknown) => {
				loading = false;
				failure = `It did not load: ${(err as Error)?.message ?? err}`;
			},
		);
	});

	$effect(() => {
		if (!stage || !left) return;
		const pa = params[left.id];
		if (pa) stage.setParams([pa, right ? (params[right.id] ?? null) : null]);
	});
	$effect(() => stage?.setMode(mode));
	$effect(() => stage?.setTool(tool));
	$effect(() => stage?.setSplit(right ? split : 1));

	function drag(event: PointerEvent) {
		const box = view?.getBoundingClientRect();
		const handle = event.currentTarget as HTMLElement;
		if (!box) return;
		handle.setPointerCapture(event.pointerId);
		const move = (e: PointerEvent) => (split = Math.min(0.95, Math.max(0.05, (e.clientX - box.left) / box.width)));
		const up = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", up);
			handle.removeEventListener("pointercancel", up);
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", up);
		handle.addEventListener("pointercancel", up);
	}
	function splitKey(event: KeyboardEvent) {
		const by = event.shiftKey ? 0.1 : 0.02;
		if (event.key === "ArrowLeft") split = Math.max(0.05, split - by);
		else if (event.key === "ArrowRight") split = Math.min(0.95, split + by);
		else if (event.key === "Home") split = 0.5;
		else return;
		event.preventDefault();
	}

	const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
	const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e4 ? `${Math.round(n / 1e3)} k` : String(n));
	const AXIS_TONE = { x: "var(--danger)", y: "var(--success)", z: "var(--info)" } as const;
	const TOOLS: { id: StageTool; label: string; icon: "rotate-ccw" | "move" | "zoom-in" }[] = [
		{ id: "orbit", label: "Orbit", icon: "rotate-ccw" },
		{ id: "pan", label: "Pan", icon: "move" },
		{ id: "zoom", label: "Zoom", icon: "zoom-in" },
	];
</script>

<div class="view" data-theme="dark" bind:this={view} bind:clientWidth={width} bind:clientHeight={height} data-example-stage data-split={right ? "" : undefined}>
	{#if nogl}
		<div class="empty">
			<EmptyState size="page" icon="box" title="This browser cannot draw 3D" data={{ "data-example-nogl": "" }}>
				WebGL is off or missing here, so the scene cannot be shown. Its numbers and files are in the inspector; open it in a browser with hardware graphics to look around it.{#if failure}<br /><span class="p-c3">{failure}</span>{/if}
			</EmptyState>
		</div>
	{:else}
		<canvas bind:this={canvas} class="gl" aria-label="{manifest.title}: drag to {tool}, scroll to zoom"></canvas>

		<div class="tools">
			<div class="glass" role="group" aria-label="Drag to">
				{#each TOOLS as t (t.id)}
					<button type="button" aria-pressed={tool === t.id} title={t.label} aria-label={t.label} onclick={() => (tool = t.id)}><Icon name={t.icon} size={14} />{#if !tight}{t.label}{/if}</button>
				{/each}
			</div>
			<div class="glass" role="group" aria-label="Shading">
				<button type="button" aria-pressed={mode === "lit"} onclick={() => (mode = "lit")}>Lit</button>
				<button type="button" aria-pressed={mode === "wire"} onclick={() => (mode = "wire")}>Wire</button>
			</div>
			{#if canSplit}
				<div class="glass" role="group" aria-label="Compare">
					<button type="button" aria-pressed={ab} title="Two variants side by side" aria-label="A/B split" onclick={() => (ab = !ab)}><Icon name="columns-2" size={14} />{#if !tight}A/B{/if}</button>
				</div>
			{/if}
			<div class="glass end">
				<button type="button" title="Reset the view" aria-label="Reset the view" onclick={() => stage?.resetView()}><Icon name="refresh-cw" size={14} /></button>
				<button type="button" title="Full screen" aria-label="Full screen" onclick={() => view?.requestFullscreen?.()}><Icon name="maximize-2" size={14} /></button>
			</div>
		</div>

		{#if right && left}
			<span class="abl" style:left="12px" data-side="a">{left.label}{#if headline(left)}<b class="p-num">{headline(left)}</b>{/if}</span>
			<span class="abl" style:right="12px" data-side="b">{right.label}{#if headline(right)}<b class="p-num">{headline(right)}</b>{/if}</span>
			<div class="divider" style:left="{split * 100}%" style:bottom={clips.length ? "48px" : "0"}>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
				<div
					tabindex="0"
					class="knob"
					role="separator"
					aria-orientation="vertical"
					aria-label="Divider between {left.label} and {right.label}"
					aria-valuenow={Math.round(split * 100)}
					aria-valuemin={5}
					aria-valuemax={95}
					onpointerdown={drag}
					onkeydown={splitKey}
				></div>
			</div>
		{/if}

		{#if loading || failure}
			<div class="state" data-example-state={failure ? "error" : "loading"}>
				{#if failure}<Icon name="circle-alert" size={16} /><span>{failure}</span>{:else}<Icon name="loader-circle" size={16} class="p-i spin" /><span>Loading the scene…</span>{/if}
			</div>
		{/if}

		<div class="hud p-mono" data-example-hud aria-live="off" style:bottom={clips.length ? "50px" : "10px"}>
			<span>{stats ? `${stats.fps} fps` : "– fps"}</span>
			<span>{stats ? `${stats.calls} draw calls · ${count(stats.triangles)} tris` : "measuring…"}</span>
		</div>

		<svg class="gizmo" viewBox="0 0 54 54" aria-hidden="true" style:bottom={clips.length ? "50px" : "10px"}>
			{#each [...axes].sort((p, q) => Number(q.back) - Number(p.back)) as a (a.axis)}
				<line x1="27" y1="27" x2={27 + a.x * 18} y2={27 + a.y * 18} stroke={AXIS_TONE[a.axis]} stroke-width="2" opacity={a.back ? 0.45 : 1} />
				<circle cx={27 + a.x * 18} cy={27 + a.y * 18} r="4.5" fill={AXIS_TONE[a.axis]} opacity={a.back ? 0.45 : 1} />
				<text x={27 + a.x * 18} y={27 + a.y * 18 + 2.5} text-anchor="middle" font-size="7" class="ax">{a.back ? "" : a.axis}</text>
			{/each}
		</svg>

		{#if clips.length}
			<div class="time" data-example-timeline>
				<button type="button" class="play" aria-label={playing ? "Pause" : "Play"} onclick={() => (playing ? stage?.pause() : stage?.play())}><Icon name={playing ? "pause" : "play"} size={14} /></button>
				{#if clips.length > 1}
					<select class="p-select clipsel" aria-label="Clip" value={clip} onchange={(e) => ((clip = Number(e.currentTarget.value)), stage?.setClip(clip))}>
						{#each clips as c, i (i)}<option value={i}>{c.name}</option>{/each}
					</select>
				{:else}
					<span class="p-ell name">{clips[0]?.name}</span>
				{/if}
				<input class="p-range bar" type="range" min="0" max={duration || 1} step="0.01" value={duration ? time % duration : 0} style:--v="{duration ? ((time % duration) / duration) * 100 : 0}%" aria-label="Time" oninput={(e) => stage?.seek(Number(e.currentTarget.value))} />
				<span class="p-mono p-num t">{clock(duration ? time % duration : 0)} / {clock(duration)}</span>
			</div>
		{/if}
	{/if}
</div>

<style>
	.view {
		position: relative;
		flex: 1;
		min-height: 320px;
		border-radius: var(--r-3);
		overflow: hidden;
		background: var(--sunken);
		box-shadow: inset 0 0 0 1px var(--line);
		color: var(--text);
		user-select: none;
	}
	.gl {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
		touch-action: none;
	}
	.empty {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		padding: var(--s5);
	}
	.tools {
		z-index: 1;
		position: absolute;
		left: 10px;
		top: 10px;
		right: 10px;
		display: flex;
		gap: var(--s2);
		align-items: center;
		flex-wrap: wrap;
		pointer-events: none;
	}
	.glass,
	.abl,
	.hud,
	.time,
	.state {
		background: color-mix(in srgb, var(--bg) 78%, transparent);
		box-shadow: inset 0 0 0 1px var(--line);
		border-radius: var(--r-3);
	}
	.glass {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 2px;
		font-size: var(--text-sm);
		pointer-events: auto;
	}
	.glass.end {
		margin-left: auto;
	}
	.glass button,
	.play {
		all: unset;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 24px;
		padding: 0 8px;
		border-radius: var(--r-2);
		cursor: pointer;
		white-space: nowrap;
		color: var(--text-2);
	}
	.glass button:hover,
	.play:hover {
		background: var(--hover);
		color: var(--text);
	}
	.glass button[aria-pressed="true"] {
		background: color-mix(in srgb, var(--text) 16%, transparent);
		color: var(--text);
	}
	.glass button:focus-visible,
	.play:focus-visible,
	.knob:focus-visible {
		outline: var(--focus-ring, 2px solid var(--accent));
		outline-offset: 1px;
	}
	.abl {
		position: absolute;
		top: 46px;
		display: inline-flex;
		gap: var(--s1);
		align-items: center;
		height: 22px;
		padding: 0 var(--s2);
		font-size: var(--text-sm);
		pointer-events: none;
	}
	.abl b {
		font-weight: var(--w-strong);
	}
	.divider {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 2px;
		margin-left: -1px;
		background: var(--text);
	}
	.knob {
		all: unset;
		position: absolute;
		top: 50%;
		left: -9px;
		width: 20px;
		height: 20px;
		margin-top: -10px;
		border-radius: 50%;
		background: var(--text);
		box-shadow: var(--shadow-2);
		cursor: ew-resize;
		touch-action: none;
	}
	.state {
		position: absolute;
		left: 50%;
		top: 50%;
		transform: translate(-50%, -50%);
		display: inline-flex;
		gap: var(--s2);
		align-items: center;
		max-width: 80%;
		padding: var(--s2) var(--s3);
		font-size: var(--text-sm);
	}
	.state :global(.p-i) {
		flex: none;
	}
	.hud {
		z-index: 1;
		position: absolute;
		left: 10px;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: var(--s1) var(--s2);
		font-size: var(--text-sm);
		line-height: 1.45;
		color: var(--text-2);
		pointer-events: none;
	}
	.gizmo {
		position: absolute;
		right: 12px;
		width: 54px;
		height: 54px;
		pointer-events: none;
	}
	.ax {
		font-family: var(--font-mono);
		font-weight: var(--w-strong);
		fill: var(--bg);
	}
	.time {
		z-index: 1;
		position: absolute;
		left: 10px;
		right: 10px;
		bottom: 10px;
		display: flex;
		align-items: center;
		gap: var(--s3);
		height: 32px;
		padding: 0 var(--s2);
		font-size: var(--text-sm);
	}
	.name {
		max-width: 160px;
	}
	.clipsel {
		max-width: 160px;
	}
	.bar {
		flex: 1;
		min-width: 60px;
	}
	.t {
		color: var(--text-2);
		white-space: nowrap;
	}
</style>
