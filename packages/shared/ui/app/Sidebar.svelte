<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { StatusTone } from "../Status.svelte";
	import type { NavItemKind } from "./NavItemMenu.svelte";
	import type { MenuPoint } from "../controls/context-menu.ts";
	import { refsOfDrop, type WorkRef } from "./composer/work.ts";
	import { dragKinds } from "../dnd/item.ts";
	import { createHoldTracker } from "../dnd/hold.ts";
	import DragIcon from "../resource/DragIcon.svelte";
	import type { ProjectState } from "./ProjectStateCard.svelte";
	import { paneGrow, type NavPaneId } from "./sidebar-panes.ts";

	/** What a row's hover card shows: facts by kind, or a project's state. */
	export interface NavCard {
		/** "Prototype", "Doc"…: the kind in words. */
		kind: string;
		title: string;
		/** A project's state, drawn as its own card. */
		project?: ProjectState;
		/** A picture: a prototype's newest screen, a canvas preview. */
		image?: string;
		/** The top of a doc, a question, a description. */
		text?: string;
		/** Label and value pairs: "Round 3", "Edited 2 hours ago". */
		facts?: { label: string; value: string }[];
		/** Quick links. */
		links?: { label: string; href: string }[];
	}

	/** A row of the list: a doc, a prototype, a project, an investigation (research), a canvas, a pin, a monitor, a chat… */
	export interface NavDoc {
		id: string;
		title: string;
		href: string;
		icon: IconName;
		/** What it is; a doc when left out. */
		kind?: NavItemKind;
		/** On screen: the lichen row. */
		current?: boolean;
		/** Still "Untitled" (or naming itself): in italics. */
		untitled?: boolean;
		/** A second line under the title: "Project · 2 questions", "Codex · 12 min", "Checks passed". */
		detail?: string;
		/** A small status dot at the right: waiting for an answer (warn), a healthy monitor (ok). */
		dot?: StatusTone;
		/** How many chats it has, at the right. */
		chats?: number;
		/** Still being worked on: a spinner at the right, and its title greyed in italics. */
		running?: boolean;
		/** Shown in a card beside the row while it is hovered. */
		card?: NavCard;
		/** A few words at the right, with a tone: a project's "needs you". */
		note?: { label: string; tone?: StatusTone };
		/** A number at the right: a chat's unread messages. */
		count?: number;
		/** Picked whole for the composer (a check beside its name). */
		ticked?: boolean;
		/** In the selection of several rows (⌘/Ctrl- or Shift-click, a long press, see `onitemselect`). */
		selected?: boolean;
		/** Put away: listed under "Archived". */
		archived?: boolean;
		/** Its ⋯ menu is offered. */
		menu?: boolean;
		/** The document it is kept in (rows of a kind section): null for the workspace's own. */
		sheetId?: string | null;
		/** Pinned: a pin icon at the right. */
		pinned?: boolean;
		/** A small icon at the right, before the note, saying how it relates to something: a prototype in a project. */
		mark?: { icon: IconName; label: string };
		/** Outlined: it belongs with what is on screen (the project of the prototype shown). */
		related?: boolean;
		/** What it stands for when kind and id do not say (a pinned file or block); a drag carries it. */
		ref?: WorkRef;
		/** A row that acts rather than goes somewhere. */
		onselect?: () => void;
		/** Drawn in place of the icon, with its word as the name: a project's Working, Ready, Needs you. */
		/** `title`: why, when it needs saying ("Setup failed" and its reason): its tooltip and accessible name. */
		status?: { label: string; tone: StatusTone; spin?: boolean; title?: string };
		/** Indents it under the row it belongs to. */
		depth?: number;
		/** Shows a chevron at the right: pointing down while it is unfolded. */
		unfolds?: "folded" | "open";
		/** What it holds, drawn under it: a repository's folders and files. */
		children?: NavDoc[];
		/** Its title is a path, a branch or a hash: the mono font. */
		mono?: boolean;
		/** The branch a repository is read at, at the right in the secondary colour. */
		branch?: string;
	}

	/** A section of the list: the rows of one kind or one state, under a heading that folds them. */
	export interface NavKindSection {
		/** No heading: its rows only (a pane's one list). */
		headless?: boolean;
		id: "workspace" | "quiet" | "uploads" | "earlier" | "docs" | "prototypes" | "projects" | "research" | "canvases" | "pinned" | "repos" | "goals" | "needs_you" | "recent" | "working" | "ready" | "drafts" | "monitors" | "apps" | "insights" | "outline" | "unread" | "files" | "sources" | "states" | "chats" | "library";
		label: string;
		/** Its rows. */
		items: NavDoc[];
		/** How many it holds, at the right of the heading, when the rows shown are only some of them. */
		total?: number;
		/** A dot beside the count: something in it is at work (info) or waits (warn). */
		dot?: StatusTone;
		/** Only its header shows. */
		folded?: boolean;
		/** The section's overview page: its heading is a link to it, and the chevron alone folds the list. */
		href?: string;
		/** On screen: the heading is the lichen row. */
		current?: boolean;
		/** A link under its rows to everything of its kind: "All 14 docs". */
		more?: { label: string; href: string };
		/** Said when it holds nothing; "None yet" when left out. */
		empty?: string;
		/** Pinned: refs dropped on it are pinned (`onpindrop`). */
		pins?: boolean;
		/** "+" beside its label. */
		onadd?: () => void;
		/** Names the "+" button: "New doc". */
		addLabel?: string;
		/** A folder's ⋯ beside its "+": more ways to add, and where its kind is managed. `divider` draws a line above the item; `hint` is a quiet word at its right. */
		menu?: { id: string; label: string; icon: IconName; hint?: string; divider?: boolean; onselect: () => void }[];
		/** Drawn under the rows: what can be done with the rows selected in this section. */
		footer?: Snippet;
		/**
		 * A folder of Resources: its header is a row (chevron, icon, name, count, a muted "+" and ⋯) and its rows hang under it
		 * behind a guide line, file-tree style.
		 */
		folder?: boolean;
		/** A folder's icon; a folder (open or shut) when left out. */
		icon?: IconName;
		/** Lists only this many rows (and the one on screen) behind "Show all", which unfolds the rest in place. */
		limit?: number;
	}

	/** One pane of the sidebar, VS Code style: a header that folds it, and its own scrolling body. */
	export interface NavPane {
		id: NavPaneId;
		label: string;
		folded: boolean;
		/** Share of the height the open panes split (Projects, Recent, Resources), normalised over the open ones when drawn; the Workspace pane is as tall as its rows. */
		size?: number;
		/** Header icons at the right: filter, search, "+". */
		actions?: Snippet;
		/** Chips that filter its one list (Resources). */
		chips?: { id: string; label: string; count?: number; active?: boolean }[];
		onchip?: (id: string) => void;
		/** A field that filters the rows, shown while `open`. */
		filter?: { placeholder: string; value: string; open: boolean; oninput: (value: string) => void };
		sections: NavKindSection[];
		/** A quiet line under the list that unfolds more rows: "4 drafts · 9 earlier". */
		quiet?: { label: string; open: boolean; ontoggle: () => void; sections: NavKindSection[] };
		/** The open canvas's outline and the rows under it (`outline`, `after`) are drawn in this pane. */
		outline?: boolean;
		after?: NavKindSection[];
		/** Links over the list, seen before any row: "Merge queue 3". */
		lead?: NavPaneLink[];
		/** Links under the list: "Closed projects", "Connect a repository". */
		links?: NavPaneLink[];
		empty?: string;
	}

	/** A link of a pane, over or under its list. */
	export interface NavPaneLink {
		id: string;
		label: string;
		href?: string;
		icon?: IconName;
		onselect?: () => void;
		/** How many it leads to, at the right: "Merge queue 3". */
		count?: number;
		/** Its label as a status in this tone ("Merge queue paused", warn). */
		tone?: StatusTone;
		/** Names it for a screen reader when the label and count alone do not say enough. */
		ariaLabel?: string;
	}

	/** What a row's ⋯ menu is drawn with (`itemMenu`): the row, the button it hangs from, and the row's own commands. */
	export interface NavItemMenuArgs {
		item: NavDoc;
		anchor: HTMLElement;
		/** Where a right-click on the row was: the menu opens there instead of under ⋯. */
		point?: MenuPoint;
		onclose: () => void;
		/** Types a new name in the row; absent without `onitemrename`. */
		rename?: () => void;
		/** Selects the row or takes it out of the selection, as a long press does; absent when it cannot be selected. */
		select?: () => void;
		/** The section the row is listed in (a row can be listed in more than one): its selection is that section's. */
		section?: NavKindSection["id"] | null;
	}

	/**
	 * How a row joins the selection: "toggle" (⌘/Ctrl-click, which takes the open row along), "range" (Shift-click), or
	 * "pick" (a long press, "Select" in its menu, or a tap while picking): that row alone.
	 */
	export type NavSelectHow = "toggle" | "range" | "pick";
</script>

<script lang="ts">
	/*
	 * The one sidebar of a workspace: the switcher and search, the context box and New project, three panes (Workspace,
	 * Projects, Resources: each folds to its header, the edges between them resize), and at its foot Goals, More in
	 * workspace and the account. Every row keeps its hover card, ⋯ menu, rename, selection of several, drag
	 * into the composer, drop onto Pinned and hold-to-attach. Beside the page, or a `drawer` on a phone (roomier rows).
	 */
	import { tick, untrack, type Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import ProjectStateCard from "./ProjectStateCard.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import { contextMenuAt } from "../controls/context-menu.ts";

	interface Props {
		/** `beside` the page; a `drawer` over it (roomier rows). */
		variant?: "beside" | "drawer";
		/** The workspace switcher (and the runner's dot), at the top. */
		switcher: Snippet;
		/** Search (⌘K): the icon beside the switcher. */
		onsearch: () => void;
		searchKeys?: string;
		/** New project. Left out for viewers. */
		onnew?: () => void;
		/** Above New project: the context box (`ContextTray`). */
		context?: Snippet;
		newKeys?: string;
		/** Over More at the foot, when the workspace has goals. */
		goals?: Snippet;
		/** At the foot: More. */
		more: Snippet;
		/** At the foot: the account and its bell. */
		account: Snippet;
		/** Over the foot: the bar of what is selected in the list. */
		selection?: Snippet;
		/** Workspace, Projects and Resources. */
		panes: NavPane[];
		/** A pane's header was pressed: fold it or unfold it. */
		onpanefold?: (id: NavPane["id"]) => void;
		/** A pane's header was dragged (or moved by Alt+↑/↓) before another pane, or to the bottom (`null`). Panes do not move without it. */
		onpanemove?: (id: NavPane["id"], before: NavPane["id"] | null) => void;
		/** A folder's header was dragged before another folder of its pane, or after the last (`null`). Folders do not move without it. */
		onfoldermove?: (id: NavKindSection["id"], before: NavKindSection["id"] | null) => void;
		/** The edge between two panes was dragged: the shares of the open panes, or null to give the defaults back. */
		onpaneresize?: (sizes: Partial<Record<NavPane["id"], number>> | null) => void;
		/** A section's header was pressed: fold it or unfold it. */
		onkindfold?: (kind: NavKindSection["id"]) => void;
		/** A row's ⋯ menu, drawn by the host (`NavItemMenu`) while it is open. */
		itemMenu?: Snippet<[NavItemMenuArgs]>;
		/** The name typed in a row after "Rename" in its menu; absent for someone who may not rename. */
		onitemrename?: (item: NavDoc, title: string) => void;
		/** A row whose name is typed in at once, as "Rename" does: a doc just made by its folder's "+". Each new id starts it once. */
		renaming?: string | null;
		/** A row is dragged: the host puts what it stands for on the drag. Rows are not draggable without it. */
		onitemdrag?: (item: NavDoc, event: DragEvent) => void;
		/** Which rows the host lets go: they show the handle. */
		rowdraggable?: (item: NavDoc) => boolean;
		/** A ref was dropped in the Pinned section: pin it at the index among its rows (the end when left out). Absent: not a drop target. */
		onpindrop?: (ref: WorkRef, at?: number) => void;
		/** A ref was held over a row for a moment and dropped: attach it to the row. Absent: rows are not drop targets. */
		onattachdrop?: (target: NavDoc, ref: WorkRef) => void;
		/** An item was held over a row long enough: open what the row stands for, so the item can be dropped on its page. */
		onholdopen?: (target: NavDoc) => void;
		/** Whether things can be attached to this row (a doc, a project, research). */
		attachable?: (target: NavDoc) => boolean;
		/** A row was clicked with ⌘/Ctrl or Shift, or held on a touch screen: the host selects it in the section it is listed in (rows of the kinds or sections in `selectable`). The click then goes nowhere. */
		onitemselect?: (item: NavDoc, how: NavSelectHow, section: NavKindSection["id"] | null) => void;
		/** The section whose rows are being picked by touch: a plain tap on one of its rows selects it or takes it out instead of opening it. */
		selecting?: NavKindSection["id"] | null;
		/** The kinds of rows, or the sections, whose rows can be selected several at once. */
		selectable?: (NavItemKind | NavKindSection["id"])[];
		/** A row was clicked without a modifier key: the host goes there (and closes a drawer). */
		onnavigate: (href: string) => void;
		/** An open canvas: its blocks as a tree, drawn as the list's "On this tab" section. */
		outline?: Snippet;
		/** How many blocks the open tab has, beside "On this tab". */
		outlineCount?: number;
		/** "On this tab" is folded. */
		outlineFolded?: boolean;
		/** Closes the drawer. */
		onclose?: () => void;
		/** How wide it is drawn beside the page (px); 272 when left out. */
		width?: number;
		/** Its right edge is dragged to resize it, between `min` and `max`: the width asked for, the end of a drag, and a double click or Home (back to the default). */
		resize?: { min: number; max: number; onresize: (width: number) => void; onend: () => void; onreset: () => void };
	}

	let {
		variant = "beside",
		switcher,
		context,
		onsearch,
		searchKeys,
		onnew,
		newKeys,
		goals,
		more,
		account,
		selection,
		panes,
		onpanefold,
		onpanemove,
		onfoldermove,
		onpaneresize,
		onkindfold,
		itemMenu,
		onitemrename,
		renaming = null,
		onitemdrag,
		rowdraggable,
		onpindrop,
		onattachdrop,
		onholdopen,
		attachable,
		onnavigate,
		onitemselect,
		selectable = [],
		selecting = null,
		outline,
		outlineCount,
		outlineFolded = false,
		onclose,
		width = 272,
		resize,
	}: Props = $props();

	const roomy = $derived(variant !== "beside");

	const row = $derived(roomy ? "min-h-11" : "min-h-7");
	/** The row whose ⋯ menu is open, and the button it hangs from. */
	type ItemOpen = { item: NavDoc; anchor: HTMLElement; point?: MenuPoint; section: NavKindSection["id"] | null };
	let itemOpen = $state.raw<ItemOpen | null>(null);
	/**
	 * The row whose menu was open last. A command closes the menu and then acts; what it changes can redraw the menu once
	 * more before it is gone, and that last draw reads this row instead of nothing.
	 */
	const itemLast: { open: ItemOpen | null } = { open: null };
	$effect.pre(() => {
		if (itemOpen) itemLast.open = itemOpen;
	});
	/** The row whose title is being typed anew in it. */
	let renamingDoc = $state<string | null>(null);
	$effect(() => {
		const id = renaming;
		if (id) untrack(() => onitemrename && (renamingDoc = id));
	});
	/** The folder whose ⋯ menu is open, and the button it hangs from. */
	let folderMenu = $state.raw<{ id: NavKindSection["id"]; anchor: HTMLElement } | null>(null);
	const folderMenuItems = $derived(folderMenu ? (panes.flatMap((pane) => pane.sections).find((section) => section.id === folderMenu!.id)?.menu ?? []) : []);
	/** Sections whose archived rows are unfolded. */
	let archivedOpen = $state.raw<ReadonlySet<string>>(new Set());
	/** Folders whose rows past their `limit` are unfolded. */
	let allOpen = $state.raw<ReadonlySet<string>>(new Set());
	function toggleAll(section: string) {
		const next = new Set(allOpen);
		if (!next.delete(section)) next.add(section);
		allOpen = next;
	}
	/** The rows a section lists before "Show all": the first `limit`, and the one on screen wherever it is. */
	const limited = (section: NavKindSection, live: NavDoc[]) => (section.limit === undefined || allOpen.has(section.id) || live.length <= section.limit ? live : live.filter((item, at) => at < section.limit! || item.current));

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
	/** A plain click goes there in place; with a modifier the browser opens the link its own way. */
	// ── Selecting rows ──────────────────────────────────────────────────
	// ⌘/Ctrl- or Shift-click selects. A touch screen has neither: holding a finger on a row selects it, and while a
	// selection made that way is open (`selecting`), a tap on a row of its section selects it or takes it out.
	const PRESS_MS = 450;
	/** How far a finger may move during the press before it is a scroll. */
	const PRESS_SLOP = 8;
	/** A finger down on a row: it selects the row after `PRESS_MS` unless it moves or lifts first. */
	let press: { id: string; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
	/**
	 * The row a long press just selected: the drag and context menu that follow it are swallowed, and so is the click of
	 * the lift (cancelled in `touchend`), which would land on whatever is under the finger now, the selection bar.
	 */
	let pressed: string | null = null;

	const canSelect = (doc: NavDoc, section: NavKindSection["id"] | null) => !!onitemselect && (selectable.includes(doc.kind ?? "doc") || (!!section && selectable.includes(section)));

	function pressDown(event: PointerEvent, doc: NavDoc, section: NavKindSection["id"] | null) {
		pressed = null;
		pressEnd();
		if (event.pointerType !== "touch" || !canSelect(doc, section)) return;
		const timer = setTimeout(() => {
			press = null;
			pressed = doc.id;
			navigator.vibrate?.(10);
			onitemselect?.(doc, "pick", section);
		}, PRESS_MS);
		press = { id: doc.id, x: event.clientX, y: event.clientY, timer };
	}

	function pressMove(event: PointerEvent) {
		if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > PRESS_SLOP) pressEnd();
	}

	function pressEnd() {
		if (press) clearTimeout(press.timer);
		press = null;
	}

	/** A right-click on a row opens its ⋯ menu at the pointer; a finger's long press selects instead, and Shift keeps the browser's menu. */
	function openAt(event: MouseEvent, doc: NavDoc, section: NavKindSection["id"] | null) {
		if (!doc.menu || !itemMenu || renamingDoc === doc.id) return;
		const at = contextMenuAt(event);
		if (!at) return;
		hideCard();
		const row = event.currentTarget as HTMLElement;
		itemOpen = { item: doc, anchor: row.querySelector<HTMLElement>("[data-doc-menu]") ?? row, point: at.point, section };
	}

	/** Held, or about to be: the browser's own long-press (a drag, a context menu, the link's callout) stays out. */
	const holding = (doc: NavDoc) => press?.id === doc.id || pressed === doc.id;

	/**
	 * A tap while picking, or the lift of a long press. Caught on the way down (`onclickcapture`): the router's own
	 * listener on the page would follow the link before a delegated `onclick` could cancel it.
	 */
	function pickClick(event: MouseEvent, doc: NavDoc, section: NavKindSection["id"] | null) {
		if (pressed === doc.id) {
			pressed = null;
			return event.preventDefault();
		}
		if (canSelect(doc, section) && section && selecting === section && event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey)) {
			event.preventDefault();
			onitemselect?.(doc, "pick", section);
			return;
		}
		// A row that acts: decided here, while capturing. In a drawer (put at the end of the page) the router's link
		// handler on the page's root hears the click before the row's own handler and would follow its address.
		if (doc.onselect && event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey)) {
			event.preventDefault();
			doc.onselect();
		}
	}

	function rowClick(event: MouseEvent, doc: NavDoc, section: NavKindSection["id"] | null) {
		if (event.defaultPrevented) return;
		if (canSelect(doc, section) && (event.metaKey || event.ctrlKey || event.shiftKey)) {
			event.preventDefault();
			return onitemselect?.(doc, event.shiftKey && !(event.metaKey || event.ctrlKey) ? "range" : "toggle", section);
		}
		if (doc.onselect) {
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
			event.preventDefault();
			return doc.onselect();
		}
		go(event, doc.href);
	}

	/** A section that takes pins: Pinned, and the Files place's pinned files. */
	const pinsOf = (section: NavKindSection) => section.pins ?? section.id === "pinned";

	/** "/" in a pane's list (not in a field) goes to its filter. */
	function listKey(event: KeyboardEvent, pane: NavPane) {
		if (event.key !== "/" || !pane.filter) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest("input, textarea, [contenteditable='true']")) return;
		event.preventDefault();
		if (!pane.filter.open) return pane.filter.oninput(pane.filter.value);
		(event.currentTarget as HTMLElement).querySelector<HTMLInputElement>("[data-place-list-filter]")?.focus();
	}

	// ── Resizing the panes by the edges between them ─────────────────────
	let panesEl = $state<HTMLElement>();
	const PANE_MIN = 64;
	/** The two panes whose edge is being dragged, their heights then, and where the pointer went down. */
	let splitting = $state<{ a: NavPane["id"]; b: NavPane["id"]; y: number; ha: number; hb: number } | null>(null);
	const resizable = $derived(variant === "beside" && !!onpaneresize);
	/** Each open pane's flex-grow: the open panes always fill the height, whatever is folded. */
	const grows = $derived(paneGrow(panes));
	const paneHeight = (id: NavPane["id"]) => panesEl?.querySelector<HTMLElement>(`[data-sidebar-pane="${id}"]`)?.getBoundingClientRect().height ?? 0;

	/** Gives `a` `by` pixels more (less when negative) at the cost of `b`, and says every open pane's share. */
	function split(a: NavPane["id"], b: NavPane["id"], ha: number, hb: number, by: number) {
		const total = ha + hb;
		const nextA = Math.max(PANE_MIN, Math.min(total - PANE_MIN, ha + by));
		const heights: Partial<Record<NavPane["id"], number>> = {};
		for (const pane of panes) if (pane.id !== "workspace" && !pane.folded) heights[pane.id] = pane.id === a ? nextA : pane.id === b ? total - nextA : paneHeight(pane.id);
		const sum = Object.values(heights).reduce((all, h) => all + (h ?? 0), 0) || 1;
		// A folded pane keeps the share it had, for when it opens again.
		const sizes: Partial<Record<NavPane["id"], number>> = Object.fromEntries(panes.filter((pane) => pane.folded && pane.size).map((pane) => [pane.id, pane.size]));
		for (const [id, h] of Object.entries(heights)) sizes[id as NavPane["id"]] = Math.round(((h ?? 0) / sum) * 1000) / 1000;
		onpaneresize?.(sizes);
	}

	function splitDown(event: PointerEvent, a: NavPane["id"], b: NavPane["id"]) {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		splitting = { a, b, y: event.clientY, ha: paneHeight(a), hb: paneHeight(b) };
	}

	function splitMove(event: PointerEvent) {
		if (splitting) split(splitting.a, splitting.b, splitting.ha, splitting.hb, event.clientY - splitting.y);
	}

	function splitUp() {
		splitting = null;
	}

	/** The arrows move the edge the way they point. */
	function splitKey(event: KeyboardEvent, a: NavPane["id"], b: NavPane["id"]) {
		const by = event.key === "ArrowDown" ? NUDGE : event.key === "ArrowUp" ? -NUDGE : 0;
		if (event.key === "Home") return (event.preventDefault(), onpaneresize?.(null));
		if (!by) return;
		event.preventDefault();
		split(a, b, paneHeight(a), paneHeight(b), by);
	}

	// ── Moving panes (and Resources' folders) by dragging their headers ──
	/**
	 * A header being dragged with the pointer, not HTML drag and drop: rows put what they stand for on a drag
	 * (`dataTransfer`), and a pane must never pass for an item, nor an item for a pane. It starts once the pointer has
	 * gone 4 px; the click that ends it then folds nothing.
	 */
	type Moving = { kind: "pane" | "folder"; id: string; label: string; x: number; y: number; started: boolean; at: number; before: string | null | undefined; line: number | null; cancelled?: boolean };
	let moving = $state<Moving | null>(null);
	/** The click a drag ends with is swallowed. */
	let moved = false;
	/** What a move says to screen readers. */
	let moveNotice = $state("");
	const MOVE_SLOP = 4;
	const MOVING_PANE = "uppercase tracking-wide"; // tokens-allow: the copy of a pane header under the pointer reads as the header it is, in caps (PANE_HEAD)
	const movable = $derived(variant === "beside");

	/** The ids a header can land among, top to bottom: the panes, or the folders of the folder's pane. */
	function moveIds(kind: Moving["kind"], id: string): string[] {
		if (kind === "pane") return panes.map((pane) => pane.id);
		return panes.find((pane) => pane.sections.some((section) => section.id === id))?.sections.filter((section) => section.folder).map((section) => section.id) ?? [];
	}

	const moveEl = (kind: Moving["kind"], id: string) => panesEl?.querySelector<HTMLElement>(kind === "pane" ? `[data-sidebar-pane="${id}"]` : `[data-nav-kind-section="${id}"]`) ?? null;

	function moveDown(event: PointerEvent, kind: Moving["kind"], id: string, label: string) {
		if (!movable || event.button !== 0 || event.pointerType === "touch") return;
		if (kind === "pane" ? !onpanemove : !onfoldermove) return;
		// Its icons (filter, "+", ⋯) stay buttons.
		if ((event.target as HTMLElement).closest("[data-pane-actions], [data-nav-kind-add], [data-nav-folder-menu]")) return;
		moved = false;
		moving = { kind, id, label, x: event.clientX, y: event.clientY, started: false, at: 0, before: undefined, line: null };
	}

	function moveMove(event: PointerEvent) {
		const now = moving;
		if (!now || now.cancelled) return;
		if (!now.started && Math.hypot(event.clientX - now.x, event.clientY - now.y) <= MOVE_SLOP) return;
		event.preventDefault();
		const box = panesEl?.getBoundingClientRect();
		if (!box) return;
		// It lands before the first other one whose middle is under the pointer; after the last when none is.
		const ids = moveIds(now.kind, now.id);
		let before: string | null = null;
		for (const other of ids) {
			if (other === now.id) continue;
			const rect = moveEl(now.kind, other)?.getBoundingClientRect();
			if (rect && event.clientY < rect.top + rect.height / 2) {
				before = other;
				break;
			}
		}
		// Where it is now is no move: no line.
		const from = ids.indexOf(now.id);
		const same = before === (ids[from + 1] ?? null);
		let line: number | null = null;
		if (!same) {
			const anchor = before ? moveEl(now.kind, before) : moveEl(now.kind, ids.at(-1)!);
			const rect = anchor?.getBoundingClientRect();
			if (rect) line = (before ? rect.top : rect.bottom) - box.top + panesEl!.scrollTop;
		}
		moving = { ...now, started: true, at: event.clientY - box.top + panesEl!.scrollTop, before: same ? undefined : before, line };
	}

	function moveUp() {
		const now = moving;
		moving = null;
		if (!now?.started) return;
		moved = true;
		// The click that follows this pointerup (if any) is swallowed; none comes when the pointer ended elsewhere.
		setTimeout(() => (moved = false), 0);
		if (now.cancelled || now.before === undefined) return;
		if (now.kind === "pane") onpanemove?.(now.id as NavPane["id"], now.before as NavPane["id"] | null);
		else onfoldermove?.(now.id as NavKindSection["id"], now.before as NavKindSection["id"] | null);
		moveNotice = now.before ? `${now.label} moved above ${labelOf(now.kind, now.before)}` : `${now.label} moved to the bottom`;
	}

	function labelOf(kind: Moving["kind"], id: string): string {
		if (kind === "pane") return panes.find((pane) => pane.id === id)?.label ?? id;
		return panes.flatMap((pane) => pane.sections).find((section) => section.id === id)?.label ?? id;
	}

	/** Escape drops a drag where it started. */
	function moveKey(event: KeyboardEvent) {
		if (event.key !== "Escape" || !moving?.started || moving.cancelled) return;
		event.preventDefault();
		// Held until the pointer is let go, so the click that ends it folds nothing.
		moving = { ...moving, cancelled: true, before: undefined, line: null };
	}

	/** Alt+↑/↓ on a header moves it one place, and says so. */
	function moveByKey(event: KeyboardEvent, kind: Moving["kind"], id: string, label: string) {
		if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
		if (kind === "pane" ? !onpanemove : !onfoldermove) return;
		const ids = moveIds(kind, id);
		const at = ids.indexOf(id);
		const up = event.key === "ArrowUp";
		const neighbour = ids[up ? at - 1 : at + 1];
		event.preventDefault();
		if (at < 0 || !neighbour) return;
		const before = up ? neighbour : (ids[at + 2] ?? null);
		if (kind === "pane") onpanemove?.(id as NavPane["id"], before as NavPane["id"] | null);
		else onfoldermove?.(id as NavKindSection["id"], before as NavKindSection["id"] | null);
		moveNotice = `${label} moved ${up ? "above" : "below"} ${labelOf(kind, neighbour)}`;
		// The header moved in the page: it keeps the focus.
		void tick().then(() => panesEl?.querySelector<HTMLElement>(kind === "pane" ? `[data-pane-fold="${id}"]` : `[data-nav-section-fold="${id}"]`)?.focus());
	}

	/** A fold button's click, unless it ends a drag. */
	function unlessMoved(fold: () => void) {
		if (moved) {
			moved = false;
			return;
		}
		fold();
	}

	function go(event: MouseEvent, href: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		// The second click of a double-click: the first one already went there.
		if (event.detail > 1) return;
		onnavigate(href);
	}

	function commitRename(item: NavDoc, value: string) {
		renamingDoc = null;
		const title = value.trim();
		if (title && title !== item.title) onitemrename?.(item, title);
	}

	function toggleArchived(section: string) {
		const next = new Set(archivedOpen);
		if (!next.delete(section)) next.add(section);
		archivedOpen = next;
	}

	// ── Dropping refs: into Pinned, or held over a row to attach ─────────
	/** How many rows Pinned lists, for the line under its last row. */
	const pinnedCount = $derived(panes.flatMap((pane) => pane.sections).find((section) => pinsOf(section))?.items.filter((item) => !item.archived).length ?? 0);
	/** The row a ref is held over, and whether it has been held long enough to attach. */
	let hover = $state<{ id: string; armed: boolean } | null>(null);

	// ── Hover cards ──────────────────────────────────────────────────────
	/** The card beside a hovered row, drawn at fixed coordinates so the sidebar's scroll area does not clip it. */
	let hoverCard = $state.raw<{ item: NavDoc; x: number; y: number } | null>(null);
	let hoverCardTimer: ReturnType<typeof setTimeout> | undefined;
	function showCard(item: NavDoc, el: HTMLElement) {
		clearTimeout(hoverCardTimer);
		hoverCardTimer = setTimeout(() => {
			const rect = el.getBoundingClientRect();
			const top = Math.max(8, Math.min(rect.top, window.innerHeight - 320));
			hoverCard = { item, x: rect.right + 8, y: top };
		}, 450);
	}
	function hideCard() {
		clearTimeout(hoverCardTimer);
		hoverCard = null;
	}
	/** Where in Pinned a dropped ref would go: an index among its rows; null while not over it. */
	let pinAt = $state<number | null>(null);
	/** The row whose hold already opened its target, so a long hold opens it once. */
	let opened: string | null = null;
	/** The shared hold machine: a row is armed after `HOLD_MS`, and its target is opened once (`onholdopen`). */
	const hold = createHoldTracker({
		onchange: (state) => (hover = state),
		onarm: (id) => {
			const target = holdTargets.get(id);
			if (target && onholdopen && opened !== id) {
				opened = id;
				onholdopen(target);
			}
		},
	});
	const holdTargets = new Map<string, NavDoc>();
	const isRefDrag = (event: DragEvent) => dragKinds(event.dataTransfer?.types).items;
	function endDrag() {
		hold.end();
		pinAt = null;
	}
	/**
	 * An item is over a row. Dropped at once, it is added at the target's natural place (`onattachdrop`). Held for
	 * `HOLD_MS`, the target is opened (`onholdopen`), so the item can be placed exactly on its page.
	 */
	function overRow(event: DragEvent, doc: NavDoc, pinnedIndex: number | null, element: HTMLElement) {
		if (!isRefDrag(event)) return;
		const attach = !!onattachdrop && (attachable?.(doc) ?? false);
		const pin = pinnedIndex !== null && !!onpindrop;
		if (!attach && !pin) return;
		if (hover?.id !== doc.id) {
			opened = null;
			holdTargets.set(doc.id, doc);
			hold.over(doc.id);
		}
		if (attach && (hover?.armed || pinnedIndex === null)) {
			event.preventDefault();
			event.stopPropagation();
			pinAt = null;
			return;
		}
		if (pin) {
			// Not held yet: the Pinned list takes it, before or after this row by the pointer's side.
			event.preventDefault();
			event.stopPropagation();
			const box = element.getBoundingClientRect();
			pinAt = pinnedIndex! + (event.clientY > box.top + box.height / 2 ? 1 : 0);
		}
	}
	function dropOnRow(event: DragEvent, doc: NavDoc, pinnedIndex: number | null) {
		const armed = hover?.id === doc.id && hover.armed;
		const at = pinAt;
		endDrag();
		const refs = refsOfDrop(event.dataTransfer);
		if (!refs.length) return;
		if (onattachdrop && attachable?.(doc) && (armed || pinnedIndex === null)) {
			event.preventDefault();
			event.stopPropagation();
			for (const ref of refs) onattachdrop(doc, ref);
		} else if (pinnedIndex !== null && onpindrop) {
			event.preventDefault();
			event.stopPropagation();
			onpindrop(refs[0]!, at ?? pinnedIndex);
		}
	}
	function leaveRow(event: DragEvent, doc: NavDoc) {
		// Moving onto a child of the row is not leaving it.
		if ((event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) return;
		hold.leave(doc.id);
	}
	/** Over the Pinned section's header or its empty space: the end of the list. */
	function overPinned(event: DragEvent, count: number) {
		if (!onpindrop || !isRefDrag(event)) return;
		event.preventDefault();
		pinAt = pinAt ?? count;
	}
	function dropPinned(event: DragEvent) {
		const at = pinAt;
		endDrag();
		const ref = refsOfDrop(event.dataTransfer)[0];
		if (!ref || !onpindrop) return;
		event.preventDefault();
		onpindrop(ref, at ?? undefined);
	}

	const PANE_HEAD = "flex min-w-0 flex-1 items-center gap-1 self-stretch rounded-control border-none bg-transparent px-1 text-left text-small font-semibold uppercase tracking-wide text-fg-muted hover:text-fg"; // tokens-allow: pane headers in caps (Workspace, Projects, Resources), as the approved prototype draws them, VS Code style
	const DOT: Record<StatusTone, string> = { ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", info: "bg-info", neutral: "bg-fg-muted" };
	const TONE: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-info-text", neutral: "text-fg-muted" };
	const LINK = "flex min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-body no-underline";
	/** The current place is a lichen fill with dark text; the others are stone with a hover. */
	const CURRENT = "bg-accent font-semibold text-accent-contrast";
	const OTHER = "text-fg hover:bg-surface-hover";
	const SELECTED = "bg-surface-active text-fg";
	/** A count, note or icon on a row: its own colour on stone, the fill's dark text on the current row. */
	const aside = (current: boolean | undefined, tone = "text-fg-muted") => (current ? "text-accent-contrast" : tone);
</script>

{#if hoverCard}
	{@const card = hoverCard.item.card!}
	<div class="pointer-events-none fixed z-50 flex w-72 flex-col overflow-hidden rounded-control border border-line-strong bg-surface text-small text-fg shadow-lg" style="left:{hoverCard.x}px;top:{hoverCard.y}px" role="tooltip" data-nav-card={hoverCard.item.id}>
		{#if card.project}
			<ProjectStateCard {...card.project} />
		{:else}
			{#if card.image}<img src={card.image} alt="" class="max-h-40 w-full border-b border-line object-cover object-top" />{/if}
			<div class="flex flex-col gap-1.5 px-3 py-2.5">
				<span class="text-small text-fg-muted" data-nav-card-kind>{card.kind}</span>
				<span class="line-clamp-2 text-body font-semibold">{card.title}</span>
				{#if card.text}<span class="line-clamp-4 whitespace-pre-line text-fg-muted">{card.text}</span>{/if}
				{#if card.facts?.length}
					<dl class="m-0 flex flex-col gap-0.5">
						{#each card.facts as fact (fact.label)}<div class="flex justify-between gap-3"><dt class="text-fg-muted">{fact.label}</dt><dd class="m-0 truncate text-right">{fact.value}</dd></div>{/each}
					</dl>
				{/if}
				{#if card.links?.length}
					<div class="flex flex-wrap gap-x-3 text-accent-text">{#each card.links as link (link.label)}<span>{link.label}</span>{/each}</div>
				{/if}
			</div>
		{/if}
	</div>
{/if}

{#snippet docRow(doc: NavDoc, pinnedIndex: number | null = null, section: NavKindSection["id"] | null = null)}
	{@const kind = doc.kind ?? "doc"}
	{@const indent = { "padding-left": `${8 + (doc.depth ?? 0) * 16}px` }}
	{@const armed = hover?.id === doc.id && hover.armed && !!onattachdrop && (attachable?.(doc) ?? false)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class={["group group/doc relative flex items-center rounded-control", onitemdrag && (rowdraggable?.(doc) ?? true) && "cursor-grab", row, doc.current ? CURRENT : doc.selected ? SELECTED : OTHER, doc.archived && !doc.current && "text-fg-muted", doc.related && !armed && "outline outline-1 -outline-offset-1 outline-accent", armed && "outline outline-2 -outline-offset-2 outline-focus", pinnedIndex !== null && pinAt === pinnedIndex && "shadow-[0_-2px_0_0_var(--color-focus)]", pinnedIndex !== null && pinAt === pinnedIndex + 1 && pinAt === pinnedCount && "shadow-[0_2px_0_0_var(--color-focus)]"]}
		ondragover={(event) => overRow(event, doc, pinnedIndex, event.currentTarget)}
		ondragleave={(event) => leaveRow(event, doc)}
		ondrop={(event) => dropOnRow(event, doc, pinnedIndex)}
		onmouseenter={(event) => doc.card && showCard(doc, event.currentTarget)}
		onmouseleave={hideCard}
		onfocusin={(event) => doc.card && showCard(doc, event.currentTarget)}
		onfocusout={hideCard}
		oncontextmenu={(event) => openAt(event, doc, section)}
		data-drop={armed ? "attach" : undefined}
		data-nav-doc={doc.id} data-nav-kind={kind} data-current={doc.current ? "" : undefined} data-archived={doc.archived ? "" : undefined} data-untitled={doc.untitled ? "" : undefined} data-tick={kind === "doc" && doc.menu ? (doc.ticked ? "on" : "off") : undefined}
		data-selected={doc.selected ? "" : undefined}
		data-pinned={doc.pinned ? "" : undefined}
		data-related={doc.related ? "" : undefined}
	>
		{#if renamingDoc === doc.id}
			<!-- svelte-ignore a11y_autofocus -->
			<input
				class="my-0.5 ml-2 mr-1 h-7 min-w-0 flex-1 rounded-control border border-focus bg-surface px-1.5 text-small text-fg"
				value={doc.untitled ? "" : doc.title}
				placeholder="Untitled"
				aria-label={`Rename ${doc.title}`}
				autofocus
				data-doc-rename={doc.id}
				onblur={(event) => commitRename(doc, (event.currentTarget as HTMLInputElement).value)}
				onkeydown={(event) => {
					if (event.key === "Enter") (event.currentTarget as HTMLInputElement).blur();
					if (event.key === "Escape") renamingDoc = null;
				}}
			/>
		{:else}
			<a
				href={doc.href}
				class={[LINK, "self-stretch text-small", doc.current ? "text-accent-contrast" : "text-fg", canSelect(doc, section) && "select-none [-webkit-touch-callout:none]"]}
				style:padding-left={indent["padding-left"]}
				aria-current={doc.current ? "page" : undefined}
				draggable={onitemdrag ? "true" : undefined}
				data-sidebar-nav={kind === "research" ? "investigation" : kind}
				data-nav-investigation={kind === "research" ? doc.id : undefined}
				data-running={doc.running ? "" : undefined}
				onclickcapture={(event) => pickClick(event, doc, section)}
				onclick={(event) => rowClick(event, doc, section)}
				onpointerdown={(event) => pressDown(event, doc, section)}
				onpointermove={pressMove}
				onpointerup={pressEnd}
				onpointercancel={pressEnd}
				ontouchend={(event) => pressed === doc.id && event.preventDefault()}
				oncontextmenu={(event) => holding(doc) && event.preventDefault()}
				ondragstart={onitemdrag && ((event) => (holding(doc) ? event.preventDefault() : onitemdrag(doc, event)))}
				ondragend={endDrag}
			>
				{#if doc.status}
					<span class={cx("flex flex-none", doc.detail && "self-start pt-2", doc.current && "[&_*]:text-accent-contrast!")} data-nav-status={doc.status.tone}><DragIcon size={16} draggable={!!onitemdrag && (rowdraggable?.(doc) ?? true)}><Status label={doc.status.label} tone={doc.status.tone} variant="icon" spin={doc.status.spin} title={doc.status.title} /></DragIcon></span>
				{:else}
					<span class={cx("flex flex-none", doc.detail && "self-start mt-2", aside(doc.current))}><DragIcon icon={doc.archived ? "archive" : doc.icon} size={16} draggable={!!onitemdrag && (rowdraggable?.(doc) ?? true)} /></span>
				{/if}
				{#if doc.detail}
					<span class="flex min-w-0 flex-1 flex-col py-1.5">
						<span class={["truncate font-medium", doc.untitled && "italic"]} title={doc.title}>{doc.title}</span>
						<span class={["truncate font-normal", aside(doc.current)]} data-nav-detail>{doc.detail}</span>
					</span>
				{:else}
					<span class={["min-w-0 flex-1 truncate", doc.mono ? "font-mono" : "font-medium", (doc.untitled || doc.running) && "italic", doc.running && (doc.current ? "opacity-70" : "text-fg-muted")]} title={doc.title}>{doc.title}</span>
				{/if}
				{#if doc.pinned}<Icon name="pin" size={12} class={cx("flex-none", aside(doc.current))} label="Pinned" />{/if}
				{#if doc.mark}<span class="flex flex-none" title={doc.mark.label} data-nav-mark={doc.mark.icon}><Icon name={doc.mark.icon} size={12} class={aside(doc.current, "text-accent-text")} label={doc.mark.label} /></span>{/if}
				{#if armed}<span class={["flex-none text-small font-normal", aside(doc.current, "text-accent-text")]} data-nav-drop-hint>Add to {doc.title}</span>{/if}
				{#if doc.selected}<Icon name="check" size={12} class={cx("flex-none", aside(doc.current, "text-accent-text"))} label="Selected" />{/if}
				{#if doc.ticked}<Icon name="check" size={12} class={cx("flex-none", aside(doc.current, "text-accent-text"))} label="Picked whole" />{/if}
				{#if doc.note}<span class={["flex-none text-small font-normal", aside(doc.current, TONE[doc.note.tone ?? "neutral"])]} data-nav-note>{doc.note.label}</span>{/if}
				{#if doc.running && !doc.status}<Spinner size={10} tone={doc.current ? "current" : "accent"} class="flex-none" />{/if}
				{#if doc.count}<span class={["flex-none text-small font-normal", aside(doc.current)]} data-nav-doc-count>{doc.count}</span>{/if}
				{#if doc.branch}<span class={["flex min-w-0 max-w-[45%] flex-none items-center gap-1 text-small font-normal", aside(doc.current)]} title="Read at {doc.branch}" data-nav-branch={doc.branch}><Icon name="branch" size={12} class="flex-none" /><span class="truncate font-mono">{doc.branch}</span></span>{/if}
				{#if doc.dot}<span class={["size-2 flex-none rounded-full", DOT[doc.dot]]} aria-hidden="true" data-nav-dot={doc.dot}></span>{/if}
				{#if doc.chats}<span class={["flex-none text-small font-normal", aside(doc.current)]} title="{doc.chats} {doc.chats === 1 ? 'chat' : 'chats'}" data-nav-doc-chats>{doc.chats}</span>{/if}
				{#if doc.unfolds}<span class={cx("flex flex-none", doc.detail && "self-start pt-2", aside(doc.current))} data-nav-unfolds={doc.unfolds}><Icon name={doc.unfolds === "open" ? "chevron-down" : "chevron-right"} size={14} /></span>{/if}
			</a>
			{#if doc.menu && itemMenu}
				<button
					type="button"
					class={["mr-1 grid flex-none place-items-center rounded-control border-none bg-transparent", roomy ? "size-10" : "size-6", doc.current ? "text-accent-contrast hover:bg-accent-hover" : "text-fg-muted hover:bg-surface-active hover:text-fg", itemOpen?.item.id === doc.id || roomy ? "opacity-100" : "opacity-0 focus-visible:opacity-100 group-hover/doc:opacity-100 [@media(hover:none)]:opacity-100"]}
					aria-label={`More for ${doc.title}`}
					aria-haspopup="menu"
					aria-expanded={itemOpen?.item.id === doc.id}
					data-doc-menu={doc.id}
					onclick={(event) => (itemOpen = itemOpen?.item.id === doc.id ? null : { item: doc, anchor: event.currentTarget, section })}
				>
					<Icon name="dots" size={14} />
				</button>
			{/if}
		{/if}
	</div>
	{#if doc.children?.length}
		<div class="flex flex-col gap-px" data-nav-children={doc.id}>
			{#each doc.children as child (child.id)}{@render docRow(child, null, null)}{/each}
		</div>
	{/if}
{/snippet}

<!-- A kind section: its header folds it (chevron, name, count) with its "+"; then every row of the workspace. -->
{#snippet paneLink(link: NavPaneLink)}
	{#if link.href}
		<a href={link.href} class={["flex min-w-0 items-center gap-2 rounded-control text-small text-accent-text no-underline hover:bg-surface-hover", row, "pl-2"]} aria-label={link.ariaLabel} data-place-list-link={link.id} data-place-list-link-count={link.count} onclick={(event) => go(event, link.href!)}>{#if link.icon}<Icon name={link.icon} size={14} class="flex-none" />{/if}{#if link.count !== undefined || link.tone}<span class="flex min-w-0 flex-1">{#if link.tone}<Status variant="plain" tone={link.tone} label={link.label} class="min-w-0 shrink" />{:else}<span class="truncate">{link.label}</span>{/if}</span>{#if link.count !== undefined}<span class="flex-none pr-2 text-fg-muted">{link.count}</span>{/if}{:else}{link.label}{/if}</a>
	{:else}
		<button type="button" class={["flex items-center gap-2 rounded-control border-none bg-transparent text-left text-small text-fg-muted hover:bg-surface-hover hover:text-fg", row, "pl-2"]} data-place-list-link={link.id} onclick={() => link.onselect?.()}>{#if link.icon}<Icon name={link.icon} size={14} class="flex-none" />{/if}{link.label}</button>
	{/if}
{/snippet}

{#snippet kindSection(section: NavKindSection)}
	{@const live = section.items.filter((item) => !item.archived)}
	{@const archived = section.items.filter((item) => item.archived)}
	{@const shown = archivedOpen.has(section.id) || archived.some((item) => item.current)}
	{@const pinnedHere = pinsOf(section)}
	<section
		class={["group/section flex flex-none flex-col gap-px rounded-control", section.headless || section.folder ? "" : "pt-3 first:pt-1", pinnedHere && pinAt !== null && "bg-accent-subtle"]}
		aria-label={section.label}
		data-sidebar-section={section.id}
		data-nav-kind-section={section.id}
		data-folded={section.folded ? "" : undefined}
		data-drop={pinnedHere && pinAt !== null ? "pin" : undefined}
		ondragover={pinnedHere ? (event) => overPinned(event, live.length) : undefined}
		ondragleave={pinnedHere ? (event) => !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null) && (pinAt = null) : undefined}
		ondrop={pinnedHere ? dropPinned : undefined}
	>
		{#if section.folder}
		<!-- A folder: the whole header row folds it; its "+" (and ⋯) are always there, muted, so adding is found without hovering. -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class={["group/folder flex items-center rounded-control text-fg hover:bg-surface-hover", row, moving?.started && !moving.cancelled && moving.kind === "folder" && moving.id === section.id && "opacity-40"]}
			data-nav-folder={section.id}
			data-open={section.folded ? undefined : ""}
			data-moving={moving?.started && !moving.cancelled && moving.kind === "folder" && moving.id === section.id ? "" : undefined}
			onpointerdown={(event) => moveDown(event, "folder", section.id, section.label)}
		>
			<button
				type="button"
				class={["flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-control border-none bg-transparent pl-0 pr-2 text-left text-small text-inherit", !onkindfold && "pointer-events-none"]}
				aria-expanded={!section.folded}
				aria-keyshortcuts={onfoldermove && movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
				data-nav-section-fold={section.id}
				onclick={() => unlessMoved(() => onkindfold?.(section.id))}
				onkeydown={(event) => movable && moveByKey(event, "folder", section.id, section.label)}
			>
				<span class={["grid flex-none place-items-center text-fg-muted", roomy ? "w-8" : "w-5"]}><Icon name={section.folded ? "chevron-right" : "chevron-down"} size={14} /></span>
				<Icon name={section.icon ?? (section.folded ? "folder" : "folder-open")} size={16} class="flex-none text-fg-muted" />
				<h3 class="m-0 min-w-0 flex-1 truncate text-small font-medium">{section.label}</h3>
				{#if section.dot}<span class={["size-1.5 flex-none rounded-full", DOT[section.dot]]} aria-hidden="true" data-nav-section-dot={section.dot}></span>{/if}
				{#if section.total ?? live.length}<span class="flex-none font-normal text-fg-muted" data-nav-count>{section.total ?? live.length}</span>{/if}
			</button>
			{#if section.onadd}<span class={["flex", !section.menu?.length && "mr-1"]} data-nav-kind-add={section.id}><IconButton label={section.addLabel ?? `New ${section.label}`} size={roomy ? 44 : 24} onclick={section.onadd}><Icon name="plus" size={14} /></IconButton></span>{/if}
			{#if section.menu?.length}<span class="mr-1 flex" data-nav-folder-menu={section.id}><IconButton label={`More for ${section.label}`} size={roomy ? 44 : 24} active={folderMenu?.id === section.id} onclick={(event: MouseEvent) => (folderMenu = folderMenu?.id === section.id ? null : { id: section.id, anchor: event.currentTarget as HTMLElement })}><Icon name="dots" size={14} /></IconButton></span>{/if}
		</div>
		{:else if !section.headless}
		<div class={["flex items-center gap-1 pr-1", row]}>
			{#if section.href}
				<!-- The chevron folds; the heading is a link to the section's overview page. -->
				<div class={["flex min-w-0 flex-1 items-center self-stretch rounded-control text-small font-semibold", section.current ? CURRENT : OTHER]} data-current={section.current ? "" : undefined}>
					<button
						type="button"
						class={["grid flex-none place-items-center self-stretch rounded-control border-none bg-transparent text-inherit", roomy ? "w-8" : "w-5", !onkindfold && "pointer-events-none"]}
						aria-expanded={!section.folded}
						aria-label="{section.folded ? 'Unfold' : 'Fold'} {section.label}"
						data-nav-section-fold={section.id}
						onclick={() => onkindfold?.(section.id)}
					>
						<Icon name={section.folded ? "chevron-right" : "chevron-down"} size={14} />
					</button>
					<a href={section.href} class="flex min-w-0 flex-1 items-center gap-1.5 self-stretch pr-2 text-inherit no-underline" aria-current={section.current ? "page" : undefined} data-nav-section-link={section.id} onclick={(event) => go(event, section.href!)}>
						<h3 class="m-0 min-w-0 flex-1 truncate text-small font-semibold">{section.label}</h3>
						{#if section.dot}<span class={["size-1.5 flex-none rounded-full", DOT[section.dot]]} aria-hidden="true" data-nav-section-dot={section.dot}></span>{/if}<span class="flex-none font-normal" data-nav-count>{section.total ?? live.length}</span>
					</a>
				</div>
			{:else}
				<button
					type="button"
					class={["flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg-muted hover:text-fg", !onkindfold && "pointer-events-none"]}
					aria-expanded={!section.folded}
					data-nav-section-fold={section.id}
					onclick={() => onkindfold?.(section.id)}
				>
					<h3 class="m-0 min-w-0 flex-1 truncate text-small font-medium">{section.label}</h3>
					<span class={cx("flex-none font-normal", !section.folded && "opacity-0 group-hover/section:opacity-100")} data-nav-count>{section.total ?? live.length}</span>
					<span class={cx("grid flex-none place-items-center", !section.folded && "opacity-0 group-hover/section:opacity-100")}><Icon name={section.folded ? "chevron-right" : "chevron-down"} size={14} /></span>
				</button>
			{/if}
			{#if section.onadd}<span class="flex" data-nav-kind-add={section.id}><IconButton label={section.addLabel ?? `New ${section.label}`} size={roomy ? 44 : 28} onclick={section.onadd}><Icon name="plus" size={16} /></IconButton></span>{/if}
		</div>
		{/if}
		{#if !section.folded}
		{@const listed = limited(section, live)}
		<div class={["flex flex-col gap-px", section.folder && ["border-l border-line pl-1", roomy ? "ml-4" : "ml-2.5"]]} data-nav-folder-rows={section.folder ? section.id : undefined}>
			{#each listed as item, index (item.id)}{@render docRow(item, pinnedHere ? index : null, section.id)}{/each}
			{#if listed.length < live.length || (section.limit !== undefined && allOpen.has(section.id) && live.length > section.limit)}
				<button type="button" class={["flex items-center gap-2 rounded-control border-none bg-transparent pr-2 text-left text-small text-fg-muted hover:bg-surface-hover hover:text-fg", row, "pl-2"]} aria-expanded={listed.length === live.length} data-nav-show-all={section.id} onclick={() => toggleAll(section.id)}>
					<Icon name={listed.length < live.length ? "dots" : "chevron-up"} size={14} class="flex-none" />
					<span class="min-w-0 flex-1 truncate">{listed.length < live.length ? `Show all ${live.length}` : "Show fewer"}</span>
				</button>
			{/if}
			{#if archived.length}
				<button type="button" class={["flex items-center gap-2 rounded-control border-none bg-transparent pr-2 text-left text-small text-fg-muted hover:bg-surface-hover", row, "pl-2"]} aria-expanded={shown} data-nav-archived={section.id} onclick={() => toggleArchived(section.id)}>
					<Icon name={shown ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
					<span class="min-w-0 flex-1 truncate">Archived</span>
					<span class="flex-none">{archived.length}</span>
				</button>
				{#if shown}{#each archived as item (item.id)}{@render docRow(item, null, section.id)}{/each}{/if}
			{/if}
			{#if !live.length && !archived.length}
				<span class={["flex items-center text-small text-fg-muted", row, "pl-2"]} data-nav-empty={section.id}>{section.empty ?? (pinnedHere && onpindrop ? "Drag things here to pin them" : "None yet")}</span>
			{/if}
			{#if section.more}
				<a href={section.more.href} class={["flex items-center rounded-control text-small text-accent-text no-underline hover:bg-surface-hover", row, "pl-2"]} data-nav-section-more={section.id} onclick={(event) => go(event, section.more!.href)}>{section.more.label}</a>
			{/if}
			{#if section.footer}{@render section.footer()}{/if}
		</div>
		{/if}
	</section>
{/snippet}


{#snippet panel()}
<aside
	aria-label="Workspace"
	class={["frame-stone box-border flex min-h-0 flex-col overflow-hidden bg-bg text-fg", variant === "beside" ? "relative max-w-[calc(100vw-24px)] flex-none" : "h-full min-w-0 flex-1"]}
	style:width={variant === "beside" ? `${width}px` : undefined}
	data-projects-panel={variant === "beside" ? "open" : "drawer"}
>
	<div class="flex h-14 flex-none items-center gap-1 pl-2 pr-1.5" data-sidebar-head>
		<div class="min-w-0 flex-1">{@render switcher()}</div>
		<span class="flex" data-top-search data-sidebar-search><IconButton label="Search" shortcut={searchKeys} size={roomy ? 44 : 32} onclick={onsearch}><Icon name="search" size={18} /></IconButton></span>
		{#if onclose}<span class="flex" data-sidebar-toggle><IconButton label="Close" size={44} onclick={onclose}><Icon name="close" size={20} /></IconButton></span>{/if}
	</div>
	{#if context}{@render context()}{/if}
	{#if onnew}
		<button type="button" class={["mx-3 mb-2 flex flex-none items-center gap-2 rounded-control border border-line-strong bg-transparent px-3 text-left text-body font-medium text-fg transition-colors duration-150 hover:bg-surface-hover", roomy ? "h-11" : "h-10"]} aria-keyshortcuts="Control+J Meta+J" data-new-project onclick={onnew}>
			<Icon name="plus" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">New project</span>
			{#if newKeys}<kbd class="flex-none border-none bg-transparent p-0 font-mono text-small font-normal text-fg-muted">{newKeys}</kbd>{/if}
		</button>
	{/if}
	<!-- Beside the page the open panes share the height, each scrolling; in a phone's drawer they stack and scroll as one. -->
	<div class={["relative flex min-h-0 flex-1 flex-col border-t border-line", roomy && "overflow-y-auto overflow-x-hidden", moving?.started && "cursor-grabbing select-none"]} data-sidebar-panes bind:this={panesEl}>
		{#each panes as pane, index (pane.id)}
			{@const flexible = pane.id !== "workspace" && !pane.folded && !roomy}
			{@const before = flexible ? panes.slice(0, index).findLast((other) => other.id !== "workspace" && !other.folded) : undefined}
			{#if before && resizable}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
				<div
					role="separator"
					aria-orientation="horizontal"
					aria-label="Resize {before.label} and {pane.label}"
					tabindex="0"
					title="Drag to resize, double-click to reset"
					class={["relative z-10 -my-[3px] h-[5px] flex-none cursor-ns-resize touch-none select-none transition-colors duration-150 hover:bg-accent focus-visible:bg-accent focus-visible:-outline-offset-2", splitting?.b === pane.id && "bg-accent"]}
					data-pane-resize="{before.id}:{pane.id}"
					onpointerdown={(event) => splitDown(event, before.id, pane.id)}
					onpointermove={splitMove}
					onpointerup={splitUp}
					onpointercancel={splitUp}
					onlostpointercapture={splitUp}
					ondblclick={() => onpaneresize?.(null)}
					onkeydown={(event) => splitKey(event, before.id, pane.id)}
				></div>
			{/if}
			<section
				class={["flex min-h-0 flex-col transition-opacity duration-150", index > 0 && "border-t border-line", moving?.started && !moving.cancelled && moving.kind === "pane" && moving.id === pane.id && "opacity-40"]}
				data-moving={moving?.started && !moving.cancelled && moving.kind === "pane" && moving.id === pane.id ? "" : undefined}
				style:flex={flexible ? `${grows[pane.id] ?? 1} 1 0px` : "none"}
				aria-label={pane.label}
				data-sidebar-pane={pane.id}
				data-folded={pane.folded ? "" : undefined}
				data-place-list={pane.id === "projects" ? "work" : pane.id === "resources" ? "library" : pane.id}
			>
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div class={["flex flex-none items-center gap-0.5 pl-1.5 pr-1.5", roomy ? "h-11" : "h-8"]} data-pane-head={pane.id} title={movable && onpanemove ? "Drag to move" : undefined} onpointerdown={(event) => moveDown(event, "pane", pane.id, pane.label)}>
					<button
						type="button"
						class={PANE_HEAD}
						aria-expanded={!pane.folded}
						aria-keyshortcuts={onpanemove && movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
						data-pane-fold={pane.id}
						onclick={() => unlessMoved(() => onpanefold?.(pane.id))}
						onkeydown={(event) => movable && moveByKey(event, "pane", pane.id, pane.label)}
					>
						<Icon name={pane.folded ? "chevron-right" : "chevron-down"} size={14} class="flex-none" />
						<h2 class="m-0 min-w-0 flex-1 truncate text-small font-semibold">{pane.label}</h2>
					</button>
					{#if pane.actions}<div class="flex flex-none items-center gap-0.5" data-pane-actions={pane.id}>{@render pane.actions()}</div>{/if}
				</div>
				{#if !pane.folded}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div class={["flex min-h-0 flex-col overflow-x-hidden px-3 pb-2", flexible ? "flex-1 overflow-y-auto" : ""]} data-nav-scroll data-pane-body={pane.id} onkeydown={(event) => listKey(event, pane)}>
						{#if pane.chips?.length}
							<div class="flex flex-none flex-wrap gap-1 pb-1.5" role="group" aria-label="Show" data-place-list-chips>
								{#each pane.chips as chip (chip.id)}
									<button
										type="button"
										class={["rounded-full border px-2.5 text-small", roomy ? "h-11" : "h-6", chip.active ? "border-accent bg-accent-subtle font-semibold text-fg" : "border-line bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"]}
										aria-pressed={!!chip.active}
										data-place-list-chip={chip.id}
										onclick={() => pane.onchip?.(chip.id)}
									>{chip.label}{#if chip.count !== undefined}<span class="ml-1 font-normal">{chip.count}</span>{/if}</button>
								{/each}
							</div>
						{/if}
						{#if pane.filter?.open}
							{@const filter = pane.filter}
							<label class={["mb-1.5 flex flex-none items-center gap-2 rounded-control border border-line bg-bg px-2 text-small text-fg-muted focus-within:border-focus", roomy ? "h-11" : "h-8"]}>
								<Icon name="search" size={14} class="flex-none" />
								<!-- svelte-ignore a11y_autofocus -->
								<input
									class="min-w-0 flex-1 border-none bg-transparent p-0 text-small text-fg outline-none placeholder:text-fg-muted"
									type="search"
									placeholder={filter.placeholder}
									aria-label={filter.placeholder}
									value={filter.value}
									autofocus
									data-place-list-filter
									oninput={(event) => filter.oninput((event.currentTarget as HTMLInputElement).value)}
									onkeydown={(event) => event.key === "Escape" && filter.value && (event.preventDefault(), filter.oninput(""))}
								/>
								<kbd class="flex-none rounded-control border border-line px-1 font-sans text-small leading-4">/</kbd>
							</label>
						{/if}
						{#if pane.lead?.length}
							<div class="flex flex-none flex-col pb-1" data-place-list-lead={pane.id}>
								{#each pane.lead as link (link.id)}{@render paneLink(link)}{/each}
							</div>
						{/if}
						{#each pane.sections as section (section.id)}{@render kindSection(section)}{/each}
						{#if pane.quiet}
							{@const quiet = pane.quiet}
							<button type="button" class={["flex flex-none items-center gap-2 rounded-control border-none bg-transparent pl-2 pr-2 text-left text-small text-fg-muted hover:bg-surface-hover hover:text-fg", row]} aria-expanded={quiet.open} data-pane-quiet={pane.id} onclick={quiet.ontoggle}>
								<Icon name="layers" size={14} class="flex-none" />
								<span class="min-w-0 flex-1 truncate">{quiet.label}</span>
								<Icon name={quiet.open ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
							</button>
							{#if quiet.open}{#each quiet.sections as section (section.id)}{@render kindSection(section)}{/each}{/if}
						{/if}
						{#if pane.outline && outline}
							<section class="flex flex-none flex-col gap-px pt-2" aria-label="On this tab" data-sidebar-section="outline" data-nav-kind-section="outline" data-folded={outlineFolded ? "" : undefined}>
								<div class={["flex items-center gap-1 pr-1", row]}>
									<button type="button" class={["flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-control border-none bg-transparent pl-0 pr-2 text-left text-small font-semibold text-fg-muted hover:bg-surface-hover hover:text-fg", !onkindfold && "pointer-events-none"]} aria-expanded={!outlineFolded} data-nav-section-fold="outline" onclick={() => onkindfold?.("outline")}>
										<span class={["grid flex-none place-items-center", roomy ? "w-8" : "w-5"]}><Icon name={outlineFolded ? "chevron-right" : "chevron-down"} size={14} /></span>
										<h3 class="m-0 min-w-0 flex-1 truncate text-small font-semibold">On this tab</h3>
										{#if outlineCount !== undefined}<span class="flex-none font-normal" data-nav-count>{outlineCount}</span>{/if}
									</button>
								</div>
								{#if !outlineFolded}{@render outline()}{/if}
							</section>
						{/if}
						{#each pane.after ?? [] as section (section.id)}{@render kindSection(section)}{/each}
						{#if !pane.sections.some((section) => section.items.length) && !pane.quiet && pane.empty}
							<p class="m-0 px-2 py-2 text-small text-fg-muted" data-place-list-empty>{pane.empty}</p>
						{/if}
						{#if pane.links?.length}
							<div class="flex flex-none flex-col pt-1">
								{#each pane.links as link (link.id)}{@render paneLink(link)}{/each}
							</div>
						{/if}
					</div>
				{/if}
			</section>
		{/each}
		{#if roomy && selecting}<div class="h-40 flex-none" aria-hidden="true"></div>{/if}
		{#if !panes.some((pane) => pane.id !== "workspace" && !pane.folded)}<div class="flex-1" aria-hidden="true"></div>{/if}
		{#if moving?.started && !moving.cancelled}
			<!-- Where the dragged header lands, and a copy of it under the pointer. -->
			{#if moving.line !== null}<div class="pointer-events-none absolute inset-x-1.5 z-20 h-[3px] -translate-y-1/2 rounded-full bg-accent" style:top="{moving.line}px" data-move-line></div>{/if}
			<div class="pointer-events-none absolute left-3 right-3 z-30 flex h-8 translate-y-2 items-center gap-1 rounded-control bg-bg px-2 text-small font-semibold text-fg shadow-lg ring-1 ring-line {moving.kind === 'pane' ? MOVING_PANE : ''}" style:top="{moving.at}px" data-move-ghost={moving.id} aria-hidden="true">
				<Icon name={moving.kind === "pane" ? "chevron-down" : "folder"} size={14} class="flex-none text-fg-muted" /><span class="min-w-0 truncate">{moving.label}</span>
			</div>
		{/if}
	</div>
	{#if selection}{@render selection()}{/if}
	<div class="flex flex-none flex-col gap-0.5 border-t border-line px-3 py-2" data-sidebar-foot>
		{#if goals}{@render goals()}{/if}
		{@render more()}
		{@render account()}
	</div>
	{#if resize && variant === "beside"}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			role="separator"
			aria-orientation="vertical"
			aria-label="Resize the sidebar"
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
{/snippet}

<svelte:window onpointermove={moveMove} onpointerup={moveUp} onpointercancel={() => (moving = null)} onkeydown={moveKey} />

<div class={["flex min-h-0", variant === "beside" ? "flex-none" : "h-full w-full flex-col"]} data-sidebar="left" data-workspace-nav="open" data-workspace-sidebar="open">
	{@render panel()}
	<div class="sr-only" aria-live="polite" data-move-notice>{moveNotice}</div>
</div>

{#if folderMenu && folderMenuItems.length}
	<Menu anchor={folderMenu.anchor} placement="bottom-start" label="More" onclose={() => (folderMenu = null)} data={{ "data-nav-folder-menu-open": folderMenu.id }}>
		{#each folderMenuItems as entry (entry.id)}
			{#if entry.divider}<MenuDivider />{/if}
			<span class="contents" data-nav-folder-menu-item={entry.id}>
				<MenuItem onselect={() => ((folderMenu = null), entry.onselect())}>
					{#snippet leading()}<Icon name={entry.icon} size={16} class="flex-none text-fg-muted" />{/snippet}
					<span class="min-w-0 flex-1">{entry.label}</span>{#if entry.hint}<span class="ml-4 flex-none text-small text-fg-muted">{entry.hint}</span>{/if}
				</MenuItem>
			</span>
		{/each}
	</Menu>
{/if}

{#if itemOpen && itemMenu}
	{@const { item, anchor, point, section } = itemOpen ?? itemLast.open!}
	{@render itemMenu({ item, anchor, point, onclose: () => (itemOpen = null), rename: onitemrename ? () => (renamingDoc = item.id) : undefined, select: canSelect(item, section) ? () => onitemselect?.(item, "pick", section) : undefined, section })}
{/if}
