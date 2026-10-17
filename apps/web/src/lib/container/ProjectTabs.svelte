<script lang="ts">
	/*
	 * The tabs of a started project's page, under its header: Overview, Plan, Changes, Files, Apps and Context, each a
	 * link (`?tab=…`) with what it counts after its name. It sticks to the top of the page while the header scrolls
	 * away; on a phone it scrolls sideways, fades at its right edge and keeps the current tab in view.
	 */
	import { tick } from "svelte";
	import { PROJECT_VIEW_LABEL, PROJECT_VIEWS, type ProjectViewId } from "#lib/workspace/views.svelte.ts";

	interface Props {
		current: ProjectViewId;
		hrefOf: (tab: ProjectViewId) => string;
		/** What each tab counts ("31 files"); `warn` draws it in the warning colour ("7 open"). */
		counts?: Partial<Record<ProjectViewId, { text: string; warn?: string }>>;
		phone?: boolean;
	}

	let { current, hrefOf, counts = {}, phone = false }: Props = $props();

	/** A phone: the tabs scroll sideways and fade out at the right edge. */
	const SCROLLER = "overflow-x-auto px-2 [mask-image:linear-gradient(90deg,var(--bg)_85%,transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"; // tokens-allow: a mask that fades the scrolling tabs, not a surface

	let nav = $state<HTMLElement | null>(null);
	$effect(() => {
		void current;
		if (!phone || !nav) return;
		const list = nav;
		void tick().then(() => list.querySelector<HTMLElement>("[aria-current='page']")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
	});
</script>

<nav
	bind:this={nav}
	aria-label="Project"
	class={[
		"sticky top-0 z-10 flex flex-none gap-0.5 border-b border-line bg-bg",
		phone ? SCROLLER : "px-6",
	]}
	data-project-tabs
>
	{#each PROJECT_VIEWS as id (id)}
		{@const count = counts[id]}
		<a
			href={hrefOf(id)}
			class={[
				"-mb-px flex flex-none items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 text-small font-medium text-fg-muted no-underline hover:text-fg aria-[current=page]:border-accent-text aria-[current=page]:font-bold aria-[current=page]:text-fg",
				phone ? "min-h-11 px-2.5" : "min-h-11",
			]}
			aria-current={current === id ? "page" : undefined}
			data-project-tab={id}
		>
			{PROJECT_VIEW_LABEL[id]}
			{#if count && (count.text || count.warn)}
				<span class="font-normal text-fg-muted" data-project-tab-count>{count.text}{#if count.text && count.warn}{" · "}{/if}{#if count.warn}<span class="font-medium text-warn-text">{count.warn}</span>{/if}</span>
			{/if}
		</a>
	{/each}
</nav>
