<script lang="ts" module>
	import type { IconName } from "../../icons.ts";

	/** One place the paperclip attaches from: this device, a workspace file (@), a board, a repository, a screenshot, a link. */
	export interface ComposerAttachSource {
		id: string;
		label: string;
		icon: IconName;
		/** Said at the right of its row, lighter: "@", "⌘U". */
		hint?: string;
		/** A second, lighter line under the label: where it attaches from ("uploads/, canvas notes, docs"). */
		detail?: string;
		run: () => void;
	}

	/** One thing of the workspace the menu's search finds: a doc, a block, a prototype, a canvas, a goal, a project. */
	export interface ComposerAttachItem {
		id: string;
		label: string;
		icon: IconName;
		/** Its kind, as the badge at the right says it: "Prototype", "Dev canvas". */
		badge: string;
		/** It is part of the chat's place: attached as itself. Otherwise it is attached as a link. */
		inPlace: boolean;
	}

	/** The search of the menu: the workspace's things, split into the place's and the rest. */
	export interface ComposerAttachFind {
		/** The place, as its section says it: "In this project". */
		place: string;
		items: ComposerAttachItem[];
		onpick: (id: string) => void;
	}
</script>

<script lang="ts">
	/*
	 * The paperclip's menu: every place a composer attaches from, the same in every chat. With `find`, a search over the
	 * workspace's docs, blocks, prototypes, canvases and goals follows, split into what is in the chat's place and what is
	 * elsewhere (attached as a link: it stays where it is).
	 */
	import type { Snippet } from "svelte";
	import Icon from "../../Icon.svelte";
	import Menu from "../../controls/Menu.svelte";
	import MenuItem from "../../controls/MenuItem.svelte";

	interface Props {
		anchor: HTMLElement | null;
		sources: ComposerAttachSource[];
		find?: ComposerAttachFind | null;
		/** The menu's name: "Add". */
		label?: string;
		/** Said under the rows when there is no search; null for nothing. */
		note?: string | null;
		/** More rows after the sources: the start composer's "Before the agent starts" and "Create an empty project". */
		extra?: Snippet;
		placement?: "top-start" | "bottom-start";
		onclose: () => void;
	}

	let { anchor, sources, find = null, label = "Attach", placement = "top-start", note = "Up to 50 MB each. Paste or drop files on the box too.", extra, onclose }: Props = $props();

	let query = $state("");
	/** Rows per section while nothing is typed; a search lists more. */
	const SHOWN = 6;
	const matching = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const items = find?.items ?? [];
		return q ? items.filter((item) => item.label.toLowerCase().includes(q) || item.badge.toLowerCase().includes(q)) : items;
	});
	const here = $derived(matching.filter((item) => item.inPlace).slice(0, query ? 20 : SHOWN));
	const elsewhere = $derived(matching.filter((item) => !item.inPlace).slice(0, query ? 20 : SHOWN));
</script>

{#snippet row(item: ComposerAttachItem)}
	<MenuItem onselect={() => (onclose(), find?.onpick(item.id))}>
		{#snippet leading()}<Icon name={item.icon} size={16} class="flex-none text-(--text-2)" />{/snippet}
		<span class="flex min-w-0 flex-1 items-center gap-2" data-attach-item={item.id} data-attach-in-place={item.inPlace ? "" : undefined}>
			<span class="min-w-0 flex-1 truncate">{item.label}</span>
			<span class={["flex-none rounded-(--r-2) px-1.5 text-(length:--text-sm)/(--lh)", item.inPlace ? "bg-ok-bg text-ok-text" : "bg-info-bg text-info-text"]}>{item.badge}</span>
		</span>
	</MenuItem>
{/snippet}

<Menu {anchor} {placement} width={find ? 372 : extra ? 320 : 248} {label} {onclose}>
	{#each sources as source (source.id)}
		<MenuItem onselect={() => (onclose(), source.run())}>
			{#snippet leading()}<Icon name={source.icon} size={16} class="flex-none text-(--text-2)" />{/snippet}
			<span class="flex min-w-0 flex-1 items-center gap-2" data-attach-from={source.id}>
				<span class="min-w-0 flex-1">
					<span class="block truncate">{source.label}</span>
					{#if source.detail}<span class="block truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{source.detail}</span>{/if}
				</span>
				{#if source.hint}<span class="flex-none text-(--text-2)">{source.hint}</span>{/if}
			</span>
		</MenuItem>
	{/each}
	{#if find}
		<div class="my-1 h-px bg-line" role="separator"></div>
		<label class="mx-1 mb-1 mt-0.5 flex h-[34px] items-center gap-2 rounded-(--r-2) border border-line-strong bg-bg px-2">
			<Icon name="search" size={14} class="flex-none text-(--text-2)" />
			<input class="min-w-0 flex-1 border-none bg-transparent text-(length:--text-md)/(--lh) text-fg outline-none placeholder:text-(--text-2)" placeholder="Find a doc, block, prototype, canvas, goal…" aria-label="Find something to attach" bind:value={query} data-attach-search />
		</label>
		{#if here.length}
			<p class="m-0 px-2 pb-0.5 pt-2 text-(length:--text-sm)/(--lh) font-bold text-(--text-2)" data-attach-section="here">{find.place}</p>
			{#each here as item (item.id)}{@render row(item)}{/each}
		{/if}
		{#if elsewhere.length}
			<p class="m-0 px-2 pb-0.5 pt-2 text-(length:--text-sm)/(--lh) font-bold text-(--text-2)" data-attach-section="elsewhere">Elsewhere in the workspace · attached as a link</p>
			{#each elsewhere as item (item.id)}{@render row(item)}{/each}
		{/if}
		{#if !here.length && !elsewhere.length}<p class="m-0 px-2 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{query ? "Nothing matches." : "Nothing else in the workspace yet."}</p>{/if}
	{:else if note}
		<p class="m-0 px-3 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{note}</p>
	{/if}
	{#if extra}{@render extra()}{/if}
</Menu>
