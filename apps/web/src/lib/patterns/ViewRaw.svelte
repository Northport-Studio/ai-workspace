<script lang="ts">
	/*
	 * The Raw side of View / Raw (F52): the object's bundle files in read-only Monaco, a file switcher when there are
	 * several, and why a file shows nothing (binary, cut short). The page draws its view as `children` while Raw is
	 * off. State: `view-raw.svelte.ts`, made by the page and given here.
	 */
	import type { Snippet } from "svelte";
	import { Banner, Spinner, ViewRawToggle } from "@yard/shared/ui";
	import CodeEditor from "#lib/code/CodeEditor.svelte";
	import type { ViewRawState } from "./view-raw.svelte.ts";

	interface Props {
		state: ViewRawState;
		/** The keys shown on Raw. */
		keys?: string;
		children: Snippet;
	}

	let { state, keys = "⇧⌘R", children }: Props = $props();
</script>

<div class="view-raw" data-view-raw={state.raw ? "raw" : "view"}>
	<div class="bar">
		<ViewRawToggle raw={state.raw} {keys} disabled={!state.objectId} onchange={(raw) => void state.toggle(raw)} />
		{#if state.raw && state.files.length > 1}
			<div class="p-seg files" role="group" aria-label="Files">
				{#each state.files as file (file.path)}
					<button type="button" aria-pressed={file.path === state.path} onclick={() => void state.open(file.path)}>{file.path}</button>
				{/each}
			</div>
		{/if}
		{#if state.loading}<Spinner size={14} />{/if}
	</div>
	{#if !state.raw}
		{@render children()}
	{:else if state.error}
		<div class="note"><Banner tone="red">{state.error}</Banner></div>
	{:else if state.path}
		{#if state.note}<div class="note"><Banner tone="info">{state.note}</Banner></div>{/if}
		<div class="editor"><CodeEditor value={state.text} path={state.path} readOnly /></div>
	{/if}
</div>

<style>
	.view-raw {
		display: flex;
		min-height: 0;
		flex: 1;
		flex-direction: column;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
	}
	.files {
		min-width: 0;
		overflow-x: auto;
	}
	.note {
		padding: 0 var(--s3) var(--s2);
	}
	.editor {
		display: flex;
		min-height: 240px;
		flex: 1;
	}
</style>
