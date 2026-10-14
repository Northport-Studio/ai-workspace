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
		/** What it holds unfolds under it in the tree (the projects): a chevron before it, `expanded` while they show. Its label still goes to its page. */
		expanded?: boolean;
		/** Marked in the rail though not in the open tree, where a row under it is (a project open marks Projects). */
		within?: boolean;
	}

	/** A row at the foot: Repositories, People, Settings. A link when it has an address, else a button. */
	export interface NavFootRow {
		id: string;
		label: string;
		icon: IconName;
		href?: string;
		count?: number;
	}

	/** A row indented under a board that is not loaded: an investigation's tab. */
	export interface NavBoardRow {
		id: string;
		label: string;
		icon: IconName;
		href: string;
		current?: boolean;
		/** It is still being worked on: a dot beside its name. */
		running?: boolean;
	}

	/** A doc of a board, indented under the board while it is unfolded. An investigation is one too, with the `search` icon. */
	export interface NavBoardDoc {
		id: string;
		title: string;
		href: string;
		icon: IconName;
		/** On screen: the lichen row. */
		current?: boolean;
		/** Still "Untitled" (or naming itself): in italics. */
		untitled?: boolean;
		/** Choosing its own name: "naming…" at the right. */
		naming?: boolean;
		/** How many chats it has, at the right. */
		chats?: number;
		/** Still being worked on: a dot at the right. */
		running?: boolean;
		/** Picked whole for the composer ("Untick the whole doc" in its menu). */
		ticked?: boolean;
		/** Put away: listed under "Archived". */
		archived?: boolean;
		/** Its ⋯ menu is offered (a doc, not an investigation). */
		menu?: boolean;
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
		/** Unfolded: its docs (or, not loaded, its investigations) are listed under it. */
		expanded?: boolean;
		/** Its docs and investigations, when they are known (the open board). */
		docs?: NavBoardDoc[];
		/** Not loaded: its investigations, then "Open the board". */
		rows?: NavBoardRow[];
		/** "+ New doc" at the end of its docs; absent for someone who may not add one, or a board not loaded. */
		onadddoc?: () => void;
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
		/** Open (the tree), or collapsed to a rail of icons. */
		open: boolean;
		/** `beside` the page; a `drawer` over it (always open, roomier rows). */
		variant?: "beside" | "drawer";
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
		/** Which sections are folded to their header, and a header was pressed. */
		folded?: { boards: boolean; work: boolean };
		onfold?: (section: "boards" | "work") => void;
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
		/** A board's chevron: unfold it to its docs, or fold it. It does not go to the board. */
		onboardexpand?: (id: string) => void;
		/** A doc row's ⋯ menu. Each is absent for someone who may not do it. */
		ondocrename?: (board: string, doc: string, title: string) => void;
		ondocarchive?: (board: string, doc: string, archived: boolean) => void;
		ondocdelete?: (board: string, doc: string) => void;
		ondoctick?: (board: string, doc: string) => void;
		/** A place, a board or a doc was clicked without a modifier key: the host goes there (and closes a drawer). */
		onnavigate: (href: string) => void;
		/** The chevron of a place with `expanded` (Projects). */
		onplaceexpand?: (id: string) => void;
		/** What an unfolded place holds, under its row: the projects. */
		children?: Snippet<[string]>;
		/** "On this tab": the open tab's blocks as a tree. Left out away from a canvas tab. */
		outline?: Snippet;
		/** How many blocks the open tab has, beside "On this tab". */
		outlineCount?: number;
		/** At the top of a drawer: the organization and workspace, with the close button beside it. */
		header?: Snippet;
		ontoggle: (open: boolean) => void;
		/** How wide it is drawn beside the page (px); 232 when left out. */
		width?: number;
		/** Its right edge is dragged to resize it, between `min` and `max`: the width asked for, the end of a drag, and a double click or Home (back to the default). */
		resize?: { min: number; max: number; onresize: (width: number) => void; onend: () => void; onreset: () => void };
		/** The keys that collapse and show it, for the button's tooltip. */
		toggleKeys?: string;
	}

	let {
		open,
		variant = "beside",
		places,
		boards,
		work,
		foot = [],
		onfoot,
		runner = null,
		folded = { boards: false, work: false },
		onfold,
		onaddboard,
		renamingBoard = null,
		onboardrenamestart,
		onboardrename,
		onboardicon,
		onboardmove,
		onboardaccess,
		onboarddelete,
		onboardexpand,
		ondocrename,
		ondocarchive,
		ondocdelete,
		ondoctick,
		onnavigate,
		onplaceexpand,
		children,
		outline,
		outlineCount,
		header,
		ontoggle,
		width = 232,
		resize,
		toggleKeys,
	}: Props = $props();

	const roomy = $derived(variant !== "beside");
	const row = $derived(roomy ? "min-h-11" : "min-h-8");
	/** The board whose menu is open, and the button it hangs from. */
	let menu = $state<{ id: string; anchor: HTMLElement } | null>(null);
	const menuBoard = $derived(menu ? boards.find((board) => board.id === menu!.id) : undefined);
	/** The doc whose ⋯ menu is open (kept while its items act), the button it hangs from, and its board. */
	let docMenu = $state.raw<{ board: string; doc: NavBoardDoc; anchor: HTMLElement } | null>(null);
	/** A command of the doc's ⋯ menu: the menu closes first, so its board and doc are read before. */
	function docCommand(run: (board: string, doc: NavBoardDoc) => void) {
		const menu = docMenu;
		docMenu = null;
		if (menu) run(menu.board, menu.doc);
	}
	/** The doc whose title is being typed anew in its row. */
	let renamingDoc = $state<string | null>(null);
	/** Boards whose archived docs are unfolded. */
	let archivedOpen = $state.raw<ReadonlySet<string>>(new Set());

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

	function commitDocRename(board: string, doc: NavBoardDoc, value: string) {
		renamingDoc = null;
		const title = value.trim();
		if (title && title !== doc.title) ondocrename?.(board, doc.id, title);
	}

	function toggleArchived(board: string) {
		const next = new Set(archivedOpen);
		if (!next.delete(board)) next.add(board);
		archivedOpen = next;
	}

	const hasDocMenu = $derived(!!(ondocrename || ondocarchive || ondocdelete || ondoctick));

	/** What a folded Work header says: the projects that need you, else the monitors' note. */
	const workSummary = $derived.by(() => {
		for (const place of work) if (place.note && place.note.tone !== "neutral") return place.note;
		return null;
	});

	const TONE: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-info-text", neutral: "text-fg-muted" };
	const LINK = "flex min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-body no-underline";
	/** The current place is a lichen fill with dark text; the others are stone with a hover. */
	const CURRENT = "bg-accent font-semibold text-accent-contrast";
	const OTHER = "text-fg hover:bg-surface-hover";
	/** A count, note or icon on a row: its own colour on stone, the fill's dark text on the current row. */
	const aside = (current: boolean | undefined, tone = "text-fg-muted") => (current ? "text-accent-contrast" : tone);
</script>

<!-- The chevron that unfolds a row of the tree (a board, Projects) without going there; a gutter of the same width where a row has none. -->
{#snippet chevron(expanded: boolean | undefined, label: string, current: boolean | undefined, onclick: (() => void) | undefined, mark: Record<string, string> = {})}
	{#if expanded !== undefined && onclick}
		<button
			type="button"
			class={["grid flex-none place-items-center self-stretch rounded-control border-none bg-transparent p-0", roomy ? "w-8" : "w-5", current ? "text-accent-contrast hover:bg-accent-hover" : "text-fg-muted hover:bg-surface-active hover:text-fg"]}
			aria-expanded={expanded}
			aria-label={expanded ? `Fold ${label}` : `Unfold ${label}`}
			{...mark}
			onclick={onclick}
		>
			<Icon name={expanded ? "chevron-down" : "chevron-right"} size={14} />
		</button>
	{:else}
		<span class={["flex-none", roomy ? "w-8" : "w-5"]} aria-hidden="true"></span>
	{/if}
{/snippet}

{#snippet docRow(board: NavBoard, doc: NavBoardDoc)}
	<div class={["group/doc flex items-center rounded-control", row, doc.current ? CURRENT : OTHER, doc.archived && !doc.current && "text-fg-muted"]} data-nav-doc={doc.id} data-current={doc.current ? "" : undefined} data-archived={doc.archived ? "" : undefined} data-untitled={doc.untitled ? "" : undefined} data-tick={doc.menu ? (doc.ticked ? "on" : "off") : undefined}>
		{#if renamingDoc === doc.id}
			<!-- svelte-ignore a11y_autofocus -->
			<input
				class={["my-0.5 ml-[44px] mr-1 h-7 min-w-0 flex-1 rounded-control border border-focus bg-surface px-1.5 text-small text-fg", roomy && "ml-[60px]"]}
				value={doc.untitled ? "" : doc.title}
				placeholder="Untitled"
				aria-label={`Rename ${doc.title}`}
				autofocus
				data-doc-rename={doc.id}
				onblur={(event) => commitDocRename(board.id, doc, (event.currentTarget as HTMLInputElement).value)}
				onkeydown={(event) => {
					if (event.key === "Enter") (event.currentTarget as HTMLInputElement).blur();
					if (event.key === "Escape") renamingDoc = null;
				}}
			/>
		{:else}
			<a
				href={doc.href}
				class={[LINK, "self-stretch text-small", roomy ? "pl-[60px]" : "pl-[44px]", doc.current ? "text-accent-contrast" : "text-fg"]}
				aria-current={doc.current ? "page" : undefined}
				data-sidebar-nav={doc.icon === "search" ? "investigation" : "doc"}
				data-nav-investigation={doc.icon === "search" ? doc.id : undefined}
				data-running={doc.running ? "" : undefined}
				onclick={(event) => go(event, doc.href)}
			>
				<Icon name={doc.archived ? "archive" : doc.icon} size={14} class={cx("flex-none", aside(doc.current))} />
				<span class={["min-w-0 flex-1 truncate", doc.untitled && "italic"]} title={doc.title}>{doc.title}</span>
				{#if doc.ticked}<Icon name="check" size={12} class={cx("flex-none", aside(doc.current, "text-accent-text"))} label="Picked whole" />{/if}
				{#if doc.running}<span class={["size-2 flex-none rounded-full", doc.current ? "bg-accent-contrast" : "bg-accent"]} aria-hidden="true"></span><span class="sr-only">, running</span>{/if}
				{#if doc.naming}<span class={["flex-none text-small font-normal", aside(doc.current)]} data-doc-naming>naming…</span>{/if}
				{#if doc.chats}<span class={["flex-none text-small font-normal", aside(doc.current)]} title="{doc.chats} {doc.chats === 1 ? 'chat' : 'chats'}" data-nav-doc-chats>{doc.chats}</span>{/if}
			</a>
			{#if doc.menu && hasDocMenu}
				<button
					type="button"
					class={["mr-1 grid flex-none place-items-center rounded-control border-none bg-transparent", roomy ? "size-10" : "size-6", doc.current ? "text-accent-contrast hover:bg-accent-hover" : "text-fg-muted hover:bg-surface-active hover:text-fg", docMenu?.doc.id === doc.id || roomy ? "opacity-100" : "opacity-0 focus-visible:opacity-100 group-hover/doc:opacity-100 [@media(hover:none)]:opacity-100"]}
					aria-label={`More for ${doc.title}`}
					aria-haspopup="menu"
					data-doc-menu={doc.id}
					onclick={(event) => (docMenu = { board: board.id, doc, anchor: event.currentTarget })}
				>
					<Icon name="dots" size={14} />
				</button>
			{/if}
		{/if}
	</div>
{/snippet}

{#snippet boardRows()}
	{#each boards as board (board.id)}
		<div class={["group/board relative flex items-center rounded-control", board.current ? CURRENT : OTHER]} data-nav-board={board.id} data-nav-board-icon={board.icon ?? "board"} data-current={board.current ? "" : undefined} data-expanded={board.expanded ? "" : undefined}>
			{@render chevron(onboardexpand ? !!board.expanded : undefined, board.name, board.current, onboardexpand && (() => onboardexpand(board.id)), { "data-nav-board-expand": board.id })}
			{#if renamingBoard === board.id}
				<input
					bind:this={input}
					class="my-1 mr-1 min-w-0 flex-1 rounded-control border border-focus bg-surface px-2 py-1 text-body text-fg"
					value={board.name}
					maxlength={60}
					aria-label="Board name"
					data-nav-board-rename
					onkeydown={(event) => renameKey(event, board.id)}
					onblur={(event) => onboardrename?.(board.id, (event.currentTarget as HTMLInputElement).value.trim() || null)}
				/>
			{:else}
				<a href={board.href} class={[LINK, row, "select-none pl-1", board.current ? "text-accent-contrast" : "text-fg"]} aria-current={board.current ? "page" : undefined} data-sidebar-nav="board" onclick={(event) => go(event, board.href)} ondblclick={() => board.canEdit && onboardrenamestart?.(board.id)}>
					<Icon name={board.icon ?? "board"} size={16} class={cx("flex-none", aside(board.current))} />
					<span class="min-w-0 flex-1 truncate" title={board.name}>{board.name}</span>
					{#if board.restricted}<span class={["flex-none", aside(board.current)]} title="Only some people can open this board" data-nav-board-locked><Icon name="lock" size={14} label="Private" /></span>{/if}
					{#if board.tabs !== undefined && board.tabs > 1}<span class={["flex-none text-small font-normal", aside(board.current)]} title="{board.tabs} tabs" data-nav-board-tabs>{board.tabs} tabs</span>{/if}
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
		{#if board.expanded}
			<div class="flex flex-col gap-px" role="group" aria-label="Docs of {board.name}" data-nav-board-docs={board.id}>
				{#if board.docs}
					{@const live = board.docs.filter((doc) => !doc.archived)}
					{@const archived = board.docs.filter((doc) => doc.archived)}
					{#each live as doc (doc.id)}{@render docRow(board, doc)}{/each}
					{#if archived.length}
						{@const shown = archivedOpen.has(board.id) || archived.some((doc) => doc.current)}
						<button type="button" class={["flex items-center gap-2 rounded-control border-none bg-transparent pr-2 text-left text-small text-fg-muted hover:bg-surface-hover", row, roomy ? "pl-[60px]" : "pl-[44px]"]} aria-expanded={shown} data-nav-archived={board.id} onclick={() => toggleArchived(board.id)}>
							<Icon name={shown ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
							<span class="min-w-0 flex-1 truncate">Archived</span>
							<span class="flex-none">{archived.length}</span>
						</button>
						{#if shown}{#each archived as doc (doc.id)}{@render docRow(board, doc)}{/each}{/if}
					{/if}
					{#if board.onadddoc}
						<button type="button" class={["flex items-center gap-2 rounded-control border-none bg-transparent pr-2 text-left text-small text-fg-muted hover:bg-surface-hover hover:text-fg", row, roomy ? "pl-[60px]" : "pl-[44px]"]} data-nav-new-doc={board.id} onclick={board.onadddoc}>
							<Icon name="plus" size={14} class="flex-none" /><span>New doc</span>
						</button>
					{:else if !live.length}
						<span class={["flex items-center text-small text-fg-muted", row, roomy ? "pl-[60px]" : "pl-[44px]"]}>No docs yet</span>
					{/if}
				{:else}
					{#each board.rows ?? [] as child (child.id)}
						{@render docRow(board, { id: child.id, title: child.label, href: child.href, icon: child.icon, current: child.current, running: child.running })}
					{/each}
					<a href={board.href} class={[LINK, row, "text-small text-fg-muted hover:bg-surface-hover hover:text-fg", roomy ? "pl-[60px]" : "pl-[44px]"]} data-nav-board-open={board.id} onclick={(event) => go(event, board.href)}>
						<Icon name="chevron-right" size={14} class="flex-none" /><span>Open the board</span>
					</a>
				{/if}
			</div>
		{/if}
	{/each}
{/snippet}

{#snippet placeRow(place: NavPlace, gutter: boolean)}
	{@const unfolds = place.expanded !== undefined && !!onplaceexpand}
	<div class={["flex items-center rounded-control", place.current ? CURRENT : OTHER]} data-nav-place={place.id} data-expanded={place.expanded ? "" : undefined}>
		{#if gutter}{@render chevron(unfolds ? place.expanded : undefined, place.label, place.current, unfolds ? () => onplaceexpand!(place.id) : undefined, { "data-nav-place-expand": place.id })}{/if}
		<a href={place.href} class={[LINK, row, gutter && "pl-1", place.current ? "text-accent-contrast" : "text-fg"]} aria-current={place.current ? "page" : undefined} data-sidebar-nav={place.id} onclick={(event) => go(event, place.href)}>
			<Icon name={place.icon} size={16} class={cx("flex-none", aside(place.current))} />
			<span class="min-w-0 flex-1 truncate">{place.label}</span>
			<!-- Unfolded, what needs you is said on the groups under it: the row keeps only its count. -->
			{#if place.note && !place.expanded}<span class={["min-w-0 truncate text-small font-medium", aside(place.current, TONE[place.note.tone ?? "neutral"])]} data-nav-note>{place.note.label}</span>{/if}
			{#if place.count !== undefined}<span class={["flex-none text-small font-normal", aside(place.current)]} data-nav-count>{place.count}</span>{/if}
		</a>
	</div>
	{#if place.expanded && children}
		<div class="flex flex-col" data-nav-children={place.id}>{@render children(place.id)}</div>
	{/if}
{/snippet}

{#snippet toggleButton()}
	{#if variant === "beside"}
		<span class="flex" data-sidebar-toggle><IconButton label="Collapse the sidebar" shortcut={toggleKeys} onclick={() => ontoggle(false)}><Icon name="panel-left" size={16} /></IconButton></span>
	{:else}
		<span class="flex" data-sidebar-toggle><IconButton label="Close" size={44} onclick={() => ontoggle(false)}><Icon name="close" size={20} /></IconButton></span>
	{/if}
{/snippet}

{#snippet railLink(place: NavPlace)}
	<a href={place.href} class={["relative grid size-10 flex-none place-items-center rounded-control no-underline", place.current || place.within ? "bg-accent text-accent-contrast" : "text-fg hover:bg-surface-hover"]} aria-label={place.note ? `${place.label}, ${place.note.label}` : place.label} data-tip={place.label} aria-current={place.current || place.within ? "page" : undefined} data-sidebar-nav={place.id} onclick={(event) => go(event, place.href)}>
		<Icon name={place.icon} size={20} />
		{#if place.note && place.note.tone !== "neutral"}<span class={["absolute right-1.5 top-1.5 size-2 rounded-full", place.note.tone === "danger" ? "bg-danger" : "bg-warn"]} aria-hidden="true"></span>{/if}
	</a>
{/snippet}

{#snippet footRail()}
	{#each foot as item (item.id)}
		{#if item.href}
			<a href={item.href} class="grid size-10 flex-none place-items-center rounded-control text-fg no-underline hover:bg-surface-hover" aria-label={item.label} data-tip={item.label} data-sidebar-foot={item.id} onclick={(event) => go(event, item.href!)}><Icon name={item.icon} size={20} /></a>
		{:else}
			<button type="button" class="grid size-10 flex-none place-items-center rounded-control border-none bg-transparent text-fg hover:bg-surface-hover" aria-label={item.label} data-tip={item.label} data-sidebar-foot={item.id} onclick={() => onfoot?.(item.id)}><Icon name={item.icon} size={20} /></button>
		{/if}
	{/each}
{/snippet}

<!-- A section's header: a fold button (chevron, its name, a summary while folded), with its "+" at the right. -->
{#snippet sectionHead(id: "boards" | "work", label: string, summary: { label: string; tone?: StatusTone } | null, add: (() => void) | undefined, addLabel: string, mark: string)}
	{@const isFolded = folded[id]}
	<div class={["flex items-center gap-1 pr-1 pt-2", roomy ? "min-h-11" : "min-h-8"]}>
		<button
			type="button"
			class={["flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-control border-none bg-transparent pl-0 pr-2 text-left text-small font-semibold text-fg-muted hover:bg-surface-hover hover:text-fg", !onfold && "pointer-events-none"]}
			aria-expanded={!isFolded}
			data-nav-section-fold={id}
			onclick={() => onfold?.(id)}
		>
			<span class={["grid flex-none place-items-center", roomy ? "w-8" : "w-5"]}><Icon name={isFolded ? "chevron-right" : "chevron-down"} size={14} /></span>
			<h2 class="m-0 min-w-0 flex-1 truncate text-small font-semibold">{label}</h2>
			{#if isFolded && summary}<span class={["flex-none font-medium", TONE[summary.tone ?? "neutral"]]} data-nav-section-summary>{summary.label}</span>{/if}
		</button>
		{#if add}<span class="flex" {...{ [mark]: "" }}><IconButton label={addLabel} size={roomy ? 44 : 28} onclick={add}><Icon name="plus" size={16} /></IconButton></span>{/if}
	</div>
{/snippet}

{#snippet heading(label: string, count: number | undefined)}
	<div class="flex min-h-8 items-center gap-1 pl-2 pr-1 pt-3">
		<h2 class="m-0 flex min-w-0 flex-1 items-baseline gap-2 text-small font-semibold text-fg-muted">{label}{#if count !== undefined}<span class="font-normal" data-nav-count>{count}</span>{/if}</h2>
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
			<a href={board.href} class={["grid size-10 flex-none place-items-center rounded-control no-underline", board.current || board.docs?.some((doc) => doc.current) ? "bg-accent text-accent-contrast" : "text-fg hover:bg-surface-hover"]} aria-label="Board {board.name}" data-tip={board.name} aria-current={board.current ? "page" : undefined} data-sidebar-nav="board" data-nav-board={board.id} data-nav-board-icon={board.icon ?? "board"} onclick={(event) => go(event, board.href)}>
				<Icon name={board.icon ?? "board"} size={20} />
			</a>
		{/each}
		<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
		{#each work as place (place.id)}{@render railLink(place)}{/each}
		<span class="min-h-2 flex-1"></span>
		{@render footRail()}
		{#if runner}
			<span class="grid size-10 flex-none place-items-center" role="status" aria-label={runner.label} data-tip={runner.label} data-nav-runner={runner.tone}><span class={["size-2 rounded-full", runner.tone === "ok" ? "bg-ok" : runner.tone === "danger" ? "bg-danger" : "bg-warn"]} aria-hidden="true"></span></span>
		{/if}
	</nav>
{:else}
	<aside
		aria-label="Workspace"
		class={["frame-stone box-border flex min-h-0 flex-none flex-col overflow-hidden bg-surface", variant === "beside" ? "relative max-w-[calc(100vw-24px)]" : "h-full w-full"]}
		style:width={variant === "beside" ? `${width}px` : undefined}
		data-sidebar="left"
		data-projects-panel={variant === "beside" ? "open" : "drawer"}
		data-workspace-nav="open"
	>
		{#if header}
			<div class="flex flex-none items-center gap-1 border-b border-line py-2 pl-2 pr-1" data-sidebar-header>
				<div class="min-w-0 flex-1">{@render header()}</div>
				{#if variant !== "beside"}{@render toggleButton()}{/if}
			</div>
		{/if}
		<div class="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden p-2" data-nav-scroll>
			<nav aria-label="Places" class="flex flex-none flex-col gap-0.5" data-sidebar-section="nav">
				{#each places as place, index (place.id)}
					<div class="flex items-center gap-1">
						<div class="min-w-0 flex-1">{@render placeRow(place, false)}</div>
						<!-- The sidebar's toggle stays on the Home row whatever is open; a drawer's close is in its header. -->
						{#if index === 0 && (variant === "beside" || !header)}{@render toggleButton()}{/if}
					</div>
				{/each}
			</nav>

			<section class="flex flex-none flex-col gap-0.5" aria-label="Boards" data-sidebar-section="boards" data-folded={folded.boards ? "" : undefined}>
				{@render sectionHead("boards", "Boards", boards.length ? { label: `${boards.length}`, tone: "neutral" } : null, onaddboard, "New board", "data-new-board")}
				{#if !folded.boards}{@render boardRows()}{/if}
			</section>

			<nav class="mt-1 flex flex-none flex-col gap-0.5 border-t border-line" aria-label="Work" data-sidebar-section="work" data-folded={folded.work ? "" : undefined}>
				{@render sectionHead("work", "Work", workSummary, undefined, "", "data-none")}
				{#if !folded.work}{#each work as place (place.id)}{@render placeRow(place, true)}{/each}{/if}
			</nav>

			{#if outline}
				<section class="mt-3 flex flex-none flex-col gap-0.5 border-t border-line" aria-label="On this tab" data-sidebar-section="outline">
					{@render heading("On this tab", outlineCount)}
					{@render outline()}
				</section>
			{/if}
		</div>
		{#if foot.length > 0 || runner}
			<!-- One line at the foot: Repositories, People and Settings as icons, then the runner's state. -->
			<div class="flex flex-none items-center gap-0.5 border-t border-line p-2" data-sidebar-section="foot">
				{#each foot as item (item.id)}
					{@const label = item.count !== undefined ? `${item.label}, ${item.count}` : item.label}
					{#if item.href}
						<a href={item.href} class={["grid flex-none place-items-center rounded-control text-fg-muted no-underline hover:bg-surface-hover hover:text-fg", roomy ? "size-11" : "size-8"]} aria-label={label} data-tip={label} data-sidebar-foot={item.id} onclick={(event) => go(event, item.href!)}><Icon name={item.icon} size={16} /></a>
					{:else}
						<button type="button" class={["grid flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg", roomy ? "size-11" : "size-8"]} aria-label={label} data-tip={label} data-sidebar-foot={item.id} onclick={() => onfoot?.(item.id)}><Icon name={item.icon} size={16} /></button>
					{/if}
				{/each}
				{#if runner}
					<span class="flex min-h-8 min-w-0 flex-1 items-center justify-end gap-1.5 pl-1 text-small text-fg-muted" role="status" title={runner.title} data-nav-runner={runner.tone}>
						<Icon name={runner.tone === "ok" ? "check-circle" : "alert"} size={14} class={runner.tone === "ok" ? "flex-none text-ok-text" : runner.tone === "danger" ? "flex-none text-danger-text" : "flex-none text-warn-text"} /><span class="min-w-0 truncate">{runner.label}</span>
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

{#if docMenu}
	{@const { board, doc } = docMenu}
	<Menu anchor={docMenu.anchor} placement="bottom-end" width={200} label={`Doc ${doc.title}`} onclose={() => (docMenu = null)}>
		<MenuItem onselect={() => docCommand((_, doc) => onnavigate(doc.href))}>Open</MenuItem>
		{#if ondocrename}<MenuItem onselect={() => docCommand((_, doc) => (renamingDoc = doc.id))}><span data-doc-command="rename">Rename</span></MenuItem>{/if}
		{#if ondoctick && !doc.archived}<MenuItem onselect={() => docCommand((board, doc) => ondoctick?.(board, doc.id))}><span data-doc-command="tick">{doc.ticked ? "Untick the whole doc" : "Tick the whole doc"}</span></MenuItem>{/if}
		{#if ondocarchive}<MenuItem onselect={() => docCommand((board, doc) => ondocarchive?.(board, doc.id, !doc.archived))}><span data-doc-command="archive">{doc.archived ? "Restore" : "Archive"}</span></MenuItem>{/if}
		{#if ondocdelete}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => docCommand((board, doc) => ondocdelete?.(board, doc.id))}><span data-doc-command="delete">Delete…</span></MenuItem>
		{/if}
	</Menu>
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
