<script lang="ts">
	/* What links to an object (F48): each linking object as a chip, with the quoted text when the link is in a body. The list (`backlinks.svelte.ts`) does the loading. */
	import { untrack } from "svelte";
	import { Icon } from "@yard/shared/ui";
	import Chip from "./Chip.svelte";
	import type { BacklinkList } from "./backlinks.svelte.ts";

	interface Props {
		org: string;
		object: string;
		inProject?: string | null;
		list: BacklinkList;
	}

	let { org, object, inProject = null, list }: Props = $props();

	$effect(() => {
		const [o, id] = [org, object];
		return untrack(() => list.show(o, id));
	});
	const result = $derived(list.result);
	const failed = $derived(list.failed);
	const cache = $derived(list.cache);
</script>

<section class="flex flex-col gap-2" aria-label="Backlinks">
	<h3 class="p-label m-0 flex items-center gap-1.5"><Icon name="link" size={14} class="p-i" />Linked from{#if result?.backlinks.length}<span class="p-count">{result.backlinks.length}{result.truncated ? "+" : ""}</span>{/if}</h3>
	{#if failed}
		<p class="m-0 text-(--text-3)">Backlinks could not be loaded.</p>
	{:else if !result}
		<p class="m-0 text-(--text-3)" aria-busy="true">Loading…</p>
	{:else if !result.backlinks.length}
		<p class="m-0 text-(--text-3)">Nothing links here yet.</p>
	{:else}
		<ul class="m-0 flex list-none flex-col gap-1.5 p-0">
			{#each result.backlinks as b (b.id)}
				<li class="flex flex-col gap-0.5">
					<span><Chip {org} object={b.object.id} {inProject} {cache} /><span class="ml-1.5 text-(length:--text-sm) text-(--text-3)">{b.relation}</span></span>
					{#if b.quote}<blockquote class="m-0 truncate border-l-2 border-(--line) pl-2 text-(length:--text-sm) text-(--text-2)">{b.quote}</blockquote>{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
