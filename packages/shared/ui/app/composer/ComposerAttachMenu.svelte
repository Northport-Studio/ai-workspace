<script lang="ts" module>
	import type { IconName } from "../../icons.ts";

	/** One place the paperclip attaches from: this device, a workspace file (@), a board, a repository, a screenshot, a link. */
	export interface ComposerAttachSource {
		id: string;
		label: string;
		icon: IconName;
		/** Said at the right of its row, lighter: "@". */
		hint?: string;
		run: () => void;
	}

	/** A thing of the workspace the message can read: a doc, a block, a prototype, a canvas, a goal, a project. */
	export interface ComposerAttachItem {
		id: string;
		label: string;
		icon: IconName;
		/** Its tag at the right: "Prototype", "Dev canvas", "In this doc". */
		kind: string;
		/** It is part of the chat's own place; otherwise it is attached as a link and stays where it is. */
		here: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The paperclip's menu, the same in every chat: this device, a screenshot, a repository, then a search over what the
	 * workspace has, split into what is in this place and what lives elsewhere (attached as a link, it stays there).
	 */
	import Icon from "../../Icon.svelte";
	import Menu from "../../controls/Menu.svelte";
	import MenuItem from "../../controls/MenuItem.svelte";

	interface Props {
		anchor: HTMLElement | null;
		sources: ComposerAttachSource[];
		/** The searchable things. Left out, the menu is only its sources. */
		items?: ComposerAttachItem[];
		/** The heading of the things in the place: "In this doc", "In this project". */
		hereLabel?: string;
		onitem?: (id: string) => void;
		onclose: () => void;
	}

	let { anchor, sources, items = [], hereLabel = "In this place", onitem, onclose }: Props = $props();

	let query = $state("");
	const LIMIT = 6;
	const found = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return q ? items.filter((item) => item.label.toLowerCase().includes(q) || item.kind.toLowerCase().includes(q)) : items;
	});
	const here = $derived(found.filter((item) => item.here).slice(0, LIMIT));
	const elsewhere = $derived(found.filter((item) => !item.here).slice(0, LIMIT));
	const searchable = $derived(items.length > 0 && !!onitem);
</script>

{#snippet row(item: ComposerAttachItem)}
	<MenuItem onselect={() => (onclose(), onitem?.(item.id))}>
		{#snippet leading()}<Icon name={item.icon} size={16} class="flex-none text-fg-muted" />{/snippet}
		<span class="flex min-w-0 flex-1 items-center gap-2" data-attach-item={item.id} data-attach-here={item.here ? "" : undefined}>
			<span class="min-w-0 flex-1 truncate">{item.label}</span>
			<span class={["flex-none rounded-control px-1.5 text-small", item.here ? "bg-ok-bg text-ok-text" : "bg-info-bg text-info-text"]}>{item.kind}</span>
		</span>
	</MenuItem>
{/snippet}

<Menu {anchor} placement="top-start" width={searchable ? 360 : 248} label="Attach" {onclose}>
	{#each sources as source (source.id)}
		<MenuItem onselect={() => (onclose(), source.run())}>
			{#snippet leading()}<Icon name={source.icon} size={16} class="flex-none text-fg-muted" />{/snippet}
			<span class="flex min-w-0 flex-1 items-center gap-2" data-attach-from={source.id}><span class="min-w-0 flex-1 truncate">{source.label}</span>{#if source.hint}<span class="flex-none text-fg-muted">{source.hint}</span>{/if}</span>
		</MenuItem>
	{/each}
	{#if searchable}
		<div class="mx-1 my-1 border-t border-line"></div>
		<label class="mx-1 flex h-9 flex-none items-center gap-2 rounded-control border border-line-strong bg-bg px-2.5">
			<Icon name="search" size={14} class="flex-none text-fg-muted" />
			<input class="min-w-0 flex-1 border-none bg-transparent text-small text-fg outline-none" placeholder="Find a doc, block, prototype, canvas, goal…" aria-label="Find something to attach" bind:value={query} data-attach-search />
		</label>
		<div class="max-h-[320px] overflow-y-auto">
			{#if here.length}
				<p class="m-0 px-2 pb-1 pt-2.5 text-small font-semibold text-fg-muted" data-attach-section="here">{hereLabel}</p>
				{#each here as item (item.id)}{@render row(item)}{/each}
			{/if}
			{#if elsewhere.length}
				<p class="m-0 px-2 pb-1 pt-2.5 text-small font-semibold text-fg-muted" data-attach-section="elsewhere">Elsewhere in the workspace · attached as a link</p>
				{#each elsewhere as item (item.id)}{@render row(item)}{/each}
			{/if}
			{#if !here.length && !elsewhere.length}<p class="m-0 px-2 py-2 text-small text-fg-muted">Nothing matches.</p>{/if}
		</div>
	{:else}
		<p class="m-0 px-3 pb-1 pt-1.5 text-small text-fg-muted">Up to 50 MB each. Paste or drop files on the box too.</p>
	{/if}
</Menu>
