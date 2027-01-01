<script lang="ts">
	/*
	 * A research example a message links to: a compact card (what it is, Open here, Open) that opens the example's
	 * viewer in place. The viewer and three.js are imported only then. Stateless: `ExampleEmbeds` reads the example.
	 */
	import type { Component } from "svelte";
	import { Alert, Button, Icon, Spinner } from "@yard/shared/ui";
	import type { ExampleEmbedState } from "./example-embeds.svelte.ts";
	import type { ExampleFile, ExampleView } from "./manifest.ts";

	interface Props {
		id: string;
		title?: string | null;
		/** The example's own page. */
		href?: string | null;
		/** What is read of it: null until Open here. */
		shown: ExampleEmbedState | null;
		onopen: () => void;
		readText?: (file: ExampleFile, example: ExampleView) => Promise<string>;
		readUrl?: (file: ExampleFile, example: ExampleView) => Promise<string>;
	}

	let { id, title = null, href = null, shown, onopen, readText, readUrl }: Props = $props();

	type ViewerProps = { examples: ExampleView[]; current: string; onselect: (id: string) => void; readText?: Props["readText"]; readUrl?: Props["readUrl"]; phone?: boolean };
	let Viewer = $state<Component<ViewerProps> | null>(null); // ui-state: the example viewer, once it is imported
	let failed = $state<string | null>(null); // ui-state: the viewer could not be imported
	let closed = $state(false); // ui-state: folded again after it was opened

	const example = $derived(shown?.status === "ready" ? shown.example : null);
	const name = $derived(example?.manifest.title ?? title ?? id);
	const open = $derived(!!shown && !closed);

	let importing = false;
	function show() {
		closed = false;
		onopen();
	}
	// The viewer is imported once the card is open (by Open here, or read already).
	$effect(() => {
		if (!open || Viewer || importing) return;
		importing = true;
		import("./ExampleViewer.svelte").then(
			(m) => (Viewer = m.default as unknown as Component<ViewerProps>),
			(err: unknown) => (failed = (err as Error)?.message ?? "The example viewer could not be loaded."),
		);
	});
</script>

<article class="embed" data-example-embed={id} data-example-state={shown?.status ?? "closed"}>
	<div class="row">
		<span class="tile"><Icon name="box" size={16} /></span>
		<div class="what">
			<b class="name" title={name}>{name}</b>
			<span class="p-c3">Research example{example ? ` · ${example.manifest.kind}` : ""}</span>
		</div>
		{#if open}
			<Button size="sm" variant="ghost" icon="chevron-up" onclick={() => (closed = true)} data-example-close>Close</Button>
		{:else}
			<Button size="sm" icon="eye" onclick={show} data-example-open-here>Open here</Button>
		{/if}
		{#if href}<a class="p-btn ghost sm" {href} data-example-link><Icon name="external-link" class="p-i" />Open</a>{/if}
	</div>
	{#if open}
		<div class="view">
			{#if failed}
				<Alert tone="danger" title="The example viewer could not be loaded">{failed}</Alert>
			{:else if shown?.status === "error"}
				<Alert tone="danger" title="The example could not be read">
					{shown.error}
					{#snippet action()}<Button size="sm" onclick={onopen}>Try again</Button>{/snippet}
				</Alert>
			{:else if example && Viewer}
				<Viewer examples={[example]} current={example.id} onselect={() => {}} {readText} {readUrl} phone />
			{:else}
				<div class="wait" aria-busy="true"><Spinner size="sm" /><span class="p-c3">Opening the example</span></div>
			{/if}
		</div>
	{/if}
</article>

<style>
	.embed {
		max-width: 560px;
		margin-top: var(--s1);
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
		overflow: hidden;
	}
	/* On a narrow column the buttons go under the name rather than squeeze it. */
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		padding: var(--s2);
	}
	.tile {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		border-radius: var(--r-2);
		background: var(--accent-soft);
		color: var(--accent-text);
	}
	.what {
		display: flex;
		flex: 1 1 140px;
		flex-direction: column;
		min-width: 0;
		font-size: var(--text-sm);
		white-space: nowrap;
	}
	.what > span {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.view {
		height: 480px;
		max-height: 70vh;
		border-top: 1px solid var(--line);
		overflow: auto;
	}
	.wait {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--s2);
		height: 100%;
	}
</style>
