<script lang="ts" module>
	/** One step of the guide. */
	export interface GuideRow {
		id: string;
		title: string;
		/** One sentence: what the step is, or what the workspace holds once it is done. */
		text: string;
		/** The workspace holds what the step describes. */
		done: boolean;
		/** The step's one button; none for a done step, or for someone who may not change the workspace. */
		action?: string;
		/** The first open step: the guide's one primary button. */
		primary?: boolean;
		busy?: boolean;
		disabled?: boolean;
	}

	/** Steps that belong together, under one heading. */
	export interface GuideGroup {
		id: string;
		title: string;
		/** A line beside the heading. */
		note?: string;
		rows: GuideRow[];
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import QuickStartRow from "./QuickStartRow.svelte";

	interface Props {
		/** The workspace's name: "Get started with <name>". */
		name: string;
		done: number;
		total: number;
		groups: GuideGroup[];
		/** Why steps cannot be done right now (the runner is offline), above the groups. */
		notice?: string;
		hiding?: boolean;
		/** A step's button was pressed. */
		onaction: (id: string) => void;
		/** "Hide the guide"; absent: the person may not hide it. */
		onhide?: () => void;
	}

	let { name, done, total, groups, notice, hiding = false, onaction, onhide }: Props = $props();
</script>

<!-- Getting started, one of each: what a workspace does, in groups of steps that are done from what it holds. Fills the page's column. -->
<div class="flex min-w-0 flex-col gap-3" data-getting-started data-quick-start={`${done}/${total}`}>
	<header class="flex flex-wrap items-start gap-x-4 gap-y-1">
		<div class="flex min-w-0 flex-1 basis-[320px] flex-col gap-1">
			<h1 class="m-0 text-h1 font-bold [overflow-wrap:anywhere]">Get started with {name}</h1>
			<p class="m-0 text-body text-fg-muted" data-quick-start-lead>{done >= total ? "All ten are done. The guide stays here until you hide it." : "Ten small things a workspace does. Do one of each, in any order."}</p>
		</div>
		<div class="flex min-h-8 flex-none items-center gap-2 max-sm:w-full max-sm:justify-between">
			<span class="text-small text-fg-muted" role="status" data-quick-start-count>{done} of {total} done</span>
			{#if onhide}
				<span class="flex-none" data-quick-start-hide><Button variant="ghost" size="sm" class="max-sm:-mr-3 max-sm:h-11" loading={hiding} onclick={() => onhide()}>Hide the guide</Button></span>
			{/if}
		</div>
	</header>

	{#if notice}
		<p class="m-0 text-small text-warn-text" role="status" data-quick-start-notice>{notice}</p>
	{/if}

	{#each groups as group (group.id)}
		<section class="flex min-w-0 flex-col" data-quick-start-group={group.id}>
			<div class="flex min-h-9 flex-wrap items-center gap-x-2 pb-2">
				<h2 class="m-0 flex-1 basis-[160px] text-body font-bold">{group.title}</h2>
				{#if group.note}<span class="text-small text-fg-muted">{group.note}</span>{/if}
			</div>
			<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-line bg-surface p-0" aria-label={group.title}>
				{#each group.rows as row (row.id)}
					<QuickStartRow step={row.id} title={row.title} done={row.done} action={row.action} primary={row.primary} busy={row.busy} disabled={row.disabled} onaction={() => onaction(row.id)}>{row.text}</QuickStartRow>
				{/each}
			</ul>
		</section>
	{/each}
</div>
