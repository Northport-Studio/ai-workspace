<script lang="ts">
	/* A finished project with spec criteria still unticked, on `Card`: which ones, why, and the two ways on. Merging waits for one of them. */
	import { Button, Card, Icon } from "@yard/shared/ui";

	interface Props {
		/** Criteria not ticked, and all of them. */
		open: number;
		total: number;
		/** What is counted: the spec's criteria, or (a spec that ranks them) only its must-haves, which alone hold the merge. */
		unit?: "criteria" | "must-haves";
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
		/** Offers "See all on the Plan tab", collapsed too: the card names only some of them. */
		onreview?: () => void;
		oncontinue: () => void;
		onaccept: () => void;
	}

	let { open, total, unit = "criteria", items, continuing = false, accepting = false, busy = false, readonly = false, drafts = 0, expanded = true, ontoggle, onreview, oncontinue, onaccept }: Props = $props();

	/** What happens to pull requests meanwhile: they are drafts, and Yard marks them ready once nothing is open. */
	const prLine = $derived(drafts > 0 ? `${drafts === 1 ? "Its pull request is a draft" : `Its ${drafts} pull requests are drafts`} until then; Yard marks ${drafts === 1 ? "it" : "them"} ready for review.` : "Pull requests open as drafts until then.");

	/** More than this many are folded into "and N more". */
	const SHOWN = 6;
	const rest = $derived(open - Math.min(items.length, SHOWN));
</script>

<Card layout="item" data={{ "data-open-criteria": String(open), "data-expanded": String(expanded) }}>
	{#snippet details()}<span class="flex items-start gap-2 text-(length:--text-md)/(--lh) text-fg"><Icon name="circle-alert" size={16} class="mt-1 flex-none text-warn-text" /><span><b class="font-semibold text-warn-text">{open} of {total} {unit} {open === 1 ? "is" : "are"} not ticked.</b> The agent finished, but did not meet or verify {open === 1 ? "this one" : "these"}.</span></span>{/snippet}
	{#if expanded && items.length > 0}
		<ul class="m-0 flex list-none flex-col gap-1.5 p-0 text-(length:--text-sm)/(--lh)" data-open-criteria-items>
			{#each items.slice(0, SHOWN) as item, i (i)}
				<li class="flex min-w-0 gap-2" data-open-criterion>
					<span class="mt-0.5 flex-none text-(--text-2)" aria-hidden="true"><Icon name="circle" size={16} /></span>
					<span class="min-w-0 break-words">
						<span class="text-fg">{item.text}</span>
						{#if item.blocked}<span class="block text-warn-text" data-open-blocked>Blocked by base branch ({item.blocked.count} {item.blocked.count === 1 ? "failure" : "failures"} on {item.blocked.branch})</span>
						{:else if item.reason}<span class="block text-(--text-2)" data-open-reason>Open: {item.reason}</span>{/if}
					</span>
				</li>
			{/each}
			{#if rest > 0}<li class="pl-6 text-(--text-2)">and {rest} more</li>{/if}
		</ul>
	{/if}
	{#if !readonly || onreview || (ontoggle && items.length > 0)}
		<div class="flex flex-wrap items-center gap-2">
			{#if !readonly}
				<Button variant="secondary" size="md" loading={continuing} disabled={busy} onclick={() => oncontinue()}>Continue working</Button>
				<Button variant="secondary" size="md" loading={accepting} disabled={busy} onclick={() => onaccept()}>Accept as is</Button>
			{/if}
			{#if onreview}
				<button type="button" class="min-h-6 rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) font-medium text-accent-text hover:bg-(--hover) max-sm:min-h-11" data-open-criteria-review onclick={() => onreview()}>See all on the Plan tab</button>
			{/if}
			{#if ontoggle && items.length > 0}
				<button type="button" class="min-h-6 rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) font-medium text-accent-text hover:bg-(--hover)" aria-expanded={expanded} data-card-toggle onclick={() => ontoggle(!expanded)}>{expanded ? "Hide criteria" : "Show criteria"}</button>
			{/if}
			{#if expanded && !readonly}<span class="min-w-[160px] flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)" data-open-criteria-note>Merging waits until the agent works on them or you accept the project as it is. {prLine}</span>{/if}
		</div>
	{/if}
</Card>
