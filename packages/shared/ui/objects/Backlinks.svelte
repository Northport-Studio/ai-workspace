<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One object that links here: what it is called, where it goes, and the line the link sits in. */
	export interface BacklinkRow {
		id: string;
		title: string;
		href?: string;
		icon?: IconName;
		/** The quoted text around the link, when it is in a body. */
		snippet?: string | null;
		/** How it links ("mentions", "links"), after the title. */
		meta?: string;
	}

	/** The rows of one kind ("Items", "Docs"), under Pane's `.p-group-head`. */
	export interface BacklinkGroup {
		type: string;
		label: string;
		icon?: IconName;
		items: BacklinkRow[];
	}
</script>

<script lang="ts">
	/*
	 * Pane's Backlinks (`.p-backlinks`, F48): what links to an object, by kind, each row its icon, title and the quoted
	 * line it links from (`.p-backlink-snip`, two lines). The head folds the list (`collapsed`, `oncollapse`); it says
	 * so while loading, when loading failed, and when nothing links here yet. Stateless: the app loads the rows, and
	 * `lead` draws a row's title its own way (the app's live object chip).
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		groups: BacklinkGroup[];
		/** The list is folded under its head. */
		collapsed?: boolean;
		/** Unset: the head does not fold. */
		oncollapse?: (collapsed: boolean) => void;
		onOpen?: (row: BacklinkRow) => void;
		state?: "ok" | "loading" | "failed";
		/** More link here than are listed (the count reads "20+"). */
		truncated?: boolean;
		title?: string;
		/** Said when nothing links here. */
		empty?: string;
		/** A row's title, drawn in place of its link. */
		lead?: Snippet<[BacklinkRow]>;
	}

	let { groups, collapsed = false, oncollapse, onOpen, state = "ok", truncated = false, title = "Linked from", empty = "Nothing links here yet.", lead }: Props = $props();

	const count = $derived(groups.reduce((n, g) => n + g.items.length, 0));
	const uid = $props.id();
</script>

{#snippet head()}
	<Icon name="link" size={14} class="p-i" />{title}{#if count}<span class="p-count">{count}{truncated ? "+" : ""}</span>{/if}
	{#if oncollapse}<Icon name={collapsed ? "chevron-right" : "chevron-down"} size={14} class="p-i" />{/if}
{/snippet}

<section class="p-backlinks gap-2" aria-labelledby="{uid}-head" data-backlinks={state}>
	<h3 class="p-label m-0" id="{uid}-head">
		{#if oncollapse}
			<button type="button" class="flex items-center gap-1.5 border-0 bg-transparent p-0 text-inherit" aria-expanded={!collapsed} onclick={() => oncollapse(!collapsed)}>{@render head()}</button>
		{:else}
			<span class="flex items-center gap-1.5">{@render head()}</span>
		{/if}
	</h3>
	{#if !collapsed}
		{#if state === "failed"}
			<p class="m-0 text-(--text-3)">Backlinks could not be loaded.</p>
		{:else if state === "loading"}
			<p class="m-0 text-(--text-3)" aria-busy="true">Loading…</p>
		{:else if !count}
			<p class="m-0 text-(--text-3)">{empty}</p>
		{:else}
			{#each groups as group (group.type)}
				{#if group.items.length}
					<div class="flex flex-col" role="group" aria-label={group.label}>
						<div class="p-group-head" aria-hidden="true">
							{#if group.icon}<Icon name={group.icon} size={14} class="p-i" />{/if}{group.label}<span class="p-c3">{group.items.length}</span>
						</div>
						<ul class="m-0 flex list-none flex-col p-0">
							{#each group.items as row (row.id)}
								<li class="p-backlink">
									{#if !lead}<Icon name={row.icon ?? group.icon ?? "link"} size={16} class="p-i" />{/if}
									<span class={["flex min-w-0 items-center gap-1.5", lead && "col-span-2"]}>
										{#if lead}{@render lead(row)}{:else if row.href}<a class="p-backlink-title p-link" href={row.href} onclick={onOpen ? (e) => { e.preventDefault(); onOpen(row); } : undefined}>{row.title}</a>{:else}<span class="p-backlink-title">{row.title}</span>{/if}
										{#if row.meta}<span class="flex-none text-(length:--text-sm) text-(--text-3)">{row.meta}</span>{/if}
									</span>
									{#if row.snippet}<span class="p-backlink-snip" style:grid-column={lead ? "1 / -1" : undefined}>{row.snippet}</span>{/if}
								</li>
							{/each}
						</ul>
					</div>
				{/if}
			{/each}
		{/if}
	{/if}
</section>
