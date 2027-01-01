<script lang="ts">
	/*
	 * The mod editor's preview pane (prototype "mod-editor"): each of the mod's views drawn in a test frame with no data,
	 * the way its slot would host it, from the files as edited (JSON views) or as approved (YAML views, read on the
	 * server). Its buttons never run.
	 */
	import { Badge, Icon, ViewRenderer, type ViewHost } from "@yard/shared/ui";
	import type { PreviewItem } from "./mod-workbench.svelte.ts";

	interface Props {
		items: PreviewItem[];
		host: ViewHost;
		modName: string;
	}

	let { items, host, modName }: Props = $props();
</script>

<section class="prev" aria-label="Live preview" data-mod-preview>
	<div class="p-card-head"><Icon name="eye" class="p-i" />Live preview<span class="p-c3">in a test frame, not your real data</span></div>
	{#each items as item (item.path)}
		{#if "view" in item}
			<article class="p-card frame" data-slot={item.view.slots[0]} data-mod-preview-view={item.path}>
				<div class="frame-head p-c3">
					<Icon name="puzzle" size="sm" class="p-i sm" />
					<span class="p-ell">{modName} · {item.view.title}</span>
					{#if item.approved}<Badge tone="outline">as approved</Badge>{/if}
				</div>
				<div class="frame-body"><ViewRenderer view={item.view} scope={{}} {host} /></div>
				<span class="p-c3 slots">{item.view.slots.join(", ")}</span>
			</article>
		{:else}
			<p class="note p-c3" data-mod-preview-problem={item.path}><code>{item.path}</code>: {item.problem}</p>
		{/if}
	{:else}
		<p class="note p-c3">This mod has no views to draw. Its actions, rules and agent tools show up in chats: use Test in a chat.</p>
	{/each}
</section>

<style>
	.prev {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.prev > .p-card-head {
		padding: 0;
		border: 0;
	}
	.frame {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		min-width: 0;
	}
	.frame-head {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		font-size: var(--text-sm);
	}
	.frame-head .p-ell {
		flex: 1;
		min-width: 0;
	}
	.frame-body {
		min-width: 0;
		overflow: hidden;
	}
	.slots {
		font-size: var(--text-sm);
	}
	.note {
		margin: 0;
		padding: 10px;
		border: 1px dashed var(--line-strong);
		border-radius: var(--r-3);
		font-size: var(--text-sm);
	}
</style>
