<script lang="ts" module>
	import type { Snippet } from "svelte";
	import type { StatusTone } from "../Status.svelte";

	/** One card of an overview page: a doc, a prototype, a project or an investigation. */
	export interface OverviewItem {
		id: string;
		title: string;
		/** The item's own page. */
		href: string;
		/** A picture across the top (a prototype's latest screen). */
		image?: string | null;
		/** A few lines of text (a doc's first lines, an investigation's summary). */
		excerpt?: string;
		/** Small facts under it: "Round 3", "2 chats", "edited 4 min ago". */
		meta?: string[];
		/** Its state, with a tone. */
		status?: { label: string; tone?: StatusTone };
		/** The title is still "Untitled": italics. */
		untitled?: boolean;
		/** What the ⋯ menu snippet is given; no menu without it. */
		menu?: boolean;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import { cx } from "../cx.ts";
	import { contextMenuAt, type MenuPoint } from "../controls/context-menu.ts";
	import type { IconName } from "../icons.ts";

	interface Props {
		title: string;
		/** The sentence under the heading. */
		lead?: string;
		icon?: IconName;
		items: OverviewItem[];
		/** The "New …" button: its label and what it does; absent for someone who may not add one. */
		newLabel?: string;
		onnew?: () => void;
		/** Shown instead of the cards when there are none. */
		empty: string;
		/** Shown while the list is not read yet. */
		loading?: boolean;
		/** The search field's text. */
		query?: string;
		/** The ⋯ menu of a card, drawn at `anchor`, or at `point` after a right-click on the card. */
		itemMenu?: Snippet<[{ item: OverviewItem; anchor: HTMLElement; point?: MenuPoint; onclose: () => void }]>;
		/** Opens a card (a link click): the page goes there. */
		onopen?: (href: string, event: MouseEvent) => void;
		/** `src` of a picture, from the path an item gives. */
		imageSrc?: (path: string) => string;
		kind: string;
	}

	let { title, lead, icon, items, newLabel, onnew, empty, loading = false, query = $bindable(""), itemMenu, onopen, imageSrc = (path) => path, kind }: Props = $props();

	const shown = $derived(items.filter((item) => !query.trim() || `${item.title} ${item.excerpt ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())));
	let menu = $state.raw<{ item: OverviewItem; anchor: HTMLElement; point?: MenuPoint } | null>(null);

	/** A right-click on a card opens its ⋯ menu at the pointer. */
	function openAt(event: MouseEvent, item: OverviewItem) {
		if (!item.menu || !itemMenu) return;
		const at = contextMenuAt(event);
		if (!at) return;
		const card = event.currentTarget as HTMLElement;
		menu = { item, anchor: card.querySelector<HTMLElement>("[data-overview-menu]") ?? card, point: at.point };
	}
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view={kind} data-section-overview={kind}>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1040px] flex-col gap-6 px-10 pb-16 pt-8 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<header class="flex flex-wrap items-start gap-x-6 gap-y-3">
				<div class="flex min-w-0 flex-1 basis-[320px] flex-col gap-2">
					<h1 class="m-0 flex items-center gap-2 text-h1 font-bold">{#if icon}<Icon name={icon} size={22} />{/if}{title}</h1>
					{#if lead}<p class="m-0 max-w-[60ch] text-(length:--text-md)/(--lh) text-(--text-2)" data-overview-lead>{lead}</p>{/if}
				</div>
				{#if onnew && newLabel}<span class="flex flex-none" data-overview-new><Button variant="primary" onclick={onnew}>{newLabel}</Button></span>{/if}
			</header>
			{#if items.length > 1}
				<input type="search" class="w-full max-w-[360px] rounded-(--r-2) border border-line bg-(--panel) px-3 py-2 text-(length:--text-md)/(--lh) text-fg placeholder:text-(--text-2)" placeholder="Search {title.toLowerCase()}" aria-label="Search {title.toLowerCase()}" bind:value={query} data-overview-search />
			{/if}
			{#if loading && !items.length}
				<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" data-overview-loading>Loading…</p>
			{:else if !items.length}
				<p class="m-0 rounded-(--r-3) border border-dashed border-line px-6 py-10 text-center text-(length:--text-md)/(--lh) text-(--text-2)" data-overview-empty>{empty}</p>
			{:else if !shown.length}
				<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" data-overview-none>Nothing matches “{query}”.</p>
			{:else}
				<ul class="m-0 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]" data-overview-grid>
					{#each shown as item (item.id)}
						<li class="relative flex min-w-0 flex-col overflow-hidden p-card interactive" data-overview-card={item.id} oncontextmenu={(event) => openAt(event, item)}>
							<a href={item.href} class="flex min-w-0 flex-1 flex-col gap-2 text-inherit no-underline" onclick={(event) => onopen && !(event.metaKey || event.ctrlKey || event.shiftKey || event.button) && (event.preventDefault(), onopen(item.href, event))}>
								{#if item.image !== undefined}
									<div class="grid aspect-[16/10] w-full place-items-center overflow-hidden border-b border-line bg-(--sunken)" data-overview-preview>
										{#if item.image}<img src={imageSrc(item.image)} alt="" class="size-full object-cover object-top" loading="lazy" />{:else}<Icon name={icon ?? "file-text"} size={28} class="text-(--text-2)" />{/if}
									</div>
								{/if}
								<div class="flex min-w-0 flex-1 flex-col gap-1.5 px-4 pb-3 pt-3 pr-10">
									<span class={cx("truncate text-(length:--text-md)/(--lh) font-semibold text-fg", item.untitled && "italic")} title={item.title}>{item.title}</span>
									{#if item.excerpt}<span class="line-clamp-3 text-(length:--text-sm)/(--lh) text-(--text-2)" data-overview-excerpt>{item.excerpt}</span>{/if}
									{#if item.status || item.meta?.length}
										<span class="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
											{#if item.status}<Status label={item.status.label} tone={item.status.tone ?? "neutral"} />{/if}
											{#each item.meta ?? [] as fact}<span>{fact}</span>{/each}
										</span>
									{/if}
								</div>
							</a>
							{#if item.menu && itemMenu}
								<button type="button" class="absolute right-2 bottom-2 grid size-7 place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label="Menu for {item.title}" aria-haspopup="menu" data-overview-menu={item.id} onclick={(event) => (menu = menu?.item.id === item.id ? null : { item, anchor: event.currentTarget })}>
									<Icon name="ellipsis" size={14} />
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</div>
</div>

<!-- An each of one: its item keeps its value while it is taken away. A snippet's arguments are read lazily, and an item
chosen in the menu (Rename) clears \`menu\` while the menu is still drawn. -->
{#if itemMenu}
	{#each menu ? [menu] : [] as open (open)}{@render itemMenu({ item: open.item, anchor: open.anchor, point: open.point, onclose: () => (menu = null) })}{/each}
{/if}
