<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** A small fact on a row's own line: a word, a word with an icon, or a tag. */
	export interface PickerFact {
		text: string;
		icon?: IconName;
		mono?: boolean;
		tag?: boolean;
	}

	export interface PickerItem {
		value: string;
		label: string;
		/** A second line, or a note. */
		hint?: string;
		/** One fact at the row's end: `Note`, a count. */
		meta?: string;
		icon?: IconName;
		/** An agent's mark, for a model. */
		provider?: string;
		/** A heading it is listed under; items of a group stay together. */
		group?: string;
		/** Paths, branches and hashes. */
		mono?: boolean;
		/** Small words right after the label: `default`, `PR #176`. */
		tags?: string[];
		/** A line of its own between the label and the hint. */
		facts?: PickerFact[];
		/** The whole label wraps rather than being cut off. */
		wrap?: boolean;
		/** The part of the label the search matched is marked. */
		mark?: boolean;
		disabled?: boolean;
		/** Attributes on the row. */
		data?: Record<string, string | undefined>;
	}

	/** `name` cut at the first place it contains `query`, so the match can be marked. */
	function marked(name: string, query: string): [string, string, string] {
		const needle = query.trim().toLowerCase();
		const at = needle ? name.toLowerCase().indexOf(needle) : -1;
		return at < 0 ? [name, "", ""] : [name.slice(0, at), name.slice(at, at + needle.length), name.slice(at + needle.length)];
	}

	/** Keeps the highlighted row inside the scrolling list. */
	function reveal(node: HTMLElement, active: boolean) {
		const show = (on: boolean) => {
			if (on) node.scrollIntoView({ block: "nearest" });
		};
		show(active);
		return { update: show };
	}
</script>

<script lang="ts">
	/*
	 * Choose one or several from a list. Props in, callbacks out: the only state here is whether the list is open and,
	 * unless the host filters (`onquery`), what is typed in its search. It hangs from a button of its own, from a button
	 * the host draws (`trigger`), from something else on the page (`anchor`), or stands in place (`inline`). A host that
	 * follows a highlighted row (`activeId`) gets a combobox: the keys stay in the search and move the highlight. Replaces
	 * the model, repository, branch, reference and move-to pickers.
	 */
	import type { Snippet } from "svelte";
	import type { Placement } from "../anchor.ts";
	import Popover from "../controls/Popover.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Tag from "../Tag.svelte";
	import AgentLogo from "./AgentLogo.svelte";

	interface Props {
		items: PickerItem[];
		/** What is chosen: one value, or several with `multi`. */
		value?: string | readonly string[] | null;
		/** The list's name, and the button's when nothing is chosen. */
		label: string;
		multi?: boolean;
		/** A search field above the list. */
		search?: boolean;
		/** What the list says when nothing matches. */
		empty?: string;
		width?: number;
		placement?: Placement;
		open?: boolean;
		/** `value` is the item picked; `values` the whole choice after it (with `multi`, it toggles). */
		onchange?: (value: string, values: string[]) => void;
		/** Replaces the button. `toggle` opens and closes the list. */
		trigger?: Snippet<[{ open: boolean; toggle: () => void; selected: PickerItem[] }]>;
		class?: string;
		/** The list stands in place: no button, no popover. */
		inline?: boolean;
		/** Hangs from this element, without a button. */
		anchor?: HTMLElement | null;
		gap?: number;
		maxHeight?: number;
		/** The popover closed, or Escape in the search. */
		onclose?: () => void;
		/** The host filters: this is what is searched, and `items` is what matched. */
		query?: string;
		onquery?: (value: string) => void;
		placeholder?: string;
		/** Paths and branch names are typed in the search. */
		searchMono?: boolean;
		/** The caret starts in the search. */
		focusSearch?: boolean;
		/** How many are listed, at the end of the search. */
		count?: boolean;
		/** The highlighted row: the keys stay in the search and move it. Give `onactive` with it. */
		activeId?: string | null;
		onactive?: (value: string) => void;
		/** Still fetching. */
		loading?: boolean;
		loadingText?: string;
		/** The row being acted on: it spins, and nothing can be picked meanwhile. */
		busyId?: string | null;
		/** Why it did not work. */
		error?: string | null;
		/** The line under the list. */
		hint?: string | null;
		/** How a chosen row says so: a check at its end (`end`), a check before it (`start`), or `chosenLabel` too. */
		marker?: "end" | "start";
		chosenLabel?: string;
		/** Where the list was opened from: a row above the search goes back, as Backspace in an empty search does. */
		back?: string;
		onback?: () => void;
		/** Rows after the list, reached by the keys too: Create repository, New folder. */
		actions?: PickerItem[];
		onaction?: (value: string) => void;
		/** Above everything: a heading, the choices the list depends on. */
		header?: Snippet;
		/** Below everything. */
		footer?: Snippet;
		/** Replaces what an empty list says. */
		emptyContent?: Snippet;
		/** At the end of a group's heading. */
		groupAside?: Snippet<[string]>;
		/** Attributes on the panel. */
		data?: Record<string, string | undefined>;
	}

	let {
		items,
		value = null,
		label,
		multi = false,
		search = false,
		empty = "Nothing matches",
		width = 280,
		placement = "bottom-start",
		open = $bindable(false),
		onchange,
		trigger,
		class: klass = "",
		inline = false,
		anchor: anchorElement,
		gap,
		maxHeight = 360,
		onclose,
		query: hostQuery,
		onquery,
		placeholder = "Search",
		searchMono = false,
		focusSearch = false,
		count = false,
		activeId,
		onactive,
		loading = false,
		loadingText = "Loading…",
		busyId = null,
		error = null,
		hint = null,
		marker = "end",
		chosenLabel,
		back,
		onback,
		actions = [],
		onaction,
		header,
		footer,
		emptyContent,
		groupAside,
		data,
	}: Props = $props();
	const uid = $props.id();

	let own = $state<HTMLElement | null>(null);
	const anchor = $derived(anchorElement ?? own);
	let ownQuery = $state("");

	const hostFilters = $derived(!!onquery);
	const query = $derived(hostFilters ? (hostQuery ?? "") : ownQuery);
	/** The host follows a highlighted row. */
	const highlighting = $derived(!!onactive);
	const chosen = $derived(value === null ? [] : typeof value === "string" ? [value] : [...value]);
	const selected = $derived(items.filter((item) => chosen.includes(item.value)));
	const matches = $derived.by(() => {
		if (hostFilters) return items;
		const needle = query.trim().toLowerCase();
		return needle ? items.filter((item) => `${item.label} ${item.hint ?? ""}`.toLowerCase().includes(needle)) : items;
	});
	const groups = $derived.by(() => {
		const out = new Map<string, PickerItem[]>();
		for (const item of matches) out.set(item.group ?? "", [...(out.get(item.group ?? "") ?? []), item]);
		return [...out];
	});
	/** Everything the arrow keys stop at, top to bottom. */
	const stops = $derived([...groups.flatMap(([, list]) => list), ...actions]);
	const activeShown = $derived(!!activeId && stops.some((item) => item.value === activeId));
	const buttonText = $derived(selected.length === 0 ? label : selected.length === 1 ? selected[0]!.label : `${selected.length} selected`);
	const optionId = (id: string) => `${uid}-o-${id}`;

	function toggle() {
		open = !open;
		if (open) ownQuery = "";
	}

	function pick(item: PickerItem) {
		if (item.disabled || busyId !== null) return;
		const has = chosen.includes(item.value);
		const values = multi ? (has ? chosen.filter((v) => v !== item.value) : [...chosen, item.value]) : [item.value];
		onchange?.(item.value, values);
		if (!multi && !inline && !anchorElement) {
			open = false;
			own?.querySelector<HTMLElement>("button")?.focus();
		}
	}

	function act(item: PickerItem) {
		if (!item.disabled && busyId === null) onaction?.(item.value);
	}

	/** Enter takes the highlighted row; without a highlight, the only match or the one typed in full. */
	function enter() {
		if (highlighting) {
			const hit = stops.find((item) => item.value === activeId);
			if (hit) (actions.includes(hit) ? act : pick)(hit);
			return;
		}
		const hit = matches.length === 1 ? matches[0] : matches.find((item) => item.label === query.trim());
		if (hit) pick(hit);
	}

	function searchKey(event: KeyboardEvent) {
		// Keys typed here belong to this field, not to whatever is around it.
		if (highlighting && event.key !== "Escape") event.stopPropagation();
		if (event.key === "Escape" && onclose && inline) {
			event.preventDefault();
			event.stopPropagation();
			onclose();
		} else if (event.key === "Backspace" && back && onback && !query) {
			event.preventDefault();
			onback();
		} else if (event.key === "Enter") {
			event.preventDefault();
			enter();
		} else if (highlighting && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && stops.length) {
			event.preventDefault();
			const at = stops.findIndex((item) => item.value === activeId);
			const next = event.key === "Home" ? 0 : event.key === "End" ? stops.length - 1 : event.key === "ArrowDown" ? (at + 1) % stops.length : (at - 1 + stops.length) % stops.length;
			onactive?.(stops[next]!.value);
		}
	}

	/** Without a highlight, arrow keys walk the options, from the search field too. */
	function keydown(event: KeyboardEvent) {
		if (highlighting || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
		const list = (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="option"]:not([disabled])');
		if (!list.length) return;
		event.preventDefault();
		const at = [...list].indexOf(document.activeElement as HTMLElement);
		const next = event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 : event.key === "ArrowDown" ? (at + 1) % list.length : at <= 0 ? list.length - 1 : at - 1;
		list[next]!.focus();
	}

	// With a highlight, a press leaves the caret in the search: what is typed next goes there.
	function keepFocus(event: MouseEvent) {
		if (highlighting && search) event.preventDefault();
	}

	function focusOnMount(node: HTMLInputElement) {
		if (focusSearch) node.focus({ preventScroll: true });
	}

	function typed(event: Event & { currentTarget: HTMLInputElement }) {
		if (hostFilters) onquery?.(event.currentTarget.value);
		else ownQuery = event.currentTarget.value;
	}
</script>

{#snippet panel()}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class={cx("flex min-w-0 flex-col text-fg", !inline && !header && !footer && "gap-1")} onkeydown={keydown} data-picker-panel {...data}>
		{#if header}{@render header()}{/if}
		{#if back && onback}
			<button type="button" class="flex items-center gap-1 border-none bg-transparent px-2 pb-1 pt-2 text-left text-(length:--text-sm)/(--lh) text-(--text-2) hover:text-fg" data-picker-back onmousedown={keepFocus} onclick={() => onback()}>
				<Icon name="chevron-left" size={14} class="flex-none" />
				<span class="min-w-0 truncate">{back}</span>
			</button>
		{/if}
		{#if search}
			<label data-field="inset" class="flex items-center gap-2 border-b border-line px-3 py-2">
				<Icon name="search" size={16} class="flex-none text-(--text-2)" />
				<input
					use:focusOnMount
					type="text"
					role={highlighting ? "combobox" : undefined}
					aria-label={placeholder === "Search" ? `Search ${label.toLowerCase()}` : placeholder}
					aria-expanded={highlighting ? stops.length > 0 : undefined}
					aria-controls={highlighting && matches.length ? `${uid}-list` : undefined}
					aria-activedescendant={highlighting && activeShown ? optionId(activeId!) : undefined}
					aria-autocomplete={highlighting ? "list" : undefined}
					autocomplete="off"
					spellcheck="false"
					value={query}
					{placeholder}
					class={cx("min-w-0 flex-1 border-none bg-transparent p-0 text-fg placeholder:text-(--text-2)", searchMono ? "font-mono text-(length:--text-sm)/(--lh) placeholder:font-sans" : "text-(length:--text-md)/(--lh)")}
					oninput={typed}
					onkeydown={searchKey}
				/>
				{#if loading}<Spinner size={14} />{:else if count}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{items.length}</span>{/if}
			</label>
		{/if}

		<!-- The listbox holds only options: with none, what stands in for them sits outside it. -->
		{#if matches.length}
			<div id="{uid}-list" role="listbox" aria-label={label} aria-multiselectable={multi || undefined} aria-busy={loading || undefined} class="flex max-h-[min(296px,45vh)] flex-col gap-0.5 overflow-y-auto overscroll-contain p-1">
				{#each groups as [group, list] (group)}
					{#if group}
						<span class="flex flex-none items-center gap-2 px-2 pb-0.5 pt-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" data-picker-group={group}>
							<span class="min-w-0 flex-1 truncate">{group}</span>
							{#if groupAside}{@render groupAside(group)}{/if}
						</span>
					{/if}
					{#each list as item (item.value)}
						{@const on = chosen.includes(item.value)}
						{@const active = item.value === activeId}
						{@const busy = busyId === item.value}
						{@const [before, match, after] = item.mark ? marked(item.label, query) : [item.label, "", ""]}
						<button
							type="button"
							use:reveal={active}
							id={optionId(item.value)}
							role="option"
							tabindex={highlighting ? -1 : undefined}
							aria-selected={highlighting ? active : on}
							disabled={item.disabled || busyId !== null}
							title={item.wrap ? item.label : undefined}
							class={cx("flex min-h-8 w-full flex-none cursor-pointer items-center gap-2 rounded-(--r-2) border-none px-2 py-1 text-left text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150", active ? "bg-(--hover)" : on ? "bg-(--press)" : "bg-transparent hover:bg-(--hover)", item.disabled && "cursor-default opacity-50", busyId !== null && !busy && "opacity-50")}
							onmousedown={keepFocus}
							onpointermove={() => {
								if (highlighting && !active) onactive?.(item.value);
							}}
							onclick={() => pick(item)}
							{...item.data}
						>
							{#if marker === "start"}
								<span class="grid w-4 flex-none place-items-center self-start pt-0.5 text-accent-text" aria-hidden="true">{#if on && !busy}<Icon name="check" size={14} />{/if}</span>
							{/if}
							{#if item.provider}<AgentLogo provider={item.provider} size={16} />{:else if item.icon}<Icon name={item.icon} size={16} class="flex-none text-(--text-2)" />{/if}
							<span class="flex min-w-0 flex-1 flex-col gap-0.5">
								<span class="flex min-w-0 items-center gap-1.5">
									<span class={cx("min-w-0", item.wrap ? "[overflow-wrap:anywhere]" : "truncate", item.mono ? "font-mono" : "font-medium")}>{before}{#if match}<mark class="rounded-(--r-2) bg-accent-subtle text-fg">{match}</mark>{/if}{after}</span>
									{#each item.tags ?? [] as tag (tag)}<span class="inline-flex h-5 flex-none items-center rounded-(--r-2) border border-line px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-picker-tag={tag}>{tag}</span>{/each}
								</span>
								{#if item.facts?.length}
									<span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
										{#each item.facts as fact (fact.text)}
											{#if fact.tag}<Tag>{fact.text}</Tag>{:else}<span class={cx("flex flex-none items-center gap-1", fact.mono && "font-mono")}>{#if fact.icon}<Icon name={fact.icon} size={14} />{/if}{fact.text}</span>{/if}
										{/each}
									</span>
								{/if}
								{#if item.hint}<span class="truncate text-(--text-2)" title={item.wrap ? item.hint : undefined}>{item.hint}</span>{/if}
							</span>
							{#if busy}
								<Spinner size={14} />
							{:else}
								{#if item.meta}<span class="max-w-[45%] flex-none truncate text-(--text-2)">{item.meta}</span>{/if}
								{#if on && marker === "end"}<span class="flex flex-none items-center gap-1 text-(--text-2)"><Icon name="check" size={16} />{chosenLabel ?? ""}</span>{/if}
							{/if}
						</button>
					{/each}
				{/each}
			</div>
		{:else if !(error && !loading && !query.trim())}
			{#if emptyContent && !loading && !query.trim()}
				{@render emptyContent()}
			{:else}
				<span class="flex items-center gap-2 px-3 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{#if loading}<Spinner size={14} />{loadingText}{:else}{empty}{/if}</span>
			{/if}
		{/if}

		{#if error}<span role="alert" class="break-words border-t border-line px-3 py-2 text-(length:--text-sm)/(--lh) text-danger-text first:border-t-0">{error}</span>{/if}
		{#if hint}<span class="border-t border-line px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{hint}</span>{/if}
		{#if actions.length}
			<div class="border-t border-line p-1">
				{#each actions as item (item.value)}
					{@const active = item.value === activeId}
					<button
						type="button"
						id={optionId(item.value)}
						disabled={item.disabled || busyId !== null}
						class={cx("flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-(--r-2) border-none px-2.5 py-1.5 text-left text-(length:--text-md)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) disabled:opacity-60", active ? "bg-(--hover)" : "bg-transparent")}
						onmousedown={keepFocus}
						onpointermove={() => {
							if (highlighting && !active) onactive?.(item.value);
						}}
						onclick={() => act(item)}
						{...item.data}
					>
						{#if item.icon}<Icon name={item.icon} size={16} class="flex-none text-(--text-2)" />{/if}
						<span class="min-w-0 flex-1 truncate">{item.label}</span>
					</button>
				{/each}
			</div>
		{/if}
		{#if footer}{@render footer()}{/if}
	</div>
{/snippet}

{#if inline}
	{@render panel()}
{:else}
	{#if !anchorElement}
		<span bind:this={own} class={cx("inline-flex min-w-0", klass)} data-picker>
			{#if trigger}
				{@render trigger({ open, toggle, selected })}
			{:else}
				<button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={selected.length ? `${label}: ${buttonText}` : label} onclick={toggle} class="inline-flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-(--r-2) border border-line-strong bg-(--panel) px-2 text-(length:--text-sm)/(--lh) font-medium text-fg transition-colors duration-150 hover:bg-(--hover)">
					{#if selected.length === 1 && selected[0]!.provider}<AgentLogo provider={selected[0]!.provider} size={16} />{:else if selected.length === 1 && selected[0]!.icon}<Icon name={selected[0]!.icon} size={16} class="flex-none" />{/if}
					<span class={cx("min-w-0 truncate", selected.length === 1 && selected[0]!.mono && "font-mono font-normal")}>{buttonText}</span>
					<Icon name="chevron-down" size={14} class="flex-none" />
				</button>
			{/if}
		</span>
	{/if}
	{#if open || anchorElement}
		<Popover {anchor} {placement} {width} {gap} padding={0} {maxHeight} {label} onclose={() => { open = false; onclose?.(); }}>
			{@render panel()}
		</Popover>
	{/if}
{/if}
