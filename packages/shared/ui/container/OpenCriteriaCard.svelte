<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		/** Criteria not ticked, and all of them. */
		open: number;
		total: number;
		/** The open ones (the API keeps the first 20), each with the agent's `Open:` reason when it wrote one. */
		items: { text: string; reason: string | null; blocked?: { count: number; branch: string } | null }[];
		/** "Continue working" is starting the agent. */
		continuing?: boolean;
		/** "Accept as is" is being saved. */
		accepting?: boolean;
		/** A request is in flight. */
		busy?: boolean;
		/** Nothing can be started from here (a viewer). */
		readonly?: boolean;
		/** Open pull requests of the project that are drafts on GitHub. */
		drafts?: number;
		/** The criteria and the hint show. Collapsed, only the headline and the two buttons. */
		expanded?: boolean;
		/** Offers "Show criteria" / "Hide criteria"; without it the card has no toggle. */
		ontoggle?: (expanded: boolean) => void;
		oncontinue: () => void;
		onaccept: () => void;
	}

	let { open, total, items, continuing = false, accepting = false, busy = false, readonly = false, drafts = 0, expanded = true, ontoggle, oncontinue, onaccept }: Props = $props();

	/** What happens to pull requests meanwhile: they are drafts, and Yard marks them ready once nothing is open. */
	const prLine = $derived(drafts > 0 ? `${drafts === 1 ? "Its pull request is a draft" : `Its ${drafts} pull requests are drafts`} until then; Yard marks ${drafts === 1 ? "it" : "them"} ready for review.` : "Pull requests open as drafts until then.");

	/** More than this many are folded into "and N more". */
	const SHOWN = 6;
	const rest = $derived(open - Math.min(items.length, SHOWN));
</script>

<!-- A finished project with spec criteria still unticked: which ones, why, and the two ways on. Merging waits for one of them. -->
<div class="flex flex-col gap-[8px] rounded-[10px] border border-amber-tint/35 bg-paper-panel px-[12px] py-[10px] text-fg" data-open-criteria={open} data-expanded={expanded}>
	<span class="text-[12.5px] leading-[1.45] text-fg-2"><b class="font-semibold text-amber">{open} of {total} criteria {open === 1 ? "is" : "are"} not ticked</b> · the agent finished, but did not meet or verify {open === 1 ? "this one" : "these"}.</span>
	{#if expanded && items.length > 0}
		<ul class="m-0 flex list-none flex-col gap-[5px] p-0 text-[12px] leading-[1.45]" data-open-criteria-items>
			{#each items.slice(0, SHOWN) as item, i (i)}
				<li class="flex min-w-0 gap-[7px]" data-open-criterion>
					<span class="flex-none font-mono text-fg-5" aria-hidden="true">☐</span>
					<span class="min-w-0 break-words">
						<span class="text-fg-2">{item.text}</span>
						{#if item.blocked}<span class="block text-amber" data-open-blocked>Blocked by base branch ({item.blocked.count} {item.blocked.count === 1 ? "failure" : "failures"} on {item.blocked.branch})</span>
						{:else if item.reason}<span class="block text-fg-4" data-open-reason>Open: {item.reason}</span>{/if}
					</span>
				</li>
			{/each}
			{#if rest > 0}<li class="pl-[19px] text-fg-5">and {rest} more</li>{/if}
		</ul>
	{/if}
	{#if !readonly || (ontoggle && items.length > 0)}
		<div class="flex flex-wrap items-center gap-[8px]">
			{#if !readonly}
				<Button variant="amber" size="xs" loading={continuing} disabled={busy} onclick={() => oncontinue()}>Continue working</Button>
				<Button variant="on-done" size="xs" loading={accepting} disabled={busy} onclick={() => onaccept()}>Accept as is</Button>
			{/if}
			{#if ontoggle && items.length > 0}
				<button type="button" class="border-none bg-transparent px-[2px] py-0 text-[11.5px] text-fg-3 underline decoration-fg-5 underline-offset-2 hover:text-fg" aria-expanded={expanded} data-card-toggle onclick={() => ontoggle(!expanded)}>{expanded ? "Hide criteria" : "Show criteria"}</button>
			{/if}
			{#if expanded && !readonly}<span class="min-w-[160px] flex-1 text-[11.5px] leading-[1.45] text-fg-4" data-open-criteria-note>Merging waits until the agent works on them or you accept the project as it is. {prLine}</span>{/if}
		</div>
	{/if}
</div>
