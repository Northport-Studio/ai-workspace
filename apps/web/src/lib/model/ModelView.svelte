<script lang="ts">
	/*
	 * One 3D model, drawn by the research examples' viewport engine (`research/examples/stage.ts`, which imports
	 * three.js and its loaders only when it is made): Orbit / Pan / Zoom, Lit / Wire, Reset and Full screen, on the
	 * same dark island as the example viewer. Without WebGL it says so. `ModelPreview` imports this component only
	 * when a model is opened, so none of it is in the bundle of a page that shows none.
	 */
	import { EmptyState, Icon } from "@yard/shared/ui";
	import { createStage, webglAvailable, type Stage, type StageMode, type StageTool } from "#lib/research/examples/stage.ts";
	import { modelSource, type ModelFormat } from "./model-file.ts";

	interface Props {
		/** Where the model's bytes load from (a file address or a blob URL). */
		src: string;
		format: ModelFormat;
		name: string;
		/** The viewport's height in pixels. */
		height?: number;
		/** Narrow: the tools keep their icons only. */
		compact?: boolean;
	}

	let { src, format, name, height = 320, compact = false }: Props = $props();

	let canvas = $state<HTMLCanvasElement>(); // ui-state: the viewport's canvas element
	let view = $state<HTMLDivElement>(); // ui-state: the stage element, for its size and colours
	let width = $state(0); // ui-state: the viewport's size, for the renderer
	let tall = $state(0); // ui-state: the viewport's size, for the renderer
	let stage = $state<Stage | null>(null); // ui-state: the viewport's engine, made from its canvas
	let nogl = $state(false); // ui-state: this browser draws no WebGL
	let failure = $state<string | null>(null); // ui-state: why the model did not load
	let loading = $state(true); // ui-state: the model is loading
	let tool = $state<StageTool>("orbit"); // ui-state: what a drag does
	let mode = $state<StageMode>("lit"); // ui-state: Lit or Wire

	const tight = $derived(compact || (width > 0 && width < 420));

	$effect(() => {
		const el = canvas;
		if (!el) return;
		if (!webglAvailable()) {
			nogl = true;
			return;
		}
		let gone = false;
		let made: Stage | null = null;
		createStage(el).then(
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

	$effect(() => {
		if (!stage || !view) return;
		const css = getComputedStyle(view);
		stage.setColors({ background: css.getPropertyValue("--sunken") || css.getPropertyValue("--bg"), wire: css.getPropertyValue("--accent") });
	});
	$effect(() => {
		if (stage && width && tall) stage.resize(width, tall);
	});
	$effect(() => {
		const s = stage;
		if (!s) return;
		loading = true;
		failure = null;
		s.load(modelSource(format, src), null, [{ values: {}, uniforms: {} }, null]).then(
			() => (loading = false),
			(err: unknown) => {
				loading = false;
				failure = `It did not load: ${(err as Error)?.message ?? err}`;
			},
		);
	});
	$effect(() => stage?.setMode(mode));
	$effect(() => stage?.setTool(tool));

	const TOOLS: { id: StageTool; label: string; icon: "rotate-ccw" | "move" | "zoom-in" }[] = [
		{ id: "orbit", label: "Orbit", icon: "rotate-ccw" },
		{ id: "pan", label: "Pan", icon: "move" },
		{ id: "zoom", label: "Zoom", icon: "zoom-in" },
	];
</script>

<div class="view" data-theme="dark" style:height="{height}px" bind:this={view} bind:clientWidth={width} bind:clientHeight={tall} data-model-view={format}>
	{#if nogl}
		<div class="empty">
			<EmptyState size="sm" icon="box" title="This browser cannot draw 3D" data={{ "data-model-nogl": "" }}>
				WebGL is off or missing here. Download the file to open it in a 3D app.{#if failure}<br /><span class="p-c3">{failure}</span>{/if}
			</EmptyState>
		</div>
	{:else}
		<canvas bind:this={canvas} class="gl" aria-label="{name}: drag to {tool}, scroll to zoom"></canvas>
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
			<div class="glass end">
				<button type="button" title="Reset the view" aria-label="Reset the view" onclick={() => stage?.resetView()}><Icon name="refresh-cw" size={14} /></button>
				<button type="button" title="Full screen" aria-label="Full screen" onclick={() => view?.requestFullscreen?.()}><Icon name="maximize-2" size={14} /></button>
			</div>
		</div>
		{#if loading || failure}
			<div class="state" data-model-state={failure ? "error" : "loading"}>
				{#if failure}<Icon name="circle-alert" size={16} /><span>{failure}</span>{:else}<Icon name="loader-circle" size={16} class="p-i spin" /><span>Loading the model…</span>{/if}
			</div>
		{/if}
	{/if}
</div>

<style>
	.view {
		position: relative;
		width: 100%;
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
		padding: var(--s3);
	}
	.tools {
		z-index: 1;
		position: absolute;
		left: 8px;
		top: 8px;
		right: 8px;
		display: flex;
		gap: var(--s1);
		align-items: center;
		flex-wrap: wrap;
		pointer-events: none;
	}
	.glass,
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
	.glass button {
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
	.glass button:hover {
		background: var(--hover);
		color: var(--text);
	}
	.glass button[aria-pressed="true"] {
		background: color-mix(in srgb, var(--text) 16%, transparent);
		color: var(--text);
	}
	.glass button:focus-visible {
		outline: var(--focus-ring, 2px solid var(--accent));
		outline-offset: 1px;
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
</style>
