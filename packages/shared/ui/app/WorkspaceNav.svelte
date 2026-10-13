<script lang="ts" module>
	import type { BoardIcon } from "../../src/contract/sheet.ts";
	import type { IconName } from "../icons.ts";
	import type { StatusTone } from "../Status.svelte";

	/** A place of the workspace: Home at the top, then Projects, Monitors, Insights and Apps under "Work". */
	export interface NavPlace {
		id: string;
		label: string;
		icon: IconName;
		href: string;
		current?: boolean;
		/** How many it holds, at the right: 9. */
		count?: number | string;
		/** A few words at the right, with a tone: "6 to merge", "2 of 5". Before the count when both are given. */
		note?: { label: string; tone?: StatusTone };
		/** What it holds can be listed in the sidebar itself: its row opens that level ("Show the projects") instead of its page, which the level's heading links to. */
		nested?: { label: string };
	}

	/** A row at the foot: Repositories, People, Settings. A link when it has an address, else a button. */
	export interface NavFootRow {
		id: string;
		label: string;
		icon: IconName;
		href?: string;
		count?: number;
	}

	/** A row indented under a board: an investigation's tab. */
	export interface NavBoardRow {
		id: string;
		label: string;
		icon: IconName;
		href: string;
		current?: boolean;
		/** It is still being worked on: a dot beside its name. */
		running?: boolean;
	}

	/** A board in the sidebar. Its tabs are along the top of the board. */
	export interface NavBoard {
		id: string;
		name: string;
		/** Its icon, one of `BOARD_ICONS`; the board icon when left out. */
		icon?: BoardIcon;
		href: string;
		current?: boolean;
		/** Tabs it has, shown when it has more than one. */
		tabs?: number;
		/** Rename, change icon and move are offered in its menu. */
		canEdit?: boolean;
		/** Delete is offered in its menu (never for the first board). */
		canDelete?: boolean;
		/** Only the people on its list can open it: a lock beside its name. */
		restricted?: boolean;
		/** Access is offered in its menu (never for the first board, which everyone in the workspace can open). */
		canAccess?: boolean;
		/** Rows under it: its open investigations. */
		rows?: NavBoardRow[];
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { tick } from "svelte";
	import { BOARD_ICONS } from "../../src/contract/sheet.ts";
	import { cx } from "../cx.ts";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import Popover from "../controls/Popover.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		/** Open (the lists), or collapsed to a rail of icons. */
		open: boolean;
		/** `beside` the page; a `drawer` over it (always open); a `sheet` on a phone that shows one section only. */
		variant?: "beside" | "drawer" | "sheet";
		/** A phone's sheet: only the boards. */
		only?: "boards";
		/** Home, above the boards. */
		places: NavPlace[];
		boards: NavBoard[];
		/** Under "Work": Projects, Monitors, Insights, Apps. */
		work: NavPlace[];
		/** At the foot: Repositories, People, Settings. */
		foot?: NavFootRow[];
		/** A foot row without an address was pressed. */
		onfoot?: (id: string) => void;
		/** The last line: "Runner connected", "Runner offline". */
		runner?: { label: string; tone: StatusTone; title?: string } | null;
		/** "+" beside Boards. */
		onaddboard?: () => void;
		/** The board whose name is being typed in its row. */
		renamingBoard?: string | null;
		onboardrenamestart?: (id: string) => void;
		/** Enter or leaving the field: the new name, or null to keep the old one. */
		onboardrename?: (id: string, name: string | null) => void;
		/** An icon was picked for a board in "Change icon". */
		onboardicon?: (id: string, icon: BoardIcon) => void;
		onboardmove?: (id: string, by: -1 | 1) => void;
		/** "Access" in a board's menu: who can open it. */
		onboardaccess?: (id: string) => void;
		onboarddelete?: (id: string) => void;
		/** A place or a board was clicked without a modifier key: the host goes there (and closes a drawer). */
		onnavigate: (href: string) => void;
		/** The place of "Work" whose own level is shown in place of the places: a Back button, its name, then `nested`. */
		level?: string | null;
		/** The row of a place with a level (its id) or Back (null) was pressed. */
		onlevel?: (id: string | null) => void;
		/** The rows of the open level: the projects. */
		nested?: Snippet;
		/** A board on screen: its own side nav (docs, files by kind) in place of the places. The foot stays. */
		board?: Snippet;
		/** "On this tab": the open tab's blocks as a tree. Left out away from a board. */
		outline?: Snippet;
		/** How many blocks the open tab has, beside "On this tab". */
		outlineCount?: number;
		/** At the top of a drawer: what the top bar has no room for. */
		header?: Snippet;
		ontoggle: (open: boolean) => void;
		/** How wide it is drawn beside the page (px); 232 when left out. */
		width?: number;
		/** Its right edge is dragged to resize it, between `min` and `max`: the width asked for, the end of a drag, and a double click or Home (back to the default). */
		resize?: { min: number; max: number; onresize: (width: number) => void; onend: () => void; onreset: () => void };
		/** The keys that collapse and show it, for the button's tooltip. */
		toggleKeys?: string;
	}

	let { open, variant = "beside", only, places, boards, work, foot = [], onfoot, runner = null, onaddboard, renamingBoard = null, onboardrenamestart, onboardrename, onboardicon, onboardmove, onboardaccess, onboarddelete, onnavigate, level = null, onlevel, nested, board, outline, outlineCount, header, ontoggle, width = 232, resize, toggleKeys }: Props = $props();

	const roomy = $derived(variant !== "beside");
	const row = $derived(roomy ? "min-h-11" : "min-h-9");
	/** The board whose menu is open, and the button it hangs from. */
	let menu = $state<{ id: string; anchor: HTMLElement } | null>(null);
	const menuBoard = $derived(menu ? boards.find((board) => board.id === menu!.id) : undefined);
	/** The place whose level is open. A phone's sheet of boards has no levels. */
	const levelPlace = $derived(level && !only ? work.find((place) => place.id === level && place.nested) : undefined);
	let scroller = $state<HTMLElement | null>(null);

	/** Opening a level or going back replaces the rows: the keyboard goes on from Back, or from the row that was pressed. */
	function setLevel(id: string | null) {
		const from = level;
		onlevel?.(id);
		void tick().then(() => scroller?.querySelector<HTMLElement>(id ? "[data-nav-back] button" : `[data-nav-level-open="${from}"]`)?.focus());
	}

	/** A plain click on a place with a level opens the level here; with a modifier the browser opens its page. */
	function openLevel(event: MouseEvent, id: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		setLevel(id);
	}

	// ── Resizing by the right edge ──────────────────────────────────────
	const NUDGE = 16;
	let dragging = $state(false);
	/** Where the pointer went down, and the width drawn then. */
	let origin = { x: 0, width: 0 };
	const ask = (wanted: number) => resize?.onresize(Math.max(resize.min, Math.min(Math.round(wanted), resize.max)));

	function resizeDown(event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		origin = { x: event.clientX, width };
		dragging = true;
	}

	function resizeUp() {
		if (!dragging) return;
		dragging = false;
		resize?.onend();
	}

	/** The arrows move the edge the way they point. Home gives the default width back. */
	function resizeKey(event: KeyboardEvent) {
		if (event.key === "Home") return (event.preventDefault(), resize?.onreset());
		const by = event.key === "ArrowRight" ? NUDGE : event.key === "ArrowLeft" ? -NUDGE : 0;
		if (!by) return;
		event.preventDefault();
		ask(width + by);
		resize?.onend();
	}
	let input = $state<HTMLInputElement | null>(null);
	/** The board whose icon is being picked; the picker hangs where its menu did. */
	let picker = $state<{ id: string; anchor: HTMLElement } | null>(null);
	const pickerBoard = $derived(picker ? boards.find((board) => board.id === picker!.id) : undefined);
	/** Six to a row. */
	const PICKER_COLUMNS = 6;
	const iconLabel = (icon: BoardIcon) => icon[0]!.toUpperCase() + icon.slice(1);

	$effect(() => {
		if (!renamingBoard) return;
		void tick().then(() => (input?.focus(), input?.select()));
	});

	/** A plain click goes there in place; with a modifier the browser opens the link its own way. */
	function go(event: MouseEvent, href: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		// The second click of a double-click: the first one already went there.
		if (event.detail > 1) return;
		onnavigate(href);
	}

	function choose(run: ((id: string) => void) | undefined) {
		const id = menu?.id;
		menu = null;
		if (id) run?.(id);
	}

	function pick(icon: BoardIcon) {
		const target = picker;
		picker = null;
		if (!target) return;
		target.anchor.focus();
		onboardicon?.(target.id, icon);
	}

	/** The arrow keys walk the picker's grid; Tab leaves it as one stop. */
	function pickerKey(event: KeyboardEvent) {
		const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: PICKER_COLUMNS, ArrowUp: -PICKER_COLUMNS }[event.key];
		const all = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-board-icon]")];
		const at = all.indexOf(document.activeElement as HTMLElement);
		const to = event.key === "Home" ? 0 : event.key === "End" ? all.length - 1 : step === undefined ? -1 : at + step;
		if (to < 0 || to >= all.length) return;
		event.preventDefault();
		all[to]!.focus();
	}

	/** The picker opens with focus on the board's own icon (the popover would take the first one). */
	function focusChosen(grid: HTMLElement) {
		const frame = requestAnimationFrame(() => grid.querySelector<HTMLElement>("[aria-checked='true']")?.focus());
		return { destroy: () => cancelAnimationFrame(frame) };
	}

	function renameKey(event: KeyboardEvent, id: string) {
		if (event.key === "Enter") (event.preventDefault(), onboardrename?.(id, (event.currentTarget as HTMLInputElement).value.trim() || null));
		else if (event.key === "Escape") (event.preventDefault(), onboardrename?.(id, null));
	}

	const TONE: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-info-text", neutral: "text-fg-muted" };
	const LINK = "flex min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-body no-underline";
	/** The current place is a lichen fill with dark text; the others are stone with a hover. */
	const CURRENT = "bg-accent font-semibold text-accent-contrast";
	const OTHER = "text-fg hover:bg-surface-hover";
	/** A count, note or icon on a row: its own colour on stone, the fill's dark text on the current row. */
	const aside = (current: boolean | undefined, tone = "text-fg-muted") => (current ? "text-accent-contrast" : tone);
</script>

{#snippet boardRows()}
	{#each boards as board (board.id)}
		<div class={["group/board relative flex items-center rounded-control", board.current ? CURRENT : OTHER]} data-nav-board={board.id} data-nav-board-icon={board.icon ?? "board"} data-current={board.current ? "" : undefined}>
			{#if renamingBoard === board.id}
				<input
					bind:this={input}
					class="m-1 min-w-0 flex-1 rounded-control border border-focus bg-surface px-2 py-1 text-body text-fg"
					value={board.name}
					maxlength={60}
					aria-label="Board name"
					data-nav-board-rename
					onkeydown={(event) => renameKey(event, board.id)}
					onblur={(event) => onboardrename?.(board.id, (event.currentTarget as HTMLInputElement).value.trim() || null)}
				/>
			{:else}
				<a href={board.href} class={[LINK, row, "select-none", board.current ? "text-accent-contrast" : "text-fg"]} aria-current={board.current ? "page" : undefined} data-sidebar-nav="board" onclick={(event) => go(event, board.href)} ondblclick={() => board.canEdit && onboardrenamestart?.(board.id)}>
					<Icon name={board.icon ?? "board"} size={16} class={cx("flex-none", aside(board.current))} />
					<span class="min-w-0 flex-1 truncate" title={board.name}>{board.name}</span>
					{#if board.restricted}<span class={["flex-none", aside(board.current)]} title="Only some people can open this board" data-nav-board-locked><Icon name="lock" size={14} label="Private" /></span>{/if}
					{#if board.tabs !== undefined && board.tabs > 1}<span class={["flex-none text-small font-normal", aside(board.current)]} title="{board.tabs} tabs" data-nav-board-tabs>{board.tabs}</span>{/if}
				</a>
				{#if board.canEdit || board.canDelete || (board.canAccess && onboardaccess)}
					<button
						type="button"
						class={["mr-1 grid flex-none place-items-center rounded-control border-none bg-transparent", board.current ? "text-accent-contrast hover:bg-accent-hover" : "text-fg-muted hover:bg-surface-active hover:text-fg", roomy ? "size-10" : "size-7", menu?.id === board.id || picker?.id === board.id ? "opacity-100" : "opacity-0 focus-visible:opacity-100 group-hover/board:opacity-100 [@media(hover:none)]:opacity-100"]}
						aria-label="Board {board.name}: more"
						aria-haspopup="menu"
						aria-expanded={menu?.id === board.id}
						data-nav-board-menu
						onclick={(event) => (menu = menu?.id === board.id ? null : { id: board.id, anchor: event.currentTarget })}
					>
						<Icon name="dots" size={16} />
					</button>
				{/if}
			{/if}
		</div>
		{#each board.rows ?? [] as child (child.id)}
			<a href={child.href} class={[LINK, row, "flex-none pl-7", child.current ? CURRENT : OTHER]} aria-current={child.current ? "page" : undefined} data-sidebar-nav="investigation" data-nav-investigation={child.id} onclick={(event) => go(event, child.href)}>
				<Icon name={child.icon} size={16} class={cx("flex-none", aside(child.current))} />
				<span class="min-w-0 flex-1 truncate" title={child.label}>{child.label}</span>
				{#if child.running}<span class={["size-2 flex-none rounded-full", child.current ? "bg-accent-contrast" : "bg-accent"]} aria-hidden="true"></span><span class="sr-only">, running</span>{/if}
			</a>
		{/each}
	{/each}
{/snippet}

{#snippet placeLink(place: NavPlace, fill: boolean)}
	<a href={place.href} class={[LINK, row, fill ? (place.current ? CURRENT : OTHER) : ["text-fg", place.current && "font-semibold"]]} aria-current={place.current ? "page" : undefined} data-sidebar-nav={place.id} onclick={(event) => go(event, place.href)}>
		<Icon name={place.icon} size={16} class={cx("flex-none", aside(place.current && fill, place.current ? "text-accent-text" : "text-fg-muted"))} />
		<span class="min-w-0 flex-1 truncate">{place.label}</span>
		{#if place.note}<span class={["flex-none text-small font-medium", aside(place.current && fill, TONE[place.note.tone ?? "neutral"])]} data-nav-note>{place.note.label}</span>{/if}
		{#if place.count !== undefined}<span class={["flex-none text-small font-normal", aside(place.current && fill)]} data-nav-count>{place.count}</span>{/if}
	</a>
{/snippet}

{#snippet placeRow(place: NavPlace)}
	{#if place.nested && onlevel}
		<!-- The row lists what the place holds here, in the sidebar; the level's heading goes to its page. -->
		<a
			href={place.href}
			class={[LINK, row, "flex-none", place.current ? CURRENT : OTHER]}
			aria-current={place.current ? "page" : undefined}
			title={place.nested.label}
			data-sidebar-nav={place.id}
			data-nav-nested={place.id}
			data-nav-level-open={place.id}
			onclick={(event) => openLevel(event, place.id)}
		>
			<Icon name={place.icon} size={16} class={cx("flex-none", aside(place.current))} />
			<span class="min-w-0 flex-1 truncate">{place.label}</span>
			{#if place.note}<span class={["min-w-0 truncate text-small font-medium", aside(place.current, TONE[place.note.tone ?? "neutral"])]} data-nav-note>{place.note.label}</span>{/if}
			{#if place.count !== undefined}<span class={["flex-none text-small font-normal", aside(place.current)]} data-nav-count>{place.count}</span>{/if}
			<Icon name="chevron-right" size={16} class={cx("flex-none", aside(place.current))} />
		</a>
	{:else}
		{@render placeLink(place, true)}
	{/if}
{/snippet}

{#snippet toggleButton()}
	{#if variant === "beside"}
		<IconButton label="Collapse the sidebar" shortcut={toggleKeys} onclick={() => ontoggle(false)}><Icon name="panel-left" size={16} /></IconButton>
	{:else if variant === "drawer"}
		<IconButton label="Close" size={44} onclick={() => ontoggle(false)}><Icon name="close" size={20} /></IconButton>
	{/if}
{/snippet}

{#snippet railLink(place: NavPlace)}
	<a href={place.href} class={["relative grid size-10 flex-none place-items-center rounded-control no-underline", place.current ? "bg-accent text-accent-contrast" : "text-fg hover:bg-surface-hover"]} aria-label={place.note ? `${place.label}, ${place.note.label}` : place.label} data-tip={place.label} aria-current={place.current ? "page" : undefined} data-sidebar-nav={place.id} onclick={(event) => go(event, place.href)}>
		<Icon name={place.icon} size={20} />
		{#if place.note && place.note.tone !== "neutral"}<span class={["absolute right-1.5 top-1.5 size-2 rounded-full", place.note.tone === "danger" ? "bg-danger" : "bg-warn"]} aria-hidden="true"></span>{/if}
	</a>
{/snippet}

{#snippet footRows(rail: boolean)}
	{#each foot as item (item.id)}
		{#if rail}
			{#if item.href}
				<a href={item.href} class="grid size-10 flex-none place-items-center rounded-control text-fg no-underline hover:bg-surface-hover" aria-label={item.label} data-tip={item.label} data-sidebar-foot={item.id} onclick={(event) => go(event, item.href!)}><Icon name={item.icon} size={20} /></a>
			{:else}
				<button type="button" class="grid size-10 flex-none place-items-center rounded-control border-none bg-transparent text-fg hover:bg-surface-hover" aria-label={item.label} data-tip={item.label} data-sidebar-foot={item.id} onclick={() => onfoot?.(item.id)}><Icon name={item.icon} size={20} /></button>
			{/if}
		{:else}
			{#snippet inner()}
				<Icon name={item.icon} size={16} class="flex-none text-fg-muted" />
				<span class="min-w-0 flex-1 truncate">{item.label}</span>
				{#if item.count !== undefined}<span class="flex-none text-small font-normal text-fg-muted" data-nav-count>{item.count}</span>{/if}
			{/snippet}
			{#if item.href}
				<a href={item.href} class={[LINK, row, "flex-none", OTHER]} data-sidebar-foot={item.id} onclick={(event) => go(event, item.href!)}>{@render inner()}</a>
			{:else}
				<button type="button" class={[LINK, row, "w-full flex-none border-none bg-transparent text-left", OTHER]} data-sidebar-foot={item.id} onclick={() => onfoot?.(item.id)}>{@render inner()}</button>
			{/if}
		{/if}
	{/each}
{/snippet}

{#snippet heading(label: string, count: number | undefined, add: (() => void) | undefined, addLabel: string, mark: string)}
	<div class="flex min-h-8 items-center gap-1 pl-2 pr-1 pt-3">
		<h2 class="m-0 flex min-w-0 flex-1 items-baseline gap-2 text-small font-semibold text-fg-muted">{label}{#if count !== undefined}<span class="font-normal" data-nav-count>{count}</span>{/if}</h2>
		{#if add}<span class="flex" {...{ [mark]: "" }}><IconButton label={addLabel} size={roomy ? 44 : 28} onclick={add}><Icon name="plus" size={16} /></IconButton></span>{/if}
	</div>
{/snippet}

{#if !open && variant === "beside"}
	<!-- Collapsed: a rail. Home, one icon per board, the places of "Work", and the foot. -->
	<nav aria-label="Workspace" class="frame-stone flex w-14 flex-none flex-col items-center gap-1 overflow-y-auto bg-surface py-2" data-sidebar="left" data-projects-panel="rail" data-workspace-nav="rail">
		<IconButton label="Show the sidebar" shortcut={toggleKeys} onclick={() => ontoggle(true)}><Icon name="panel-left" size={20} /></IconButton>
		<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
		{#each places as place (place.id)}{@render railLink(place)}{/each}
		<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
		{#each boards as board (board.id)}
			<a href={board.href} class={["grid size-10 flex-none place-items-center rounded-control no-underline", board.current ? "bg-accent text-accent-contrast" : "text-fg hover:bg-surface-hover"]} aria-label="Board {board.name}" data-tip={board.name} aria-current={board.current ? "page" : undefined} data-sidebar-nav="board" data-nav-board={board.id} data-nav-board-icon={board.icon ?? "board"} onclick={(event) => go(event, board.href)}>
				<Icon name={board.icon ?? "board"} size={20} />
			</a>
		{/each}
		<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
		{#each work as place (place.id)}{@render railLink(place)}{/each}
		<span class="min-h-2 flex-1"></span>
		{@render footRows(true)}
		{#if runner}
			<span class="grid size-10 flex-none place-items-center" role="status" aria-label={runner.label} data-tip={runner.label} data-nav-runner={runner.tone}><span class={["size-2 rounded-full", runner.tone === "ok" ? "bg-ok" : runner.tone === "danger" ? "bg-danger" : "bg-warn"]} aria-hidden="true"></span></span>
		{/if}
	</nav>
{:else}
	<aside
		aria-label={only === "boards" ? "Boards" : "Workspace"}
		class={["frame-stone box-border flex min-h-0 flex-none flex-col overflow-hidden bg-surface", variant === "beside" ? "relative max-w-[calc(100vw-24px)]" : "h-full w-full"]}
		style:width={variant === "beside" ? `${width}px` : undefined}
		data-sidebar="left"
		data-projects-panel={variant === "beside" ? "open" : "drawer"}
		data-workspace-nav={only ?? "open"}
		data-nav-level={levelPlace?.id}
	>
		{#if header}<div class="flex flex-none items-center border-b border-line px-2 py-2" data-sidebar-header>{@render header()}</div>{/if}
		{#if board && !levelPlace && !only}
			<div class="flex min-h-0 flex-1 flex-col" data-nav-board-level>{@render board()}</div>
		{:else}
		<div bind:this={scroller} class="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden p-2" data-nav-scroll>
			{#if levelPlace}
				<!-- One level in: Back, the place's name (a link to its page), then what it holds. The foot stays. -->
				<nav aria-label={levelPlace.label} class="flex flex-none flex-col gap-0.5" data-sidebar-section="level">
					<div class={["flex items-center gap-1", row]}>
						<span class="flex" data-nav-back><IconButton label="Back to the workspace" size={roomy ? 44 : 32} onclick={() => setLevel(null)}><Icon name="chevron-left" size={16} /></IconButton></span>
						<h2 class="m-0 flex min-w-0 flex-1 text-body font-semibold">
							<a href={levelPlace.href} class="min-w-0 truncate rounded-control text-fg no-underline hover:underline" aria-current={levelPlace.current ? "page" : undefined} data-sidebar-nav={levelPlace.id} onclick={(event) => go(event, levelPlace.href)}>{levelPlace.label}</a>
						</h2>
						{@render toggleButton()}
					</div>
					{@render nested?.()}
				</nav>
			{:else}
			{#if !only}
				<nav aria-label="Places" class="flex flex-none flex-col gap-0.5" data-sidebar-section="nav">
					{#each places as place, index (place.id)}
						<div class="flex items-center gap-1">
							{@render placeRow(place)}
							{#if index === 0}{@render toggleButton()}{/if}
						</div>
					{/each}
				</nav>
			{/if}

			<section class="flex flex-none flex-col gap-0.5" aria-label="Boards" data-sidebar-section="boards">
				{@render heading("Boards", undefined, onaddboard, "New board", "data-new-board")}
				{@render boardRows()}
			</section>

			{#if !only}
				<nav class="flex flex-none flex-col gap-0.5" aria-label="Work" data-sidebar-section="work">
					{@render heading("Work", undefined, undefined, "", "data-none")}
					{#each work as place (place.id)}{@render placeRow(place)}{/each}
				</nav>
			{/if}

			{#if outline && !only}
				<section class="mt-3 flex flex-none flex-col gap-0.5 border-t border-line" aria-label="On this tab" data-sidebar-section="outline">
					{@render heading("On this tab", outlineCount, undefined, "", "data-none")}
					{@render outline()}
				</section>
			{/if}
			{/if}
		</div>
		{/if}
		{#if !only && !board && (foot.length > 0 || runner)}
			<div class="flex flex-none flex-col gap-0.5 border-t border-line p-2" data-sidebar-section="foot">
				{@render footRows(false)}
				{#if runner}
					<span class="flex min-h-8 items-center gap-2 px-2 text-small text-fg-muted" role="status" title={runner.title} data-nav-runner={runner.tone}>
						<Icon name={runner.tone === "ok" ? "check-circle" : "alert"} size={16} class={runner.tone === "ok" ? "flex-none text-ok-text" : runner.tone === "danger" ? "flex-none text-danger-text" : "flex-none text-warn-text"} />{runner.label}
					</span>
				{/if}
			</div>
		{/if}
		{#if resize && variant === "beside"}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize sidebar width"
				aria-valuenow={Math.round(width)}
				aria-valuemin={Math.round(resize.min)}
				aria-valuemax={Math.round(resize.max)}
				tabindex="0"
				title="Drag to resize, double-click to reset"
				class={["absolute inset-y-0 right-0 z-10 w-[5px] cursor-ew-resize touch-none select-none transition-colors duration-150 hover:bg-accent-subtle focus-visible:bg-accent-subtle focus-visible:-outline-offset-2", dragging && "bg-accent-subtle"]}
				data-sidebar-resize
				onpointerdown={resizeDown}
				onpointermove={(event) => dragging && ask(origin.width + event.clientX - origin.x)}
				onpointerup={resizeUp}
				onpointercancel={resizeUp}
				onlostpointercapture={resizeUp}
				ondblclick={() => resize.onreset()}
				onkeydown={resizeKey}
			></div>
		{/if}
	</aside>
{/if}

{#if menu && menuBoard}
	{@const at = boards.findIndex((board) => board.id === menuBoard.id)}
	<Menu anchor={menu?.anchor ?? null} placement="bottom-end" width={190} label={`Board ${menuBoard.name}`} onclose={() => (menu = null)}>
		{#if menuBoard.canEdit}
			<MenuItem onselect={() => choose(onboardrenamestart)}><span data-board-command="rename">Rename</span></MenuItem>
			{#if onboardicon}<MenuItem onselect={() => ((picker = menu), (menu = null))}><span data-board-command="icon">Change icon</span></MenuItem>{/if}
			<MenuItem disabled={at <= 0} onselect={() => choose((id) => onboardmove?.(id, -1))}><span data-board-command="up">Move up</span></MenuItem>
			<MenuItem disabled={at >= boards.length - 1} onselect={() => choose((id) => onboardmove?.(id, 1))}><span data-board-command="down">Move down</span></MenuItem>
		{/if}
		{#if menuBoard.canAccess && onboardaccess}<MenuItem onselect={() => choose(onboardaccess)}><span data-board-command="access">Access</span></MenuItem>{/if}
		{#if menuBoard.canDelete}
			{#if menuBoard.canEdit || (menuBoard.canAccess && onboardaccess)}<MenuDivider />{/if}
			<MenuItem tone="danger" onselect={() => choose(onboarddelete)}><span data-board-command="delete">Delete</span></MenuItem>
		{/if}
	</Menu>
{/if}

{#if picker && pickerBoard}
	{@const chosen = pickerBoard.icon ?? "board"}
	<Popover anchor={picker?.anchor ?? null} placement="bottom-end" width={PICKER_COLUMNS * (roomy ? 44 : 36)} padding={8} label={`Icon of board ${pickerBoard.name}`} onclose={() => (picker = null)}>
		<!-- svelte-ignore a11y_interactive_supports_focus -->
		<div role="radiogroup" aria-label="Icon" class="grid" style="grid-template-columns:repeat({PICKER_COLUMNS},minmax(0,1fr))" onkeydown={pickerKey} use:focusChosen data-board-icons>
			{#each BOARD_ICONS as icon (icon)}
				<button
					type="button"
					role="radio"
					aria-checked={icon === chosen}
					aria-label={iconLabel(icon)}
					data-tip={iconLabel(icon)}
					tabindex={icon === chosen ? 0 : -1}
					class={["grid aspect-square place-items-center rounded-control border-none", icon === chosen ? "bg-accent-subtle text-accent-text" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"]}
					data-board-icon={icon}
					onclick={() => pick(icon)}
				>
					<Icon name={icon} size={roomy ? 20 : 16} />
				</button>
			{/each}
		</div>
	</Popover>
{/if}
