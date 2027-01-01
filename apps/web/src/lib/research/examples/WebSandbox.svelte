<script lang="ts" module>
	export type Device = "phone" | "tablet" | "desktop";
	export const DEVICE_WIDTH: Record<Device, number> = { phone: 390, tablet: 768, desktop: 1280 };
</script>

<script lang="ts">
	/*
	 * A `web` example: its variants side by side (or one at a time), each its own locked frame (ViewFrame: scripts
	 * only, an opaque origin, a CSP that reaches no network), drawn at a phone, tablet or desktop width and scaled to
	 * fit. The params are sent to every frame as `{ params, variant }` (`yard.on("data", …)` in the page). Clicking a
	 * variant's name picks it, for its source in the inspector.
	 */
	import { untrack } from "svelte";
	import { inlineFrameFile } from "@yard/shared/view";
	import { EmptyState, Icon, ViewFrame } from "@yard/shared/ui";
	import { entryOf, formatMeasurement, measurementsFor, type ExampleManifest, type ExampleVariant } from "./manifest.ts";
	import type { ParamValues } from "./params.ts";


	interface Props {
		manifest: ExampleManifest;
		variants: ExampleVariant[];
		/** The bundle's text files by path (the entry page and the css/js it links). */
		texts: Readonly<Record<string, string>>;
		/** Each variant's values, by its id. */
		params: Record<string, ParamValues>;
		/** The variant whose source is shown. */
		chosen: string;
		onchoose: (id: string) => void;
		/** Narrow: one at a time, the switches as icons. */
		compact?: boolean;
		/** The width it starts at: a phone for a `web` example, the desktop for a custom playground. */
		startDevice?: Device;
		/**
		 * What a page posted itself (a playground's `yard:measure` and `yard:log`), by the variant whose frame sent it;
		 * ViewFrame passes only its own window's messages, and the host checks their shape (playground.ts).
		 */
		onmessage?: (variant: string, data: unknown) => void;
	}

	let { manifest, variants, texts, params, chosen, onchoose, compact = false, startDevice = "phone", onmessage }: Props = $props();

	let device = $state<Device>(untrack(() => startDevice)); // ui-state: the width the pages are drawn at
	let together = $state(true); // ui-state: side by side, or one at a time
	let round = $state(0); // ui-state: bumped to load the pages again
	let width = $state(0); // ui-state: the row's size, to scale the pages into
	let height = $state(0); // ui-state: the row's size, to scale the pages into

	const shown = $derived(together && !compact ? variants : variants.filter((v) => v.id === chosen).slice(0, 1).concat(variants.some((v) => v.id === chosen) ? [] : variants.slice(0, 1)));
	const GAP = 12;
	const colWidth = $derived(shown.length ? (width - GAP * (shown.length - 1)) / shown.length : width);
	const frameWidth = $derived(DEVICE_WIDTH[device]);
	const scale = $derived(colWidth > 0 ? Math.min(1, colWidth / frameWidth) : 1);
	const bodyHeight = $derived(Math.max(160, height - 34));

	const htmlOf = (v: ExampleVariant): string | null => {
		const entry = entryOf(manifest, v);
		return texts[entry] === undefined ? null : inlineFrameFile(texts, entry);
	};
	const verdict = (v: ExampleVariant) => measurementsFor(manifest, v.id).find((x) => x.pass !== undefined);
	const headline = (v: ExampleVariant) => {
		const x = measurementsFor(manifest, v.id).find((m) => m.pass === undefined);
		return x ? formatMeasurement(x) : "";
	};
	const DEVICES: { id: Device; label: string; icon: "smartphone" | "tablet" | "monitor" }[] = [
		{ id: "phone", label: "Phone", icon: "smartphone" },
		{ id: "tablet", label: "Tablet", icon: "tablet" },
		{ id: "desktop", label: "Desktop", icon: "monitor" },
	];
</script>

<div class="sandbox" data-example-web>
	<div class="bar">
		<div class="p-seg sm" role="group" aria-label="Width">
			{#each DEVICES as d (d.id)}
				<button type="button" aria-pressed={device === d.id} title="{d.label}, {DEVICE_WIDTH[d.id]} px" onclick={() => (device = d.id)}><Icon name={d.icon} size={14} />{#if !compact}{d.label}{/if}</button>
			{/each}
		</div>
		{#if variants.length > 1 && !compact}
			<div class="p-seg sm" role="group" aria-label="Layout">
				<button type="button" aria-pressed={together} onclick={() => (together = true)}>Side by side</button>
				<button type="button" aria-pressed={!together} onclick={() => (together = false)}>One at a time</button>
			</div>
		{/if}
		{#if (!together || compact) && variants.length > 1}
			<select class="p-select sm pick" aria-label="Variant" value={chosen} onchange={(e) => onchoose(e.currentTarget.value)}>
				{#each variants as v (v.id)}<option value={v.id}>{v.label}</option>{/each}
			</select>
		{/if}
		<span class="grow"></span>
		<span class="p-badge success" data-example-sandboxed><Icon name="shield-check" size={14} />Sandboxed · no network</span>
		<button type="button" class="p-btn ghost sm icon" title="Load again" aria-label="Load the pages again" onclick={() => round++}><Icon name="refresh-cw" size={16} /></button>
	</div>

	<div class="row" style:gap="{GAP}px" bind:clientWidth={width} bind:clientHeight={height}>
		{#each shown as v (v.id)}
			{@const html = htmlOf(v)}
			{@const pass = verdict(v)}
			<section class="col" data-variant={v.id} data-chosen={v.id === chosen ? "" : undefined}>
				<header>
					<button type="button" class="name p-ell" aria-pressed={v.id === chosen} title="Show its source" onclick={() => onchoose(v.id)}>{v.label}</button>
					{#if headline(v)}<span class="p-num p-c3 p-sm">{headline(v)}</span>{/if}
					<span class="grow"></span>
					{#if pass}
						<span class={["p-badge", pass.pass ? "success" : "danger"]} title="{pass.label}: {formatMeasurement(pass)}">{pass.pass ? "Pass" : "Fail"} · {formatMeasurement(pass)}</span>
					{/if}
				</header>
				<div class="body" style:height="{bodyHeight}px">
					{#if html === null}
						<EmptyState size="sm" icon="file-code">{texts[entryOf(manifest, v)] === undefined ? `Reading ${entryOf(manifest, v)}…` : `${entryOf(manifest, v)} is not a page.`}</EmptyState>
					{:else}
						<div class="scaled" style:width="{frameWidth}px" style:height="{bodyHeight / scale}px" style:transform="scale({scale})">
							{#key round}
								<ViewFrame {html} data={{ params: params[v.id] ?? {}, variant: v.id }} network={[]} title="{manifest.title}: {v.label}" fill onpage={onmessage ? (data) => onmessage(v.id, data) : undefined} />
							{/key}
						</div>
					{/if}
				</div>
			</section>
		{/each}
	</div>
</div>

<style>
	.sandbox {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		flex: 1;
		min-height: 360px;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: var(--s2);
		flex-wrap: wrap;
	}
	.bar :global(.p-badge) {
		gap: var(--s1);
	}
	.grow {
		flex: 1;
	}
	.pick {
		max-width: 200px;
	}
	.row {
		display: flex;
		flex: 1;
		min-height: 0;
		min-width: 0;
	}
	.col {
		flex: 1 1 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s1);
	}
	header {
		display: flex;
		align-items: center;
		gap: var(--s2);
		height: 26px;
		min-width: 0;
	}
	.name {
		all: unset;
		cursor: pointer;
		font-weight: var(--w-medium);
		font-size: var(--text-sm);
		border-radius: var(--r-1);
		padding: 0 var(--s1);
		margin-left: calc(var(--s1) * -1);
	}
	.name:hover {
		background: var(--hover);
	}
	.name[aria-pressed="true"] {
		color: var(--accent);
	}
	.name:focus-visible {
		outline: var(--focus-ring);
	}
	.body {
		position: relative;
		overflow: hidden;
		border-radius: var(--r-3);
		background: var(--sunken);
		box-shadow: inset 0 0 0 1px var(--line);
		display: flex;
		justify-content: center;
	}
	[data-chosen] .body {
		box-shadow: inset 0 0 0 1px var(--line-strong);
	}
	.body :global(.y-empty-sm) {
		margin: auto;
	}
	.scaled {
		flex: none;
		display: flex;
		flex-direction: column;
		transform-origin: top center;
	}
</style>
