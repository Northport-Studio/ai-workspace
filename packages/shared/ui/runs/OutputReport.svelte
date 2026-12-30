<script lang="ts" module>
	export interface ReportFollowUpRow {
		text: string;
		/** Made into an item already: where it is. */
		href?: string | null;
	}
</script>

<script lang="ts">
	// The agent's report on an item's Outputs tab (W13, ported from the project page's Report card): what changed,
	// pictures of it, what was checked, what a reviewer should look at. A long report folds to its start; the
	// follow-ups it suggests are listed under it, each with "Make an item". Stateless: the host renders the markdown
	// (sanitised) and keeps whether it is folded.
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Skeleton from "../controls/Skeleton.svelte";

	interface Props {
		title: string;
		/** The report's body as sanitised HTML; null while it loads. */
		html: string | null;
		/** "2 h ago". */
		at?: string | null;
		state?: "loading" | "read" | "error";
		folded?: boolean;
		/** Long enough to fold. */
		long?: boolean;
		ontoggle?: () => void;
		followUps?: ReportFollowUpRow[];
		onfollowup?: (index: number) => void;
		onretry?: () => void;
		class?: string;
	}

	let { title, html, at = null, state = "read", folded = true, long = false, ontoggle, followUps = [], onfollowup, onretry, class: klass = "" }: Props = $props();
</script>

<section class="p-card report {klass}" aria-label="Report" data-output-report>
	<header class="p-card-head">
		<Icon name="file-text" size={14} />
		<b class="title">{title}</b>
		{#if at}<span class="p-c3">written {at}</span>{/if}
	</header>
	<div class="p-card-body">
		{#if state === "loading" || (state === "read" && html === null)}
			<Skeleton width="90%" /><Skeleton width="70%" /><Skeleton width="80%" />
		{:else if state === "error"}
			<p class="p-c2">The report could not be read. {#if onretry}<Button size="sm" variant="ghost" onclick={onretry}>Try again</Button>{/if}</p>
		{:else}
			<div class="body" class:folded={long && folded}>{@html html}</div>
			{#if long && ontoggle}<Button size="sm" variant="link" onclick={ontoggle}>{folded ? "Read all" : "Show less"}</Button>{/if}
		{/if}
		{#if followUps.length}
			<h3 class="sub">Follow-ups</h3>
			<ul class="follow">
				{#each followUps as row, i (i)}
					<li class="p-row">
						<Icon name="circle-dashed" size={13} />
						<span class="text">{row.text}</span>
						{#if row.href}<a class="p-link" href={row.href}>Open</a>{:else if onfollowup}<Button size="sm" variant="ghost" icon="plus" onclick={() => onfollowup(i)}>Make an item</Button>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</section>

<style>
	.title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* The report's markdown: headings, lists and code as a reading column. */
	.body :global(:is(h1, h2, h3, h4)) {
		margin: var(--s3) 0 var(--s1);
		font-size: var(--text-md);
		font-weight: 600;
	}
	.body :global(:is(h1, h2, h3, h4):first-child) {
		margin-top: 0;
	}
	.body :global(p) {
		margin: 0 0 var(--s2);
	}
	.body :global(:is(ul, ol)) {
		margin: 0 0 var(--s2);
		padding-left: 20px;
	}
	.body :global(ul) {
		list-style: disc;
	}
	.body :global(ol) {
		list-style: decimal;
	}
	.body.folded {
		max-height: 220px;
		overflow: hidden;
	}
	.sub {
		margin: var(--s3) 0 var(--s1);
		color: var(--text-2);
		font-size: var(--text-sm);
		font-weight: 500;
	}
	.follow {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.follow .text {
		flex: 1;
		min-width: 0;
	}
</style>
