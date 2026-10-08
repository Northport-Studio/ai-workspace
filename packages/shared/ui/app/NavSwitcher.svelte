<script lang="ts" module>
	export interface NavSwitcherItem {
		id: string;
		name: string;
		/** Where choosing it goes. With it the row is a link (it can be opened in a new tab); `onselect` is still called. */
		href?: string;
		/** A status dot before the name: the workspace's runner is online (green) or not (red). Omit for none. */
		online?: boolean;
		/** A small picture before the name (a workspace's logo); the status dot then sits on its corner. */
		logo?: string | null;
		/** An agent is at work there: a small marker after the name. */
		working?: boolean;
		/** A few words after the name: "setting up", "archived". */
		note?: string;
	}

	export interface NavSwitcherAction {
		id: string;
		label: string;
		href?: string;
	}
</script>

<script lang="ts">
	import { portal } from "../anchor.ts";
	import Avatar from "../Avatar.svelte";
	import { floating } from "../controls/floating.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		/** What the button says: the name of the current organization or workspace. */
		label: string;
		/** What the menu is for: "Switch workspace". Names the button (with `label`) and the menu. */
		title: string;
		items: NavSwitcherItem[];
		currentId: string;
		/** Rows under the list: "New workspace…", "All workspaces". */
		actions?: NavSwitcherAction[];
		open: boolean;
		ontoggle: (open: boolean) => void;
		onselect: (id: string) => void;
		onaction?: (id: string) => void;
		/** `strong`: the workspace name (14px semibold). `muted`: the organization before it (mono, quiet). */
		tone?: "strong" | "muted";
		/** A colour tile with the first letter before each name (organizations). */
		tiles?: boolean;
		/** The list gets a search field once it is longer than this. */
		searchAbove?: number;
		/** The list is being read: a spinner while there is nothing to show yet. */
		loading?: boolean;
		/** Said when the list is empty. */
		empty?: string;
		/** A picture before the label on the button (the open workspace's logo). */
		logo?: string | null;
		/** Extra classes for the button: the widths it may take in the header. */
		class?: string;
	}

	let { label, title, items, currentId, actions = [], open, ontoggle, onselect, onaction, tone = "strong", tiles = false, searchAbove = 8, loading = false, empty = "Nothing here yet.", logo = null, class: klass = "" }: Props = $props();

	let trigger = $state<HTMLButtonElement>();
	let panel = $state<HTMLDivElement>();
	let search = $state<HTMLInputElement>();
	let query = $state("");

	const searchable = $derived(items.length > searchAbove);
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return searchable && q ? items.filter((item) => item.name.toLowerCase().includes(q)) : items;
	});

	// Tile colours go by position in the list, as in the organization switcher of the organization pages.
	const TILES = ["bg-surface-active!", "bg-surface-active!", "bg-surface-active!", "bg-surface-active!", "bg-surface-active!"];
	const tile = (id: string) => TILES[Math.max(0, items.findIndex((item) => item.id === id)) % TILES.length]!;

	const rows = () => (panel ? [...panel.querySelectorAll<HTMLElement>('[role^="menuitem"]')] : []);

	// Opening: the search field takes focus when there is one, otherwise the current row. Closing forgets the search.
	$effect(() => {
		if (!open) {
			query = "";
			return;
		}
		if (!panel) return;
		queueMicrotask(() => {
			if (search) return search.focus();
			const list = rows();
			(list.find((row) => row.getAttribute("aria-checked") === "true") ?? list[0] ?? panel)?.focus();
		});
	});

	function close(refocus = true) {
		ontoggle(false);
		if (refocus) trigger?.focus();
	}

	/** Letters typed in a list without a search field jump to the next name that starts with them. */
	let typed = "";
	let typedTimer: ReturnType<typeof setTimeout> | undefined;

	function typeAhead(key: string, list: HTMLElement[], at: number) {
		clearTimeout(typedTimer);
		typed += key.toLowerCase();
		typedTimer = setTimeout(() => (typed = ""), 700);
		// One letter typed again walks through the names that start with it.
		const from = typed.length === 1 ? at + 1 : Math.max(0, at);
		for (let i = 0; i < list.length; i++) {
			const row = list[(from + i) % list.length]!;
			if ((row.dataset.name ?? "").startsWith(typed)) return row.focus();
		}
	}

	function keydown(event: KeyboardEvent) {
		const list = rows();
		const active = document.activeElement as HTMLElement | null;
		const at = active ? list.indexOf(active) : -1;
		const inSearch = !!search && active === search;
		let next: HTMLElement | undefined;
		if (event.key === "ArrowDown") next = list[at + 1] ?? (search && !inSearch ? search : list[0]);
		else if (event.key === "ArrowUp") next = at > 0 ? list[at - 1] : at === 0 && search ? search : list[list.length - 1];
		else if (event.key === "Home" && !inSearch) next = list[0];
		else if (event.key === "End" && !inSearch) next = list[list.length - 1];
		else if (event.key === "Tab") return close(false);
		else if (event.key === "Enter" && inSearch) {
			// Enter in the search field takes the first match.
			event.preventDefault();
			return void panel?.querySelector<HTMLElement>("[data-nav-item]")?.click();
		} else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
			if (search) {
				// Typing anywhere in the menu goes on in the search field.
				if (!inSearch) search.focus();
				return;
			}
			if (event.key === " " && !typed) return;
			event.preventDefault();
			return typeAhead(event.key, list, at);
		} else return;
		event.preventDefault();
		next?.focus();
	}

	function choose(id: string) {
		ontoggle(false);
		onselect(id);
	}

	function act(id: string) {
		ontoggle(false);
		onaction?.(id);
	}

	const ROW = "flex min-w-0 items-center gap-[9px] rounded-control border-none bg-transparent px-[8px] py-[7px] text-left text-small text-fg no-underline outline-none transition-colors duration-100 hover:bg-surface-active focus-visible:bg-surface-active";
</script>

<button
	bind:this={trigger}
	type="button"
	aria-haspopup="menu"
	aria-expanded={open}
	aria-label={`${title}: ${label}`}
	title={label}
	onclick={() => ontoggle(!open)}
	onkeydown={(event) => {
		// Arrow down opens it, as on a menu button.
		if (event.key === "ArrowDown" && !open) {
			event.preventDefault();
			ontoggle(true);
		}
	}}
	class={cx(
		"-mx-[5px] flex min-w-0 items-center gap-[4px] rounded-control border-none px-[5px] py-[4px] text-left transition-colors duration-100",
		tone === "strong" ? "text-small font-semibold text-fg" : "font-mono text-small text-fg-muted hover:text-fg",
		open ? "bg-surface-hover text-fg" : "bg-transparent hover:bg-surface-hover",
		klass,
	)}
>
	{#if logo}<Avatar name={label} src={logo} square size={18} class="mr-[2px]" />{/if}
	<span class="min-w-0 truncate">{label}</span>
	<Icon name="chevron-down" size={11} class={cx("flex-none transition-transform duration-100", tone === "strong" ? "text-fg-muted" : "text-fg-muted", open && "rotate-180")} />
</button>

{#if open}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		bind:this={panel}
		use:portal
		use:floating={{ anchor: trigger ?? null, placement: "bottom-start", gap: 7, onoutside: () => ontoggle(false), onescape: () => close() }}
		onkeydown={keydown}
		tabindex="-1"
		data-nav-switcher-panel
		class="z-[60] flex max-h-[min(440px,calc(100vh_-_70px))] w-[290px] max-w-[calc(100vw_-_16px)] flex-col rounded-panel border border-line-strong bg-surface text-fg shadow-overlay outline-none"
	>
		{#if searchable}
			<label class="flex flex-none items-center gap-[8px] border-b border-line px-[12px] py-[9px] text-fg-muted">
				<Icon name="search" size={13} class="flex-none" />
				<input
					bind:this={search}
					bind:value={query}
					type="text"
					autocomplete="off"
					spellcheck="false"
					aria-label={`Search · ${title}`}
					placeholder="Search…"
					class="min-w-0 flex-1 border-none bg-transparent p-0 text-small text-fg outline-none placeholder:text-fg-muted"
				/>
			</label>
		{/if}
		<div role="menu" aria-label={title} class="flex min-h-0 flex-1 flex-col overflow-y-auto p-[5px]">
			{#each shown as item (item.id)}
				{@const current = item.id === currentId}
				<svelte:element
					this={item.href ? "a" : "button"}
					href={item.href}
					type={item.href ? undefined : "button"}
					role="menuitemradio"
					aria-checked={current}
					tabindex="-1"
					data-nav-item={item.id}
					data-name={item.name.toLowerCase()}
					onclick={() => choose(item.id)}
					class={ROW}
				>
					{#if tiles}
						<Avatar name={item.name} seed={item.id} accent square letters={1} size={20} class={cx("!text-small", tile(item.id))} />
					{:else if item.logo}
						<span class="relative flex-none">
							<Avatar name={item.name} seed={item.id} src={item.logo} square size={18} />
							{#if item.online !== undefined}<span class="absolute -bottom-[2px] -right-[2px] grid place-items-center rounded-full bg-surface p-[1px]"><StatusDot tone={item.online ? "green" : "red"} size={5} label={item.online ? "runner online" : "runner offline"} /></span>{/if}
						</span>
					{:else if item.online !== undefined}
						<span class="grid w-[10px] flex-none place-items-center"><StatusDot tone={item.online ? "green" : "red"} size={6} label={item.online ? "runner online" : "runner offline"} /></span>
					{/if}
					<span class="min-w-0 flex-1 truncate" title={item.name}>{item.name}</span>
					{#if item.note}<span class="flex-none font-mono text-small text-fg-muted">{item.note}</span>{/if}
					{#if item.working}
						<span class="flex flex-none items-center gap-[5px] font-mono text-small text-accent-text" data-working>
							<span class="size-[5px] rounded-full bg-accent" aria-hidden="true"></span>working
						</span>
					{/if}
					<span class="w-[12px] flex-none text-accent-text" aria-hidden="true">{#if current}<Icon name="check" size={12} />{/if}</span>
				</svelte:element>
			{:else}
				<div class="flex items-center gap-[8px] px-[8px] py-[10px] text-small text-fg-muted">
					{#if loading}<Spinner size={11} /> Loading…{:else if query.trim()}Nothing matches “{query.trim()}”.{:else}{empty}{/if}
				</div>
			{/each}
			{#if actions.length > 0}
				<div class="mx-[3px] my-[4px] h-px flex-none bg-line" role="separator"></div>
				{#each actions as action (action.id)}
					<svelte:element
						this={action.href ? "a" : "button"}
						href={action.href}
						type={action.href ? undefined : "button"}
						role="menuitem"
						tabindex="-1"
						data-nav-action={action.id}
						data-name={action.label.toLowerCase()}
						onclick={() => act(action.id)}
						class={cx(ROW, "text-fg hover:text-fg")}
					>
						{action.label}
					</svelte:element>
				{/each}
			{/if}
		</div>
	</div>
{/if}
