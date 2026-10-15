<script lang="ts">
	import type { ReviewSetupItem } from "../../src/contract/review.ts";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import PageCard from "../container/PageCard.svelte";
	import ReviewKind from "./ReviewKind.svelte";
	import { SETUP_LABEL, SETUP_TONE } from "./review-ui.ts";

	interface Props {
		items: ReviewSetupItem[];
		/** Copies the items as a Markdown checklist. */
		oncopy?: () => void;
		copied?: boolean;
	}

	let { items, oncopy, copied = false }: Props = $props();

	const files = $derived(new Set(items.flatMap((i) => i.paths)).size);
	const snippets = $derived(items.filter((i) => i.snippet && (i.type === "envNew" || i.type === "versions")));
</script>

<PageCard title="Before you deploy" id="before-deploy" flush data={{ "data-review-card": "before-deploy" }}>
	{#snippet aside()}
		<span>{items.length} {items.length === 1 ? "thing" : "things"}, found in {files} {files === 1 ? "file" : "files"}</span>
		{#if oncopy && items.length}<Button size="sm" variant="secondary" onclick={() => oncopy()}><Icon name={copied ? "check" : "copy"} size={14} />{copied ? "Copied" : "Copy as checklist"}</Button>{/if}
	{/snippet}
	{#if items.length === 0}
		<p class="m-0 px-4 py-3 text-body text-fg-muted" data-before-deploy="none">Nothing to do before deploying: no migration, env variable, schedule, route or version change was found.</p>
	{:else}
		<ul class="m-0 flex list-none flex-col p-0">
			{#each items as item, i (i)}
				<li class="grid grid-cols-[104px_minmax(0,1fr)] gap-x-3 border-t border-line px-4 py-3 first:border-t-0 max-sm:grid-cols-1 max-sm:gap-y-1" data-setup-item={item.type}>
					<span><ReviewKind label={SETUP_LABEL[item.type]} tone={SETUP_TONE[item.type]} /></span>
					<div class="flex min-w-0 flex-col gap-0.5">
						<span class="text-body font-medium text-fg [overflow-wrap:anywhere]">{item.title}</span>
						<span class="text-small text-fg-muted">{item.detail}</span>
						<span class="min-w-0 truncate font-mono text-small text-fg-muted" title={item.paths.join("\n")}>{item.paths[0] ?? ""}{item.paths.length > 1 ? ` and ${item.paths.length - 1} more` : ""}</span>
					</div>
				</li>
			{/each}
		</ul>
		{#each snippets as item, i (i)}
			<pre class="m-3 mt-0 overflow-x-auto rounded-control border border-line bg-bg-subtle px-3 py-2 font-mono text-small text-fg" data-setup-snippet={item.type}># {SETUP_LABEL[item.type]}
{item.snippet}</pre>
		{/each}
	{/if}
</PageCard>
