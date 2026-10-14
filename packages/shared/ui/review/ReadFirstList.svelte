<script lang="ts">
	import type { Snippet } from "svelte";
	import type { ReviewChange } from "../../src/contract/review.ts";
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import PageCard from "../container/PageCard.svelte";
	import ReviewKind from "./ReviewKind.svelte";
	import { changeName, lines, reachText } from "./review-ui.ts";

	interface Props {
		changes: ReviewChange[];
		/** The agent's sentence per change id, when there is one. */
		sentences?: Record<string, string>;
		/** Change ids this user has read. */
		reads: Record<string, string>;
		/** The change opened in place. */
		open: string | null;
		ontoggle: (id: string) => void;
		onread: (id: string, read: boolean) => void;
		/** What an opened row shows under it: the structure diff and its actions. */
		detail: Snippet<[ReviewChange]>;
	}

	let { changes, sentences = {}, reads, open, ontoggle, onread, detail }: Props = $props();

	const total = $derived(changes.reduce((n, c) => n + c.additions + c.deletions, 0));
	const read = $derived(changes.filter((c) => reads[c.id]).length);
</script>

<PageCard title="Read these first" flush data={{ "data-review-card": "read-first" }}>
	{#snippet aside()}
		<span>{changes.length} {changes.length === 1 ? "change" : "changes"}, {lines(total)}, riskiest first</span>
		<span class="flex items-center gap-1" data-read-count={read}><Icon name={read === changes.length && read > 0 ? "check-circle" : "circle"} size={14} />{read} of {changes.length} read</span>
	{/snippet}
	{#if changes.length === 0}
		<p class="m-0 px-4 py-3 text-body text-fg-muted">No existing code changed: everything is new, setup, tests or folded with a proof.</p>
	{/if}
	<ul class="m-0 flex list-none flex-col p-0">
		{#each changes as change (change.id)}
			{@const reach = reachText(change.reach)}
			<li class="border-t border-line first:border-t-0" data-read-first={change.id} data-read={reads[change.id] ? "yes" : "no"}>
				<div class="flex items-start gap-2 px-3 py-2.5">
					<Checkbox checked={!!reads[change.id]} label={`Read ${changeName(change)}`} onchange={(v) => onread(change.id, v)} />
					<button type="button" class="flex min-w-0 flex-1 flex-col gap-1 border-none bg-transparent p-0 text-left text-fg" aria-expanded={open === change.id} onclick={() => ontoggle(change.id)}>
						<span class="flex flex-wrap items-center gap-2">
							<span class="font-mono text-body font-semibold [overflow-wrap:anywhere]">{changeName(change)}</span>
							<ReviewKind label={change.kind} />
							<span class="ml-auto flex-none font-mono text-small"><span class="text-ok-text">+{change.additions}</span> <span class="text-danger-text">−{change.deletions}</span></span>
						</span>
						<span class="text-body">{sentences[change.id] ?? change.summary}</span>
						<span class="min-w-0 truncate font-mono text-small text-fg-muted" title={change.paths.join("\n")}>{change.paths.join(", ")}</span>
						{#if reach}<span class="flex items-center gap-1.5 text-small text-fg-muted" title={change.reach?.note}><Icon name="activity" size={14} class="flex-none" />{reach}</span>{/if}
					</button>
				</div>
				{#if open === change.id}<div class="border-t border-line bg-bg px-4 py-3">{@render detail(change)}</div>{/if}
			</li>
		{/each}
	</ul>
</PageCard>
