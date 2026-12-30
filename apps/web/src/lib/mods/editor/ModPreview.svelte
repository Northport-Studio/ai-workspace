<script lang="ts">
	/*
	 * The mod editor's "Live preview" (prototype "mod-editor"): each of the mod's views drawn in a test frame with no
	 * data, from the files as edited (JSON views) or as approved (YAML views, read on the server). Its buttons never run.
	 */
	import { Icon, Tag, ViewRenderer, type ViewHost } from "@yard/shared/ui";
	import type { PreviewItem } from "./mod-workbench.svelte.ts";

	interface Props {
		items: PreviewItem[];
		host: ViewHost;
		modName: string;
	}

	let { items, host, modName }: Props = $props();
</script>

<section class="flex flex-col gap-2" aria-label="Live preview" data-mod-preview>
	<div class="flex flex-wrap items-baseline gap-2">
		<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold">Live preview</h2>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">in a test frame, not your real chats</span>
	</div>
	{#each items as item (item.path)}
		{#if "view" in item}
			<article class="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-(--panel) p-3" data-mod-preview-view={item.path}>
				<div class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
					<Icon name="puzzle" size={13} class="flex-none" />
					<span class="min-w-0 flex-1 truncate">{modName} · {item.view.title}</span>
					{#if item.approved}<Tag>as approved</Tag>{/if}
				</div>
				<div class="min-w-0 overflow-hidden"><ViewRenderer view={item.view} scope={{}} {host} /></div>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{item.view.slots.join(", ")}</span>
			</article>
		{:else}
			<p class="m-0 rounded-card border border-dashed border-line p-3 text-(length:--text-sm)/(--lh) text-(--text-2)" data-mod-preview-problem={item.path}><code>{item.path}</code>: {item.problem}</p>
		{/if}
	{:else}
		<p class="m-0 rounded-card border border-dashed border-line p-3 text-(length:--text-sm)/(--lh) text-(--text-2)">This mod has no views to draw. Its actions, rules and agent tools show up in chats: use Test in a chat.</p>
	{/each}
</section>
