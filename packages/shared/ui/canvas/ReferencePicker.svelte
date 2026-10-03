<script lang="ts" module>
	import type { ReferenceCardKind } from "./ReferenceCard.svelte";

	export interface ReferencePickerItem {
		id: string;
		kind: ReferenceCardKind;
		title: string;
		/** One fact beside the title: `NOTE`, a branch, a file size. */
		meta?: string;
		/** Rows with the same group stand under one heading, in the order the groups first appear. */
		group?: string;
	}

	/** Keeps the highlighted row inside the scrolling list. */
	function reveal(node: HTMLElement, active: boolean) {
		const show = (on: boolean) => {
			if (on) node.scrollIntoView({ block: "nearest" });
		};
		show(active);
		return { update: show };
	}

	const ICON = { image: "image", file: "file", link: "link", note: "note", context: "folder", code: "terminal", repo: "github", block: "note" } as const;
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** What matches the search, in the order to show it. */
		items: ReferencePickerItem[];
		query: string;
		/** The highlighted row. */
		activeId: string | null;
		/** More is still being fetched. */
		loading?: boolean;
		/** The row being added right now; nothing else can be picked meanwhile. */
		busyId?: string | null;
		placeholder?: string;
		/** Off: only the list, for a host that reads the search (and the keys) elsewhere, as "@" in a text does. */
		search?: boolean;
		/** Said when nothing matches. */
		empty?: string;
		onquery: (value: string) => void;
		onactive: (id: string) => void;
		onpick: (id: string) => void;
		/** Escape in the search field. */
		onclose?: () => void;
	}

	let { items, query, activeId, loading = false, busyId = null, placeholder = "Search…", search = true, empty = "Nothing to reference yet.", onquery, onactive, onpick, onclose }: Props = $props();
	const uid = $props.id();

	const optionId = (id: string) => `${uid}-o-${id}`;

	function searchKey(event: KeyboardEvent) {
		// Keys typed here belong to this field, not to whatever is around it.
		event.stopPropagation();
		if (event.key === "Escape") {
			event.preventDefault();
			onclose?.();
			return;
		}
		if (event.key === "Enter") {
			event.preventDefault();
			if (!busyId && activeId && items.some((item) => item.id === activeId)) onpick(activeId);
			return;
		}
		if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || items.length === 0) return;
		event.preventDefault();
		const at = items.findIndex((item) => item.id === activeId);
		const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
		onactive(items[next]!.id);
	}

	function focusOnMount(node: HTMLInputElement) {
		node.focus({ preventScroll: true });
	}
</script>

<!-- A small searchable list of things a document can point at. -->
<div class="flex flex-col text-fg" data-reference-picker>
	{#if search}
		<label class="flex items-center gap-[8px] border-b border-line px-[11px] py-[9px]">
			<Icon name="search" size={13} class="flex-none text-fg-4" />
			<input
				use:focusOnMount
				type="text"
				role="combobox"
				aria-label={placeholder}
				aria-expanded="true"
				aria-controls="{uid}-list"
				aria-activedescendant={activeId ? optionId(activeId) : undefined}
				aria-autocomplete="list"
				autocomplete="off"
				spellcheck="false"
				value={query}
				{placeholder}
				class="min-w-0 flex-1 border-none bg-transparent p-0 text-[13px] text-fg outline-none placeholder:text-fg-5"
				oninput={(event) => onquery(event.currentTarget.value)}
				onkeydown={searchKey}
			/>
			{#if loading}<Spinner size={11} />{/if}
		</label>
	{/if}

	<div id="{uid}-list" role="listbox" aria-label="Matches" class="flex max-h-[min(264px,40vh)] flex-col gap-[1px] overflow-y-auto overscroll-contain p-[5px]">
		{#each items as item, i (item.id)}
			{@const active = item.id === activeId}
			{#if item.group && item.group !== items[i - 1]?.group}
				<span class={cx("px-[8px] pb-[3px] font-mono text-[9.5px] font-medium tracking-[.05em] text-fg-5", i === 0 ? "pt-[4px]" : "pt-[9px]")}>{item.group.toUpperCase()}</span>
			{/if}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div
				use:reveal={active}
				id={optionId(item.id)}
				role="option"
				tabindex="-1"
				aria-selected={active}
				aria-disabled={busyId !== null}
				data-reference-option={item.title}
				class={cx("flex cursor-pointer items-center gap-[8px] rounded-[7px] px-[8px] py-[7px] text-[13px]", active ? "bg-hover-3" : "bg-transparent", busyId !== null && busyId !== item.id && "opacity-50")}
				onpointermove={() => {
					if (!active) onactive(item.id);
				}}
				onclick={() => {
					if (!busyId) onpick(item.id);
				}}
			>
				<Icon name={ICON[item.kind]} size={13} class="flex-none text-fg-4" />
				<span class="min-w-0 flex-1 truncate">{item.title}</span>
				{#if busyId === item.id}<Spinner size={11} />{:else if item.meta}<span class="max-w-[45%] flex-none truncate font-mono text-[10px] text-fg-5">{item.meta}</span>{/if}
			</div>
		{:else}
			<span class="px-[8px] py-[10px] text-[12px] leading-[1.4] text-fg-4">{#if loading}Loading…{:else if query.trim()}Nothing matches “{query.trim()}”.{:else}{empty}{/if}</span>
		{/each}
	</div>
</div>
