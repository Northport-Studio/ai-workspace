<script lang="ts" module>
	/** One tab: a link, with what it counts after its name ("41 of 58"); `warn` in the warning colour ("3 open"). */
	export interface LinkTab {
		id: string;
		label: string;
		href: string;
		count?: { text: string; warn?: string };
	}
</script>

<script lang="ts">
	/*
	 * The tabs of a page under its head (a project's, a goal's): each a link (`?tab=…`) with what it counts after its
	 * name. It sticks to the top of the page while the head scrolls away; on a phone it scrolls sideways, fades at its
	 * right edge and keeps the current tab in view. `name` sets its data attributes: `data-<name>-tabs` on the strip,
	 * `data-<name>-tab` on each tab and `data-<name>-tab-count` on its count.
	 */
	import { tick } from "svelte";

	interface Props {
		tabs: LinkTab[];
		current: string;
		/** Names the strip for a screen reader: "Project", "Goal". */
		label: string;
		/** `project`, `goal`: the data attributes' names. */
		name?: string;
		phone?: boolean;
	}

	let { tabs, current, label, name = "link", phone = false }: Props = $props();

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

<nav bind:this={nav} aria-label={label} class={["sticky top-0 z-10 flex flex-none gap-0.5 border-b border-line bg-bg", phone ? SCROLLER : "px-6"]} {...{ [`data-${name}-tabs`]: "" }}>
	{#each tabs as tab (tab.id)}
		<a
			href={tab.href}
			class={[
				"-mb-px flex flex-none items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 text-small font-medium text-fg-muted no-underline hover:text-fg aria-[current=page]:border-accent-text aria-[current=page]:font-bold aria-[current=page]:text-fg",
				phone ? "min-h-11 px-2.5" : "min-h-11",
			]}
			aria-current={current === tab.id ? "page" : undefined}
			{...{ [`data-${name}-tab`]: tab.id }}
		>
			{tab.label}
			{#if tab.count && (tab.count.text || tab.count.warn)}
				<span class="font-normal text-fg-muted" {...{ [`data-${name}-tab-count`]: "" }}>{tab.count.text}{#if tab.count.text && tab.count.warn}{" · "}{/if}{#if tab.count.warn}<span class="font-medium text-warn-text">{tab.count.warn}</span>{/if}</span>
			{/if}
		</a>
	{/each}
</nav>
