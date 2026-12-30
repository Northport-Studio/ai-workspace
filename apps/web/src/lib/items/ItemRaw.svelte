<script lang="ts">
	/*
	 * The item's Raw view (step W19, ⌥R): its bundle's files as text, read-only, with a link to edit them in Files.
	 * Stateless: the `ItemRaw` system's data comes from the page.
	 */
	import { Button, EmptyState, Icon, Skeleton } from "@yard/shared/ui";
	import type { RawFile } from "./raw.svelte.ts";

	interface Props {
		status: "idle" | "loading" | "ready" | "error";
		files: RawFile[];
		error?: string | null;
		fileHref?: (path: string) => string | null;
		onretry?: () => void;
		onclose: () => void;
	}

	let { status, files, error = null, fileHref, onretry, onclose }: Props = $props();
</script>

<div class="raw" data-item-raw>
	<div class="bar">
		<Icon name="code" class="p-i" />
		<b>Raw</b>
		<span class="p-c3">The item's bundle as it is on disk</span>
		<span class="grow"></span>
		<span class="p-shortcut">⌥R</span>
		<Button size="sm" onclick={onclose} data-item-raw-close>Back</Button>
	</div>
	{#if status === "loading" || status === "idle"}
		<Skeleton height={160} />
	{:else if status === "error"}
		<EmptyState title="The files could not be read" icon="circle-alert">
			{error}
			{#snippet action()}{#if onretry}<Button onclick={onretry}>Try again</Button>{/if}{/snippet}
		</EmptyState>
	{:else if !files.length}
		<EmptyState title="No bundle on disk" icon="file">This item has no files of its own yet.</EmptyState>
	{:else}
		{#each files as f (f.path)}
			{@const href = fileHref?.(f.path) ?? null}
			<section class="file">
				<header class="p-mono p-c3 fh">{#if href}<a class="p-link" {href}>{f.path}</a>{:else}{f.path}{/if}</header>
				<pre class="p-mono body">{f.text}</pre>
			</section>
		{/each}
	{/if}
</div>

<style>
	.raw {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--s2);
		min-height: 0;
		padding: var(--s3);
		overflow: auto;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: var(--s2);
	}
	.grow {
		flex: 1;
	}
	.file {
		border-radius: var(--r-2);
		box-shadow: 0 0 0 1px var(--line);
		overflow: hidden;
	}
	.fh {
		padding: var(--s1) var(--s2);
		font-size: var(--text-sm);
		background: var(--panel);
		border-bottom: 1px solid var(--line);
	}
	.body {
		margin: 0;
		padding: var(--s2);
		font-size: var(--text-sm);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
