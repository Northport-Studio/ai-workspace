<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { WorkRef } from "./composer/work.ts";

	/** A pinned thing as a card of the overview. */
	export interface PinnedCard {
		/** `refKey` of its ref. */
		key: string;
		title: string;
		/** "Project · Working", "Pull request", "Branch · ai-workspace". */
		detail: string;
		icon: IconName;
		href: string;
		ref: WorkRef;
	}

	/** A pin whose target is archived or not there any more: shown muted, only to be unpinned. */
	export interface MissingPinCard {
		key: string;
		title: string;
		/** "Archived", "Can't be found". */
		detail: string;
		ref: WorkRef;
	}
</script>

<script lang="ts">
	/*
	 * The overview's Pinned section: a card per pin, and a last cell that takes drops. Anything that carries refs
	 * (a sidebar row, a pull request, the context box's grip) dropped anywhere on it is pinned, before the card under
	 * the pointer or after it by its side; a card dragged within it moves. Stateless: the pins live in the preferences.
	 */
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import { dragKinds } from "../dnd/item.ts";
	import { refsOfDrop, setRefDrag } from "./composer/work.ts";

	interface Props {
		items: PinnedCard[];
		/** Pins whose target is archived or gone, after the cards. They are not counted anywhere else. */
		missing?: MissingPinCard[];
		/** Pins may be added and moved: the drop cell is there. */
		canEdit?: boolean;
		onnavigate: (href: string) => void;
		/** Refs dropped at `at` (an index among the cards): pinned there, or moved there when already pinned. */
		ondrop?: (refs: WorkRef[], at: number) => void;
		onunpin?: (card: PinnedCard | MissingPinCard) => void;
	}

	let { items, missing = [], canEdit = false, onnavigate, ondrop, onunpin }: Props = $props();

	/** Where a drop would go, while something that carries refs is over the grid. */
	let dropAt = $state<number | null>(null);
	let menu = $state<{ card: PinnedCard; anchor: HTMLElement } | null>(null);
	const takes = (event: DragEvent) => !!ondrop && canEdit && dragKinds(event.dataTransfer?.types).items;

	function over(event: DragEvent, index: number | null, element?: HTMLElement) {
		if (!takes(event)) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "link";
		if (index === null || !element) return void (dropAt = items.length);
		const box = element.getBoundingClientRect();
		dropAt = index + (event.clientX > box.left + box.width / 2 ? 1 : 0);
	}

	function drop(event: DragEvent) {
		if (!takes(event)) return;
		event.preventDefault();
		event.stopPropagation();
		const at = dropAt ?? items.length;
		dropAt = null;
		const refs = refsOfDrop(event.dataTransfer);
		if (refs.length) ondrop?.(refs, at);
	}

	/** Closes the menu, then acts on the card it was for (read before the menu is gone). */
	function close(then: (card: PinnedCard) => void) {
		const picked = menu?.card;
		menu = null;
		if (picked) then(picked);
	}

	function go(event: MouseEvent, href: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		onnavigate(href);
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={["grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 rounded-(--r-3)", dropAt !== null && "outline-2 outline-offset-4 outline-dashed outline-accent-text"]}
	data-pinned-grid={items.length}
	data-pin-drop={ondrop && canEdit ? "" : undefined}
	data-drop={dropAt !== null ? "pin" : undefined}
	ondragover={(event) => over(event, null)}
	ondragleave={(event) => !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null) && (dropAt = null)}
	ondrop={drop}
>
	{#each items as card, index (card.key)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class={["group relative flex min-w-0 items-start gap-2 p-card interactive px-3 py-3", dropAt === index && "shadow-[-3px_0_0_0_var(--accent)]", dropAt === index + 1 && index === items.length - 1 && "shadow-[3px_0_0_0_var(--accent)]"]}
			data-pinned-card={card.key}
			ondragover={(event) => over(event, index, event.currentTarget)}
		>
			{#if canEdit}
				<span class="mt-0.5 flex flex-none cursor-grab text-(--text-2)" aria-hidden="true" data-pinned-grip><Icon name="grip-vertical" size={12} /></span>
			{/if}
			<a
				href={card.href}
				class="flex min-w-0 flex-1 items-start gap-2 text-fg no-underline"
				draggable="true"
				ondragstart={(event) => setRefDrag(event.dataTransfer, card.ref)}
				onclick={(event) => go(event, card.href)}
			>
				<Icon name={card.icon} size={16} class="mt-0.5 flex-none text-(--text-2)" />
				<span class="flex min-w-0 flex-1 flex-col">
					<span class="truncate text-(length:--text-md)/(--lh) font-medium" title={card.title}>{card.title}</span>
					<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-pinned-detail>{card.detail}</span>
				</span>
			</a>
			{#if onunpin && canEdit}
				<button
					type="button"
					class="grid size-7 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) opacity-0 hover:bg-(--hover) hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 max-sm:opacity-100"
					aria-label={`More for ${card.title}`}
					aria-haspopup="menu"
					data-pinned-menu={card.key}
					onclick={(event) => (menu = { card, anchor: event.currentTarget })}
				><Icon name="ellipsis" size={14} /></button>
			{/if}
		</div>
	{/each}
	{#each missing as card (card.key)}
		<div class="flex min-w-0 items-start gap-2 rounded-(--r-3) border border-dashed border-line bg-transparent px-3 py-3 text-(--text-2)" data-pinned-missing={card.key} role="group" aria-label={`${card.title}: ${card.detail}`}>
			<Icon name="pin" size={16} class="mt-0.5 flex-none" />
			<span class="flex min-w-0 flex-1 flex-col">
				<span class="truncate text-(length:--text-md)/(--lh)" title={card.title}>{card.title}</span>
				<span class="truncate text-(length:--text-sm)/(--lh)" data-pinned-detail>{card.detail}</span>
			</span>
			{#if onunpin}
				<button
					type="button"
					class="flex-none rounded-(--r-2) border-none bg-transparent px-2 py-1 text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg"
					aria-label={`Unpin ${card.title}`}
					data-pinned-missing-unpin={card.key}
					onclick={() => onunpin?.(card)}
				>Unpin</button>
			{/if}
		</div>
	{/each}
	{#if canEdit && ondrop}
		<div
			class={["flex min-h-[60px] items-center justify-center gap-2 rounded-(--r-3) border border-dashed px-3 text-(length:--text-sm)/(--lh)", dropAt === items.length ? "border-accent-text bg-accent-subtle text-accent-text" : "border-line-strong text-(--text-2)"]}
			data-pinned-drop
		>
			<Icon name="pin" size={14} class="flex-none" />Drop anything here to pin it
		</div>
	{:else if !items.length && !missing.length}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-pinned-empty>Nothing pinned yet</p>
	{/if}
</div>

{#if menu}
	{@const card = menu.card}
	<Menu anchor={menu.anchor} placement="bottom-end" width={200} label={card.title} onclose={() => (menu = null)}>
		<MenuItem onselect={() => close((picked) => onnavigate(picked.href))}>
			{#snippet leading()}<Icon name="external-link" size={14} />{/snippet}
			Open
		</MenuItem>
		<MenuItem onselect={() => close((picked) => onunpin?.(picked))}>
			{#snippet leading()}<Icon name="pin" size={14} />{/snippet}
			<span data-pinned-unpin>Unpin</span>
		</MenuItem>
	</Menu>
{/if}
