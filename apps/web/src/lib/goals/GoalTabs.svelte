<script lang="ts">
	/*
	 * The tabs of a goal's page, under its head: Overview, Decisions, Design, Stages, Apps and Activity, each a link
	 * (`?tab=…`) with what it counts after its name. Like a project's tabs, it sticks to the top while the head scrolls
	 * away, and scrolls sideways on a phone.
	 */
	import { tick } from "svelte";
	import { GOAL_TAB_LABEL, GOAL_TABS, type GoalTab } from "./goal-page.ts";

	interface Props {
		current: GoalTab;
		hrefOf: (tab: GoalTab) => string;
		/** What each tab counts ("41 of 58"); `warn` in the warning colour ("3 open"). */
		counts?: Partial<Record<GoalTab, { text: string; warn?: string }>>;
		phone?: boolean;
	}

	let { current, hrefOf, counts = {}, phone = false }: Props = $props();

	const SCROLLER = "overflow-x-auto px-2 [mask-image:linear-gradient(90deg,var(--bg)_85%,transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"; // tokens-allow: a mask that fades the scrolling tabs, not a surface

	let nav = $state<HTMLElement | null>(null);
	$effect(() => {
		void current;
		if (!phone || !nav) return;
		const list = nav;
		void tick().then(() => list.querySelector<HTMLElement>("[aria-current='page']")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
	});
</script>

<nav bind:this={nav} aria-label="Goal" class={["sticky top-0 z-10 flex flex-none gap-0.5 border-b border-line bg-bg", phone ? SCROLLER : "px-6"]} data-goal-tabs>
	{#each GOAL_TABS as id (id)}
		{@const count = counts[id]}
		<a
			href={hrefOf(id)}
			class={[
				"-mb-px flex flex-none items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 text-small font-medium text-fg-muted no-underline hover:text-fg aria-[current=page]:border-accent-text aria-[current=page]:font-bold aria-[current=page]:text-fg",
				phone ? "min-h-11 px-2.5" : "min-h-11",
			]}
			aria-current={current === id ? "page" : undefined}
			data-goal-tab={id}
		>
			{GOAL_TAB_LABEL[id]}
			{#if count && (count.text || count.warn)}
				<span class="font-normal text-fg-muted" data-goal-tab-count>{count.text}{#if count.text && count.warn}{" · "}{/if}{#if count.warn}<span class="font-medium text-warn-text">{count.warn}</span>{/if}</span>
			{/if}
		</a>
	{/each}
</nav>
