<script lang="ts" module>
	import type { ReferenceCardKind } from "./ReferenceCard.svelte";

	export interface ReferencePickerItem {
		id: string;
		kind: ReferenceCardKind;
		title: string;
		/** One fact beside the title: `Note`, a branch, a file size. */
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

	const ICON = { image: "image", file: "file", link: "link", note: "note", context: "folder", code: "code", repo: "repo", block: "note", doc: "file-text", project: "folder", prototype: "square-dashed", canvas: "grid", research: "search", branch: "branch", pr: "pull-request" } as const;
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
		/** Where the list was opened from (a repository, before its files): a row above the search goes back to it, as Backspace in an empty field does. */
		back?: string;
		onback?: () => void;
	}

	let { items, query, activeId, loading = false, busyId = null, placeholder = "Search…", search = true, empty = "Nothing to reference yet.", onquery, onactive, onpick, onclose, back, onback }: Props = $props();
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
		if (event.key === "Backspace" && back && onback && !query) {
			event.preventDefault();
			onback();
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

	// A press on a row or on the way back leaves the caret in the search: what is typed next (a file's lines) goes there.
	function keepFocus(event: MouseEvent) {
		if (search) event.preventDefault();
	}

	function focusOnMount(node: HTMLInputElement) {
		node.focus({ preventScroll: true });
	}
</script>

<!-- A small searchable list of things a document can point at. -->
<div class="flex flex-col text-fg" data-reference-picker>
	{#if back && onback}
		<button type="button" class="flex items-center gap-1 border-none bg-transparent px-2 pb-1 pt-2 text-left text-small text-fg-muted hover:text-fg" data-reference-back onmousedown={keepFocus} onclick={() => onback()}>
			<Icon name="chevron-left" size={14} class="flex-none" />
			<span class="min-w-0 truncate">{back}</span>
		</button>
	{/if}
	{#if search}
		<label data-field="inset" class="flex items-center gap-2 border-b border-line px-3 py-2">
			<Icon name="search" size={16} class="flex-none text-fg-muted" />
			<input
				use:focusOnMount
				type="text"
				role="combobox"
				aria-label={placeholder}
				aria-expanded={items.length > 0}
				aria-controls={items.length > 0 ? `${uid}-list` : undefined}
				aria-activedescendant={activeId && items.some((item) => item.id === activeId) ? optionId(activeId) : undefined}
				aria-autocomplete="list"
				autocomplete="off"
				spellcheck="false"
				value={query}
				{placeholder}
				class="min-w-0 flex-1 border-none bg-transparent p-0 text-body text-fg placeholder:text-fg-muted"
				oninput={(event) => onquery(event.currentTarget.value)}
				onkeydown={searchKey}
			/>
			{#if loading}<Spinner size={14} />{/if}
		</label>
	{/if}

	<!-- The listbox holds only options: with none, what stands in for them sits outside it. -->
	{#if items.length > 0}
		<div id="{uid}-list" role="listbox" aria-label="Matches" class="flex max-h-[min(264px,40vh)] flex-col gap-px overflow-y-auto overscroll-contain p-1">
			{#each items as item, i (item.id)}
				{@const active = item.id === activeId}
				{#if item.group && item.group !== items[i - 1]?.group}
					<span class={cx("px-2 pb-1 text-small font-medium text-fg-muted", i === 0 ? "pt-1" : "pt-2")}>{item.group}</span>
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
					class={cx("flex min-h-8 cursor-pointer items-center gap-2 rounded-control px-2 py-1 text-body", active ? "bg-surface-hover" : "bg-transparent", busyId !== null && busyId !== item.id && "opacity-50")}
					onmousedown={keepFocus}
					onpointermove={() => {
						if (!active) onactive(item.id);
					}}
					onclick={() => {
						if (!busyId) onpick(item.id);
					}}
				>
					<Icon name={ICON[item.kind]} size={16} class="flex-none text-fg-muted" />
					<span class="min-w-0 flex-1 truncate">{item.title}</span>
					{#if busyId === item.id}<Spinner size={14} />{:else if item.meta}<span class="max-w-[45%] flex-none truncate text-small text-fg-muted">{item.meta}</span>{/if}
				</div>
			{/each}
		</div>
	{:else}
		<span class="px-3 py-3.5 text-small text-fg-muted">{#if loading}Loading…{:else if query.trim()}Nothing matches “{query.trim()}”.{:else}{empty}{/if}</span>
	{/if}
</div>
