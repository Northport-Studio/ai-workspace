<script lang="ts">
	/*
	 * A 3D model file where a file shows (Files, an attachment, a reply): a card with its name, what it is and
	 * "View in 3D". The viewport (`ModelView`, the research examples' engine) and three.js are imported only then, so a
	 * conversation with a model in it costs nothing until it is opened; `open` starts it open (the Files inspector).
	 */
	import type { Component } from "svelte";
	import { Button, Icon } from "@yard/shared/ui";
	import { modelLabel, type ModelFormat } from "./model-file.ts";

	interface Props {
		src: string;
		format: ModelFormat;
		name: string;
		/** Where the file opens in the app (Files), beside "View in 3D". */
		href?: string | null;
		/** Start with the viewport open. */
		open?: boolean;
		height?: number;
		compact?: boolean;
	}

	let { src, format, name, href = null, open = false, height = 280, compact = false }: Props = $props();

	type ViewProps = { src: string; format: ModelFormat; name: string; height?: number; compact?: boolean };
	let View = $state<Component<ViewProps> | null>(null); // ui-state: the viewport component, once it is imported
	let opening = $state(false); // ui-state: the viewport is being imported
	let failed = $state<string | null>(null); // ui-state: the viewport could not be imported

	function show() {
		if (View || opening) return;
		opening = true;
		import("./ModelView.svelte").then(
			(m) => {
				View = m.default as Component<ViewProps>;
				opening = false;
			},
			(err: unknown) => {
				failed = (err as Error)?.message ?? "The 3D viewer could not be loaded.";
				opening = false;
			},
		);
	}

	$effect(() => {
		if (open) show();
	});
</script>

<div class="model" data-model-preview={format} data-model-open={View ? "" : undefined}>
	{#if View}
		<View {src} {format} {name} {height} {compact} />
	{/if}
	<div class="row">
		<span class="tile"><Icon name="box" size={16} /></span>
		<span class="words">
			<span class="name p-ell">{name}</span>
			<span class="p-c3 p-sm">{failed ?? modelLabel(format)}</span>
		</span>
		{#if !View}<Button size="sm" icon="eye" loading={opening} onclick={show} data-model-open-button>View in 3D</Button>{/if}
		{#if href}<Button size="sm" variant="ghost" icon="arrow-up-right" {href}>Open</Button>{/if}
	</div>
</div>

<style>
	.model {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		width: 100%;
		max-width: 560px;
		min-width: 0;
		padding: var(--s2);
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	/* On a narrow column the buttons go under the name rather than squeeze it. */
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
	}
	.tile {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		border-radius: var(--r-2);
		background: var(--sunken);
		color: var(--text-2);
	}
	.words {
		display: flex;
		flex: 1 1 140px;
		white-space: nowrap;
		flex-direction: column;
		min-width: 0;
	}
	.name {
		font-weight: var(--w-strong);
		font-size: var(--text-md);
	}
</style>
