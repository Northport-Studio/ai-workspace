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
		/** Label and value pairs: "Round 3", "Edited 2 hours ago"; with a tone, the value is a status (a monitor's "Failing"). */
		facts?: { label: string; value: string; tone?: StatusTone }[];
		/** Said when it lists nothing: "No monitors yet". */
		empty?: string;
		/** Quick links. */
		links?: { label: string; href: string }[];
	}

	/** A row of the list: a project, a pin, a monitor, Apps… */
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
		/** A second line under the title. */
		detail?: string;
		/** The title's tooltip when the title alone does not say which it is (two projects of one name): "Foundation, atlas, started 2h ago". */
		tip?: string;
		/** A small status dot at the right: waiting for an answer (warn), a healthy monitor (ok). */
		dot?: StatusTone;
		/**
		 * Something new in it for you (a thing you follow, a conversation): its title bold with a dot at the right. False:
		 * followed and read, its title muted. Left out: not followed, drawn as usual.
		 */
		unread?: boolean;
		/** Mentions of you in it since you last opened it: an `@` count at the right. */
		mentions?: number;
		/** How many chats it has, at the right. */
		chats?: number;
		/** Still being worked on: a spinner at the right, and its title greyed in italics. */
		running?: boolean;
		/** Shown in a card beside the row while it is hovered. */
		card?: NavCard;
		/** A few words at the right, with a tone: a project's "asks", a monitor's "1 failing". */
		note?: { label: string; tone?: StatusTone };
		/** A number at the right: Apps running. */
		count?: number;
		/** Picked whole for the composer (a check beside its name). */
		ticked?: boolean;
		/** In the selection of several rows (⌘/Ctrl- or Shift-click, a long press, see `onitemselect`). */
		selected?: boolean;
		/** Put away: listed under "Archived". */
		archived?: boolean;
		/** Its ⋯ menu is offered. */
		menu?: boolean;
		/** The document it is kept in: null for the workspace's own. */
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
		/**
		 * The chevron is a button of its own at the left (a parent project's sub-projects): it folds or unfolds the row's
		 * children without opening the row, and says so with `aria-expanded`.
		 */
		onfold?: () => void;
		/** What `onfold` folds, for its accessible name ("sub-projects"). */
		foldsWhat?: string;
		/** What it holds, drawn under it. */
		children?: NavDoc[];
		/** Its title is a path, a branch or a hash: the mono font. */
		mono?: boolean;
		/** The branch a repository is read at, at the right in the secondary colour. */
		branch?: string;
	}

	/** A section of the list under a quiet heading: Active, Pinned (which folds), Runs. */
	export interface NavKindSection {
		/** No heading: its rows only. */
		headless?: boolean;
		id: "workspace" | "active" | "runs" | "quiet" | "uploads" | "earlier" | "docs" | "prototypes" | "projects" | "research" | "canvases" | "pinned" | "repos" | "goals" | "needs_you" | "recent" | "working" | "ready" | "drafts" | "monitors" | "apps" | "insights" | "outline" | "unread" | "files" | "sources" | "states" | "chats" | "library" | "messages";
		label: string;
		/** Its rows. */
		items: NavDoc[];
		/** How many it holds, at the right of a folding heading. */
		total?: number;
		/** Something in it is at work (info) or waits (warn): for lists that group by state (Home's). */
		dot?: StatusTone;
		/** Folds to its heading (the heading is then a button with the count and a chevron); left out, it never folds. */
		folded?: boolean;
		/**
		 * A row under its rows: a link to everything of its kind ("All pinned"), or a toggle that shows more of its rows in
		 * place ("Show 3 more" / "Show less", `expanded` once they show).
		 */
		more?: { label: string; href: string } | { label: string; onselect: () => void; expanded: boolean };
		/** Links under its rows, before `more`: "Merge queue 3". */
		links?: NavSectionLink[];
		/** Said when it holds nothing; nothing is said when left out. */
		empty?: string;
		/** Pinned: refs dropped on it are pinned (`onpindrop`). */
		pins?: boolean;
		/** A quiet heading drawn above it, over the folders that follow: "Resources". */
		group?: string;
		/** A folder of Resources: a folder icon on its heading, and no gap above it under its group. */
		folder?: boolean;
		/** A "+" at the right of its heading: what it makes ("New doc"). */
		add?: { label: string; onselect: () => void };
		/** Its heading's name is a link to the page of everything of its kind (Projects); the chevron still folds it. */
		href?: string;
		/** A few words at the right of its heading, with a tone, a spinner and a hover card: Projects' "2 working". */
		aside?: { label: string; tone?: StatusTone; spin?: boolean; card?: NavCard };
		/** A folder's ⋯ beside its "+": more ways to add, and where its kind is managed. `divider` draws a line above the item; `hint` is a quiet word at its right. */
		menu?: { id: string; label: string; icon: IconName; hint?: string; divider?: boolean; onselect: () => void }[];
	}

	/** A place at the top of the sidebar: Home, Projects, Goals, Files, Search. */
	export interface NavPlace {
		/** Also `data-sidebar-nav`. */
		id: string;
		label: string;
		icon: IconName;
		/** Where it goes; a place without one acts (`onselect`). */
		href?: string;
		/** Acts instead of going: Search opens the palette, Goals a menu of goals. Gets the row, for a menu to hang from. */
		onselect?: (anchor: HTMLElement) => void;
		/** A quiet number at the right: "24". */
		count?: number | string;
		/** Its shortcut at the right ("⌘K"), hidden on a phone. */
		keys?: string;
		/** On screen: the lichen row. */
		current?: boolean;
		/** Something in it waits: a dot before the count, named for a screen reader. */
		dot?: { tone: StatusTone; label: string };
		/** It opens a menu, open now or not. */
		menu?: { open: boolean };
		/** `data-*` attributes on its row, for tests and capture targets. */
		data?: Record<string, string | undefined>;
	}

	/** A link under a section's rows. */
	export interface NavSectionLink {
		id: string;
		label: string;
		href: string;
		icon?: IconName;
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
	 * The one sidebar of a workspace, on stone: the switcher, the context box and New, the places (Home, Projects,
	 * Goals, Files, Search), then Active (the open projects with their state in a word), Pinned (folded to its count),
	 * Resources (a folder per kind, each with its "+")
	 * and Runs, and at its foot Workspace settings and the account. Every row keeps its hover card, ⋯ menu, rename,
	 * selection of several, drag into the composer, drop onto Pinned and drop onto a project. Beside the page (32px
	 * rows), or a `drawer` on a narrow window or a phone (40px rows, the close button at its edge).
	 */
	import { untrack, type Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import ProjectStateCard from "./ProjectStateCard.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import { contextMenuAt } from "../controls/context-menu.ts";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		/** `beside` the page; a `drawer` over it (roomier rows). */
		variant?: "beside" | "drawer";
		/** The workspace switcher: the logo, the name and its chevron. */
		switcher: Snippet;
		/** New (⌘J). Left out for viewers. */
		onnew?: () => void;
		/** Above New: the context box (`ContextTray`). */
		context?: Snippet;
		/** The search bar under the switcher: it looks like a field and opens the command palette. */
		search?: { label: string; keys?: string; onselect: () => void };
		newKeys?: string;
		/** Home, Projects, Goals, Files, Search. */
		places: NavPlace[];
		/** Active, Pinned, Runs. */
		sections: NavKindSection[];
		/** At the foot: Workspace settings, the account and its bell. */
		foot: Snippet;
		/** Over the foot: the bar of what is selected in the list. */
		selection?: Snippet;
		/** A folding section's heading was pressed: fold it or unfold it. */
		onkindfold?: (kind: NavKindSection["id"]) => void;
		/** A row's ⋯ menu, drawn by the host (`NavItemMenu`) while it is open. */
		itemMenu?: Snippet<[NavItemMenuArgs]>;
		/** The name typed in a row after "Rename" in its menu; absent for someone who may not rename. */
		onitemrename?: (item: NavDoc, title: string) => void;
		/** A row whose name is typed in at once, as "Rename" does. Each new id starts it once. */
		renaming?: string | null;
		/** A row is dragged, from the section it is listed in: the host puts what it stands for on the drag (with the rest of a selection it is in). Rows are not draggable without it. */
		onitemdrag?: (item: NavDoc, event: DragEvent, section: NavKindSection["id"] | null) => void;
		/** Which rows the host lets go: they show the handle. */
		rowdraggable?: (item: NavDoc) => boolean;
		/** A ref was dropped in the Pinned section: pin it at the index among its rows (the end when left out). Absent: not a drop target. */
		onpindrop?: (ref: WorkRef, at?: number) => void;
		/** A ref was dropped on a row: attach it to the row. Absent: rows are not drop targets. */
		onattachdrop?: (target: NavDoc, ref: WorkRef) => void;
		/** An item was held over a row long enough: open what the row stands for, so the item can be dropped on its page. */
		onholdopen?: (target: NavDoc) => void;
		/** Whether things can be attached to this row (a project); with `dragged`, a row of this sidebar, whether that one can. */
		attachable?: (target: NavDoc, dragged?: NavDoc | null) => boolean;
		/** Whether a row dragged within `section` can be put before or after `target` there (Active's projects). */
		rowmovable?: (section: NavKindSection["id"], dragged: NavDoc, target: NavDoc) => boolean;
		/** A row was dropped before (or `after`) another of its section, where `rowmovable` lets it. */
		onrowmove?: (section: NavKindSection["id"], dragged: NavDoc, target: NavDoc, after: boolean) => void;
		/** A row was clicked with ⌘/Ctrl or Shift, or held on a touch screen: the host selects it in the section it is listed in. The click then goes nowhere. */
		onitemselect?: (item: NavDoc, how: NavSelectHow, section: NavKindSection["id"] | null) => void;
		/** Ctrl/Cmd+C with a row focused (and no text selected): the host puts what it stands for on the clipboard (`event.clipboardData`) and cancels the event. */
		onitemcopy?: (item: NavDoc, event: ClipboardEvent, section: NavKindSection["id"] | null) => void;
		/** A row with a menu held on a touch screen (outside a selection by touch): the host opens its action sheet. Without it, holding selects. */
		onitemhold?: (item: NavDoc, section: NavKindSection["id"] | null) => void;
		/** The row held now (its sheet is open): drawn lifted. */
		held?: string | null;
		/** The section whose rows are being picked by touch: a plain tap on one of its rows selects it or takes it out instead of opening it. */
		selecting?: NavKindSection["id"] | null;
		/** The kinds of rows, or the sections, whose rows can be selected several at once. */
		selectable?: (NavItemKind | NavKindSection["id"])[];
		/** A row was clicked without a modifier key: the host goes there (and closes a drawer). */
		onnavigate: (href: string) => void;
		/** Closes the drawer: its button sits at the edge of the switcher's row. */
		onclose?: () => void;
		/** How wide it is drawn beside the page (px); 264 when left out. */
		width?: number;
		/** Its right edge is dragged to resize it, between `min` and `max`: the width asked for, the end of a drag, and a double click or Home (back to the default). */
		resize?: { min: number; max: number; onresize: (width: number) => void; onend: () => void; onreset: () => void };
	}

	let {
		variant = "beside",
		switcher,
		context,
		search,
		onnew,
		newKeys,
		places,
		sections,
		foot,
		selection,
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
		rowmovable,
		onrowmove,
		onnavigate,
		onitemselect,
		onitemcopy,
		onitemhold,
		held = null,
		selectable = [],
		selecting = null,
		onclose,
		width = 264,
		resize,
	}: Props = $props();

	const uid = $props.id();
	const roomy = $derived(variant !== "beside");
	/** 32px rows beside the page, 40px in a drawer. */
	const row = $derived(roomy ? "min-h-10" : "min-h-8");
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

	// ── A folder's ⋯, and its archived rows ─────────────────────────────
	let folderMenu = $state.raw<{ section: NavKindSection; anchor: HTMLElement } | null>(null);
	/** Folders whose archived rows are unfolded. */
	let archivedOpen = $state.raw<ReadonlySet<string>>(new Set());

	function toggleArchived(section: string) {
		const next = new Set(archivedOpen);
		if (!next.delete(section)) next.add(section);
		archivedOpen = next;
	}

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
		// Held: its action sheet, unless rows of its section are being picked (then it joins them).
		const sheet = !!onitemhold && !!doc.menu && !(section && selecting === section && canSelect(doc, section));
		if (event.pointerType !== "touch" || (!sheet && !canSelect(doc, section))) return;
		const timer = setTimeout(() => {
			press = null;
			pressed = doc.id;
			navigator.vibrate?.(10);
			if (sheet) onitemhold?.(doc, section);
			else onitemselect?.(doc, "pick", section);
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
		const element = event.currentTarget as HTMLElement;
		itemOpen = { item: doc, anchor: element.querySelector<HTMLElement>("[data-doc-menu]") ?? element, point: at.point, section };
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

	/** A plain click goes there in place; with a modifier the browser opens the link its own way. */
	function go(event: MouseEvent, href: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		// The second click of a double-click: the first one already went there.
		if (event.detail > 1) return;
		onnavigate(href);
	}

	function placeClick(event: MouseEvent, place: NavPlace) {
		if (place.onselect) {
			event.preventDefault();
			return place.onselect(event.currentTarget as HTMLElement);
		}
		if (place.href) go(event, place.href);
	}

	function commitRename(item: NavDoc, value: string) {
		renamingDoc = null;
		const title = value.trim();
		if (title && title !== item.title) onitemrename?.(item, title);
	}

	// ── Dropping refs: into Pinned, or onto a row to attach ─────────────
	/** A section that takes pins. */
	const pinsOf = (section: NavKindSection) => section.pins ?? section.id === "pinned";
	/** How many rows Pinned lists, for the line under its last row. */
	const pinnedCount = $derived(sections.find((section) => pinsOf(section))?.items.length ?? 0);
	/** The row a ref is held over, and whether it has been held long enough to open. */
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
	/** The row a dragged item would be added to (dropped now); null over the edges of a pinned row, where it pins. */
	let attaching = $state<string | null>(null);
	/** The row of this sidebar being dragged, and the section it is listed in; null for a drag from elsewhere. */
	let dragged: { doc: NavDoc; section: NavKindSection["id"] | null } | null = null;
	/** Where a row dragged within its section would go: before or after the row `id`. */
	let moveAt = $state<{ id: string; after: boolean } | null>(null);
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
	const canAttach = (doc: NavDoc, from?: NavDoc | null) => !!onattachdrop && (attachable?.(doc, from) ?? false);
	function endDrag() {
		hold.end();
		pinAt = null;
		attaching = null;
		moveAt = null;
		dragged = null;
	}
	/** A row of `section` dragged over `doc` of the same section, where the host lets it be put. */
	const canMove = (doc: NavDoc, section: NavKindSection["id"] | null) => !!section && !!onrowmove && !!dragged && dragged.section === section && dragged.doc.id !== doc.id && (rowmovable?.(section, dragged.doc, doc) ?? false);
	/**
	 * An item is over a row. Dropped at once, it is added at the target's natural place (`onattachdrop`). Held for
	 * `HOLD_MS`, the target is opened (`onholdopen`), so the item can be placed exactly on its page.
	 */
	function overRow(event: DragEvent, doc: NavDoc, pinnedIndex: number | null, element: HTMLElement, section: NavKindSection["id"] | null) {
		if (!isRefDrag(event)) return;
		// A row of this sidebar is taken only by a row that takes that one: over any other it is put in place, never refused.
		const attach = canAttach(doc, dragged?.doc);
		const pin = pinnedIndex !== null && !!onpindrop;
		const move = !pin && canMove(doc, section);
		if (!attach && !pin && !move) return;
		// Held, a row that takes things opens; one that does not is only a place to put the dragged row.
		if (attach && hover?.id !== doc.id) {
			opened = null;
			holdTargets.set(doc.id, doc);
			hold.over(doc.id);
		}
		const box = element.getBoundingClientRect();
		const below = event.clientY > box.top + box.height / 2;
		// A row that takes things takes them over its middle; near its top or bottom edge the drop pins or moves there instead.
		const nearEdge = (pin || move) && Math.min(event.clientY - box.top, box.bottom - event.clientY) < box.height / 4;
		if (attach && (hover?.armed || !nearEdge)) {
			event.preventDefault();
			event.stopPropagation();
			pinAt = null;
			moveAt = null;
			attaching = doc.id;
			return;
		}
		attaching = null;
		if (move) {
			event.preventDefault();
			event.stopPropagation();
			moveAt = { id: doc.id, after: below };
			return;
		}
		if (pin) {
			// The Pinned list takes it, before or after this row by the pointer's side.
			event.preventDefault();
			event.stopPropagation();
			pinAt = pinnedIndex! + (below ? 1 : 0);
		}
	}
	function dropOnRow(event: DragEvent, doc: NavDoc, pinnedIndex: number | null, section: NavKindSection["id"] | null) {
		const onIt = attaching === doc.id;
		const at = pinAt;
		const moving = moveAt?.id === doc.id ? moveAt : null;
		const from = dragged;
		endDrag();
		if (moving && from && section) {
			event.preventDefault();
			event.stopPropagation();
			onrowmove?.(section, from.doc, doc, moving.after);
			return;
		}
		const refs = refsOfDrop(event.dataTransfer);
		if (!refs.length) return;
		if (canAttach(doc, from?.doc) && (onIt || pinnedIndex === null)) {
			event.preventDefault();
			event.stopPropagation();
			for (const ref of refs) onattachdrop!(doc, ref);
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
		if (attaching === doc.id) attaching = null;
		if (moveAt?.id === doc.id) moveAt = null;
	}
	/** Over the Pinned section's heading or its empty space: the end of the list. */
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

	const DOT: Record<StatusTone, string> = { ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", info: "bg-info", neutral: "bg-fg-muted" };
	const TONE: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-info-text", neutral: "text-fg-muted" };
	/** One row of the sidebar: 8px in from each side, 8px of padding, icon and words 8px apart. */
	const ROW = "mx-2 flex items-center gap-2 rounded-control px-2 text-small no-underline";
	/** The current place is a lichen fill with dark text; the others are stone with a hover. */
	const CURRENT = "bg-accent font-bold text-accent-contrast";
	const OTHER = "text-fg hover:bg-surface-hover";
	const SELECTED = "bg-surface-active text-fg";
	/** A count, note or icon on a row: its own colour on stone, the fill's dark text on the current row. */
	const aside = (current: boolean | undefined, tone = "text-fg-muted") => (current ? "text-accent-contrast" : tone);
</script>

{#if hoverCard}
	{@const card = hoverCard.item.card!}
	<div class="pointer-events-none fixed z-50 flex w-72 flex-col overflow-hidden rounded-control border border-line-strong bg-surface text-small text-fg shadow-overlay" style="left:{hoverCard.x}px;top:{hoverCard.y}px" role="tooltip" data-nav-card={hoverCard.item.id}>
		{#if card.project}
			<ProjectStateCard {...card.project} />
		{:else}
			{#if card.image}<img src={card.image} alt="" class="max-h-40 w-full border-b border-line object-cover object-top" />{/if}
			<div class="flex flex-col gap-1.5 px-3 py-2.5">
				<span class="text-small text-fg-muted" data-nav-card-kind>{card.kind}</span>
				<span class="line-clamp-2 text-body font-semibold">{card.title}</span>
				{#if card.text}<span class="line-clamp-4 whitespace-pre-line text-fg-muted">{card.text}</span>{/if}
				{#if card.facts?.length}
					<dl class="m-0 flex flex-col gap-0.5" data-nav-card-facts>
						{#each card.facts as fact, at (at)}<div class="flex justify-between gap-3"><dt class={["min-w-0 truncate", fact.tone ? "text-fg" : "text-fg-muted"]}>{fact.label}</dt><dd class="m-0 flex-none truncate text-right">{#if fact.tone}<Status variant="plain" tone={fact.tone} label={fact.value} />{:else}{fact.value}{/if}</dd></div>{/each}
					</dl>
				{:else if card.empty}
					<span class="text-fg-muted">{card.empty}</span>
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
	{@const indent = 8 + (doc.depth ?? 0) * 16}
	{@const over = hover?.id === doc.id && canAttach(doc) && attaching === doc.id}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class={[
			"group group/doc relative mx-2 flex items-center rounded-control",
			onitemdrag && (rowdraggable?.(doc) ?? true) && "cursor-grab",
			row,
			over ? "drop-on bg-accent-subtle text-fg" : doc.current ? CURRENT : doc.selected ? SELECTED : OTHER,
			doc.archived && !doc.current && "text-fg-muted",
			doc.related && !over && "outline outline-1 -outline-offset-1 outline-accent",
			pinnedIndex !== null && pinAt === pinnedIndex && "shadow-[0_-2px_0_0_var(--color-focus)]",
			pinnedIndex !== null && pinAt === pinnedIndex + 1 && pinAt === pinnedCount && "shadow-[0_2px_0_0_var(--color-focus)]",
			moveAt?.id === doc.id && (moveAt.after ? "shadow-[0_2px_0_0_var(--color-focus)]" : "shadow-[0_-2px_0_0_var(--color-focus)]"),
			held === doc.id && "relative z-10 scale-[1.02] bg-surface shadow-overlay transition-transform duration-150",
		]}
		oncopy={onitemcopy && ((event) => renamingDoc !== doc.id && document.getSelection()?.isCollapsed !== false && onitemcopy(doc, event, section))}
		ondragover={(event) => overRow(event, doc, pinnedIndex, event.currentTarget, section)}
		ondragleave={(event) => leaveRow(event, doc)}
		ondrop={(event) => dropOnRow(event, doc, pinnedIndex, section)}
		onmouseenter={(event) => doc.card && showCard(doc, event.currentTarget)}
		onmouseleave={hideCard}
		onfocusin={(event) => doc.card && showCard(doc, event.currentTarget)}
		onfocusout={hideCard}
		oncontextmenu={(event) => openAt(event, doc, section)}
		data-drop={over ? "attach" : moveAt?.id === doc.id ? (moveAt.after ? "move-after" : "move-before") : undefined}
		data-nav-doc={doc.id} data-nav-kind={kind} data-current={doc.current ? "" : undefined} data-archived={doc.archived ? "" : undefined} data-untitled={doc.untitled ? "" : undefined} data-tick={kind === "doc" && doc.menu ? (doc.ticked ? "on" : "off") : undefined}
		data-selected={doc.selected ? "" : undefined}
		data-held={held === doc.id ? "" : undefined}
		data-pinned={doc.pinned ? "" : undefined}
		data-related={doc.related ? "" : undefined}
		data-unread={doc.unread === undefined ? undefined : doc.unread ? "true" : "false"}
	>
		{#if renamingDoc === doc.id}
			<!-- svelte-ignore a11y_autofocus -->
			<input
				class="my-0.5 ml-1 mr-1 h-7 min-w-0 flex-1 rounded-control border border-focus bg-surface px-1.5 text-small text-fg"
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
			{#if doc.onfold}
				<button
					type="button"
					class={["grid flex-none place-items-center self-center rounded-control border-none bg-transparent", roomy ? "size-8" : "size-6", doc.current ? "text-accent-contrast hover:bg-accent-hover" : "text-fg-muted hover:bg-surface-active hover:text-fg"]}
					style:margin-left="{Math.max(2, indent - 6)}px"
					aria-expanded={doc.unfolds === "open"}
					aria-label={`${doc.unfolds === "open" ? "Fold" : "Unfold"} the ${doc.foldsWhat ?? "rows"} of ${doc.title}`}
					data-nav-fold={doc.id}
					onclick={(event) => {
						event.stopPropagation();
						doc.onfold?.();
					}}><Icon name={doc.unfolds === "open" ? "chevron-down" : "chevron-right"} size={14} /></button
				>
			{/if}
			<a
				href={doc.href}
				class={["flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-control pr-2 text-small no-underline", over || !doc.current ? "text-fg" : "text-accent-contrast", (canSelect(doc, section) || (onitemhold && doc.menu)) && "select-none [-webkit-touch-callout:none]"]}
				style:padding-left="{doc.onfold ? 2 : indent}px"
				aria-current={doc.current ? "page" : undefined}
				draggable={onitemdrag ? "true" : undefined}
				data-sidebar-nav={kind}
				data-running={doc.running ? "" : undefined}
				onclickcapture={(event) => pickClick(event, doc, section)}
				onclick={(event) => rowClick(event, doc, section)}
				onpointerdown={(event) => pressDown(event, doc, section)}
				onpointermove={pressMove}
				onpointerup={pressEnd}
				onpointercancel={pressEnd}
				ontouchend={(event) => pressed === doc.id && event.preventDefault()}
				oncontextmenu={(event) => holding(doc) && event.preventDefault()}
				ondragstart={onitemdrag && ((event) => (holding(doc) ? event.preventDefault() : (onitemdrag(doc, event, section), (dragged = event.defaultPrevented ? null : { doc, section }))))}
				ondragend={endDrag}
			>
				{#if doc.status}
					<span class={cx("flex flex-none", doc.detail && "self-start pt-2", doc.current && !over && "[&_*]:text-accent-contrast!")} data-nav-status={doc.status.tone}><DragIcon size={16} draggable={!!onitemdrag && (rowdraggable?.(doc) ?? true)}><Status label={doc.status.label} tone={doc.status.tone} variant="icon" spin={doc.status.spin} title={doc.status.title} /></DragIcon></span>
				{:else}
					<span class={cx("flex flex-none", doc.detail && "self-start mt-2", aside(doc.current && !over, "text-fg"))}><DragIcon icon={doc.archived ? "archive" : doc.icon} size={16} draggable={!!onitemdrag && (rowdraggable?.(doc) ?? true)} /></span>
				{/if}
				{#if doc.detail}
					<span class="flex min-w-0 flex-1 flex-col py-1.5">
						<span class={["truncate", doc.unread ? "font-semibold" : "font-medium", doc.untitled && "italic", doc.unread === false && !doc.current && "text-fg-muted"]} title={doc.tip ?? doc.title}>{doc.title}</span>
						<span class={["truncate font-normal", aside(doc.current)]} data-nav-detail>{doc.detail}</span>
					</span>
				{:else}
					<span class={["min-w-0 flex-1 truncate", doc.mono && "font-mono", doc.unread && "font-semibold", (doc.untitled || doc.running) && "italic", (doc.running || doc.unread === false) && (doc.current ? "opacity-70" : "text-fg-muted")]} title={doc.tip ?? doc.title}>{doc.title}</span>
				{/if}
				{#if over}
					<span class="flex flex-none items-center gap-1 text-small font-medium text-fg" data-nav-drop-hint><Icon name="plus" size={14} />Add</span>
				{:else}
					{#if doc.pinned && section !== "pinned"}<Icon name="pin" size={12} class={cx("flex-none", aside(doc.current))} label="Pinned" />{/if}
					{#if doc.mark}<span class="flex flex-none" title={doc.mark.label} data-nav-mark={doc.mark.icon}><Icon name={doc.mark.icon} size={12} class={aside(doc.current, "text-accent-text")} label={doc.mark.label} /></span>{/if}
					{#if doc.selected}<Icon name="check" size={12} class={cx("flex-none", aside(doc.current, "text-accent-text"))} label="Selected" />{/if}
					{#if doc.ticked}<Icon name="check" size={12} class={cx("flex-none", aside(doc.current, "text-accent-text"))} label="Picked whole" />{/if}
					{#if doc.note}<span class={["flex-none text-small", doc.current ? "font-bold" : "font-normal", aside(doc.current, TONE[doc.note.tone ?? "neutral"])]} data-nav-note>{doc.note.label}</span>{/if}
					{#if doc.running && !doc.status}<Spinner size={10} tone={doc.current ? "current" : "accent"} class="flex-none" />{/if}
					{#if doc.count}<span class={["flex-none text-small font-normal", aside(doc.current)]} data-nav-doc-count>{doc.count}</span>{/if}
					{#if doc.branch}<span class={["flex min-w-0 max-w-[45%] flex-none items-center gap-1 text-small font-normal", aside(doc.current)]} title="Read at {doc.branch}" data-nav-branch={doc.branch}><span class="truncate font-mono">{doc.branch}</span></span>{/if}
					{#if doc.mentions}<span class={["flex-none text-small font-semibold", aside(doc.current, "text-info-text")]} title="{doc.mentions} {doc.mentions === 1 ? 'mention' : 'mentions'} of you" data-nav-mentions={doc.mentions}>@{doc.mentions}</span>{/if}
					{#if doc.dot}<span class={["size-2 flex-none rounded-full", DOT[doc.dot]]} aria-hidden="true" data-nav-dot={doc.dot}></span>
					{:else if doc.unread}<span class={["size-2 flex-none rounded-full", doc.current ? "bg-accent-contrast" : "bg-info"]} role="img" aria-label="Unread" data-nav-unread></span>{/if}
					{#if doc.chats}<span class={["flex-none text-small font-normal", aside(doc.current)]} title="{doc.chats} {doc.chats === 1 ? 'chat' : 'chats'}" data-nav-doc-chats>{doc.chats}</span>{/if}
					{#if doc.unfolds && !doc.onfold}<span class={cx("flex flex-none", aside(doc.current))} data-nav-unfolds={doc.unfolds}><Icon name={doc.unfolds === "open" ? "chevron-down" : "chevron-right"} size={14} /></span>{/if}
				{/if}
			</a>
			{#if doc.menu && itemMenu && !over}
				<button
					type="button"
					class={["mr-1 grid flex-none place-items-center rounded-control border-none bg-transparent", roomy ? "size-8" : "size-6", doc.current ? "text-accent-contrast hover:bg-accent-hover" : "text-fg-muted hover:bg-surface-active hover:text-fg", itemOpen?.item.id === doc.id ? "opacity-100" : "absolute right-0 opacity-0 focus-visible:static focus-visible:opacity-100 group-hover/doc:static group-hover/doc:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:opacity-100"]}
					aria-label={`More for ${doc.title}`}
					aria-haspopup="menu"
					aria-expanded={itemOpen?.item.id === doc.id}
					data-tip={`More for ${doc.title}`}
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

{#snippet navLink(link: NavSectionLink)}
	<a href={link.href} class={[ROW, row, "text-fg hover:bg-surface-hover"]} aria-label={link.ariaLabel} data-place-list-link={link.id} data-place-list-link-count={link.count} onclick={(event) => go(event, link.href)}>
		{#if link.icon}<Icon name={link.icon} size={16} class="flex-none" />{/if}
		<span class="flex min-w-0 flex-1">{#if link.tone}<Status variant="plain" tone={link.tone} label={link.label} class="min-w-0 shrink" />{:else}<span class="truncate">{link.label}</span>{/if}</span>
		{#if link.count !== undefined}<span class="flex-none text-fg-muted">{link.count}</span>{/if}
	</a>
{/snippet}

{#snippet kindSection(section: NavKindSection)}
	{@const pinnedHere = pinsOf(section)}
	{@const folds = section.folded !== undefined}
	<!-- A folder lists its archived rows apart, behind "Archived N" (unfolded while one of them is on screen). -->
	{@const live = section.folder ? section.items.filter((item) => !item.archived) : section.items}
	{@const archived = section.folder ? section.items.filter((item) => item.archived) : []}
	{@const archivedShown = archivedOpen.has(section.id) || archived.some((item) => item.current)}
	<section
		id={`${uid}-section-${section.id}`}
		class={["flex flex-none flex-col gap-px", section.folder && !section.group ? "" : "pt-3", pinnedHere && pinAt !== null && "rounded-control bg-accent-subtle"]}
		aria-label={section.label}
		data-sidebar-section={section.id}
		data-nav-kind-section={section.id}
		data-folded={section.folded ? "" : undefined}
		data-drop={pinnedHere && pinAt !== null ? "pin" : undefined}
		ondragover={pinnedHere ? (event) => overPinned(event, section.items.length) : undefined}
		ondragleave={pinnedHere ? (event) => !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null) && (pinAt = null) : undefined}
		ondrop={pinnedHere ? dropPinned : undefined}
	>
		{#if section.group}<h3 class={[ROW, row, "m-0 font-medium text-fg-muted"]} data-nav-group={section.id}>{section.group}</h3>{/if}
		{#if section.headless}
			<!-- Its rows only. -->
		{:else if folds && section.href}
			{@const link = section.href}
			<!-- Its name goes to the page of everything of its kind; the rest of the heading folds it. -->
			<div class={[ROW, row, "group/fold min-w-0 pr-0 hover:bg-surface-hover"]} data-nav-section-head={section.id}>
				<a href={link} class="min-w-0 truncate text-small font-medium text-fg-muted no-underline hover:text-fg hover:underline" data-nav-section-link={section.id} onclick={(event) => go(event, link)}><h3 class="m-0 inline text-small font-medium">{section.label}</h3></a>
				<button
					type="button"
					class={["flex min-w-0 flex-1 items-center justify-end gap-2 self-stretch border-none bg-transparent pr-2 text-small text-fg-muted", !onkindfold && "pointer-events-none"]}
					aria-expanded={!section.folded}
					aria-label={`${section.folded ? "Unfold" : "Fold"} ${section.label}`}
					data-nav-section-fold={section.id}
					onclick={() => onkindfold?.(section.id)}
				>
					{@render sectionAside(section)}
					<span class="flex-none font-normal" data-nav-count>{section.total ?? section.items.length}</span>
					<Icon name={section.folded ? "chevron-right" : "chevron-down"} size={16} class="flex-none" />
				</button>
				{#if section.add}<span class="mr-1 flex flex-none" data-nav-folder-add={section.id}><IconButton label={section.add.label} size={roomy ? 44 : 24} onclick={section.add.onselect}><Icon name="plus" size={14} /></IconButton></span>{/if}
			</div>
		{:else if folds}
			<div class="group/fold flex min-w-0 items-center" data-nav-folder={section.folder ? section.id : undefined} data-open={section.folder && !section.folded ? "" : undefined}>
				<button
					type="button"
					class={[ROW, row, "min-w-0 flex-1 border-none bg-transparent text-left font-medium hover:bg-surface-hover hover:text-fg", section.folder ? "text-fg" : "text-fg-muted", !onkindfold && "pointer-events-none"]}
					aria-expanded={!section.folded}
					data-nav-section-fold={section.id}
					onclick={() => onkindfold?.(section.id)}
				>
					{#if section.folder}<Icon name={section.folded ? "folder" : "folder-open"} size={16} class="flex-none text-fg-muted" />{/if}
					<svelte:element this={section.group || section.folder ? "h4" : "h3"} class="m-0 min-w-0 flex-1 truncate text-small font-medium">{section.label}</svelte:element>
					{@render sectionAside(section)}
					<span class="flex-none font-normal text-fg-muted" data-nav-count>{section.total ?? section.items.length}</span>
					<Icon name={section.folded ? "chevron-right" : "chevron-down"} size={16} class="flex-none text-fg-muted" />
				</button>
				{#if section.add}<span class={["flex flex-none", !section.menu?.length && "mr-1"]} data-nav-folder-add={section.id}><IconButton label={section.add.label} size={roomy ? 44 : 24} onclick={section.add.onselect}><Icon name="plus" size={14} /></IconButton></span>{/if}
				{#if section.menu?.length}<span class="mr-1 flex flex-none" data-nav-folder-menu={section.id}><IconButton label={`More for ${section.label}`} size={roomy ? 44 : 24} active={folderMenu?.section.id === section.id} onclick={(event: MouseEvent) => (folderMenu = folderMenu?.section.id === section.id ? null : { section, anchor: event.currentTarget as HTMLElement })}><Icon name="dots" size={14} /></IconButton></span>{/if}
			</div>
		{:else}
			<h3 class={[ROW, row, "m-0 font-medium text-fg-muted"]}>{section.label}</h3>
		{/if}
		{#if !section.folded}
			{#each live as item, index (item.id)}{@render docRow(item, pinnedHere ? index : null, section.id)}{/each}
			{#if archived.length}
				<button type="button" class={[ROW, row, "border-none bg-transparent text-left text-fg-muted hover:bg-surface-hover"]} style:padding-left="24px" aria-expanded={archivedShown} data-nav-archived={section.id} onclick={() => toggleArchived(section.id)}>
					<Icon name={archivedShown ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
					<span class="min-w-0 flex-1 truncate">Archived</span>
					<span class="flex-none">{archived.length}</span>
				</button>
				{#if archivedShown}{#each archived as item (item.id)}{@render docRow(item, null, section.id)}{/each}{/if}
			{/if}
			{#if !section.items.length && section.empty}
				<span class={[ROW, row, "text-fg-muted"]} data-nav-empty={section.id}>{section.empty}</span>
			{/if}
			{#each section.links ?? [] as link (link.id)}{@render navLink(link)}{/each}
			{#if section.more && "onselect" in section.more}
				{@const toggle = section.more}
				<button type="button" class={[ROW, row, "border-none bg-transparent text-left text-fg hover:bg-surface-hover"]} aria-expanded={toggle.expanded} aria-controls={`${uid}-section-${section.id}`} data-nav-section-more={section.id} data-expanded={toggle.expanded ? "" : undefined} onclick={toggle.onselect}>
					<Icon name={toggle.expanded ? "chevron-up" : "chevron-down"} size={14} class="flex-none text-fg-muted" />
					<span class="min-w-0 flex-1 truncate">{toggle.label}</span>
				</button>
			{:else if section.more}
				{@const link = section.more}
				<a href={link.href} class={[ROW, row, "text-fg hover:bg-surface-hover"]} data-nav-section-more={section.id} onclick={(event) => go(event, link.href)}>{link.label}</a>
			{/if}
		{/if}
	</section>
{/snippet}

{#snippet sectionAside(section: NavKindSection)}
	{#if section.aside}
		{@const aside = section.aside}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<span
			class={["flex min-w-0 flex-none items-center gap-1 font-normal", TONE[aside.tone ?? "neutral"]]}
			data-nav-section-aside={section.id}
			onmouseenter={(event) => aside.card && showCard({ id: `section:${section.id}`, title: aside.card.title, href: "", icon: "layers", card: aside.card }, event.currentTarget)}
			onmouseleave={hideCard}
		>
			{#if aside.spin}<Spinner size={10} tone="accent" class="flex-none" />{/if}
			<span class="truncate">{aside.label}</span>
		</span>
	{/if}
{/snippet}

{#snippet placeInner(place: NavPlace)}
	<Icon name={place.icon} size={16} class="flex-none" />
	<span class="min-w-0 flex-1 truncate">{place.label}</span>
	{#if place.dot}<span class={["size-2 flex-none rounded-full", DOT[place.dot.tone]]} role="img" aria-label={place.dot.label} data-nav-place-dot={place.dot.tone}></span>{/if}
	{#if place.count !== undefined}<span class={["flex-none font-normal", aside(place.current)]} data-nav-count>{place.count}</span>{/if}
	{#if place.keys && !roomy}<kbd class={["flex-none border-none bg-transparent p-0 font-sans text-small font-normal", aside(place.current)]}>{place.keys}</kbd>{/if}
{/snippet}

{#snippet placeRow(place: NavPlace)}
	{@const look = [ROW, row, "border-none text-left", place.current ? CURRENT : ["font-medium", place.menu?.open ? SELECTED : ["bg-transparent", OTHER]]]}
	{@const keys = place.keys ? place.keys.replace("⌘", "Meta+").replace(/^Ctrl /, "Control+") : undefined}
	{#if place.href && !place.onselect}
		<a {...place.data} href={place.href} class={look} aria-current={place.current ? "page" : undefined} aria-keyshortcuts={keys} data-sidebar-nav={place.id} data-current={place.current ? "" : undefined} onclick={(event) => placeClick(event, place)}>{@render placeInner(place)}</a>
	{:else}
		<button {...place.data} type="button" class={look} aria-current={place.current ? "page" : undefined} aria-haspopup={place.menu ? "menu" : undefined} aria-expanded={place.menu ? place.menu.open : undefined} aria-keyshortcuts={keys} data-sidebar-nav={place.id} data-current={place.current ? "" : undefined} onclick={(event) => placeClick(event, place)}>{@render placeInner(place)}</button>
	{/if}
{/snippet}

<div class={["flex min-h-0", variant === "beside" ? "flex-none" : "h-full w-full flex-col"]} data-sidebar="left" data-workspace-nav="open" data-workspace-sidebar="open">
<aside
	aria-label="Workspace"
	class={["sidebar frame-stone box-border flex min-h-0 flex-col bg-bg text-fg", variant === "beside" ? "relative max-w-[calc(100vw-24px)] flex-none overflow-hidden" : "h-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden"]}
	style:width={variant === "beside" ? `${width}px` : undefined}
	data-projects-panel={variant === "beside" ? "open" : "drawer"}
>
	<div class={["flex flex-none items-center gap-1 pl-2", roomy ? "h-12 pr-1" : "h-12 pr-2"]} data-sidebar-head>
		<div class="flex min-w-0 flex-1">{@render switcher()}</div>
		{#if onclose}<span class="flex" data-sidebar-toggle><IconButton label="Close the sidebar" size={44} onclick={onclose}><Icon name="close" size={20} /></IconButton></span>{/if}
	</div>
	{#if search}
		<!-- Looks like a field, opens the command palette. -->
		<button type="button" class={["mx-2 mb-2 flex flex-none items-center gap-2 rounded-control border border-line-strong bg-surface px-2 text-left text-small text-fg-muted transition-colors duration-150 hover:border-fg-muted hover:text-fg", row]} aria-label={search.label} aria-keyshortcuts={search.keys ? search.keys.replace("⌘", "Meta+").replace(/^Ctrl /, "Control+") : undefined} data-sidebar-search data-top-search onclick={search.onselect}>
			<Icon name="search" size={16} class="flex-none" />
			<span class="min-w-0 flex-1 truncate">{search.label}</span>
			{#if search.keys && !roomy}<kbd class="flex-none rounded-control border border-line bg-transparent px-1 font-sans text-small font-normal">{search.keys}</kbd>{/if}
		</button>
	{/if}
	{#if context}{@render context()}{/if}
	{#if onnew}
		<button type="button" class={[ROW, row, "flex-none border border-line-strong bg-transparent font-medium text-fg transition-colors duration-150 hover:bg-surface-hover"]} aria-keyshortcuts="Control+J Meta+J" data-new-project onclick={onnew}>
			<Icon name="plus" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate text-left">New</span>
			{#if newKeys && !roomy}<kbd class="flex-none border-none bg-transparent p-0 font-sans text-small font-normal text-fg-muted">{newKeys}</kbd>{/if}
		</button>
	{/if}
	<nav class="flex flex-none flex-col gap-px pt-2" aria-label="Places" data-sidebar-places>
		{#each places as place (place.id)}{@render placeRow(place)}{/each}
	</nav>
	<!-- Beside the page the list scrolls between the places and the foot; in a drawer everything scrolls as one, the foot too. -->
	<div class={["flex flex-col pb-2", roomy ? "flex-none" : "min-h-0 flex-1 overflow-y-auto overflow-x-hidden"]} data-nav-scroll data-sidebar-list>
		{#each sections as section (section.id)}{@render kindSection(section)}{/each}
		{#if roomy && selecting}<div class="h-40 flex-none" aria-hidden="true"></div>{/if}
	</div>
	{#if selection}{@render selection()}{/if}
	<div class={["flex flex-none flex-col gap-1 border-t border-line py-2", roomy && "mt-auto"]} data-sidebar-foot>
		{@render foot()}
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
</div>

{#if folderMenu?.section.menu?.length}
	<Menu anchor={folderMenu.anchor} placement="bottom-start" label="More for {folderMenu.section.label}" onclose={() => (folderMenu = null)} data={{ "data-nav-folder-menu-open": folderMenu.section.id }}>
		{#each folderMenu.section.menu as entry (entry.id)}
			{#if entry.divider}<MenuDivider />{/if}
			<span class="contents" data-nav-folder-menu-item={entry.id}>
				<MenuItem icon={entry.icon} hint={entry.hint} onselect={() => ((folderMenu = null), entry.onselect())}>{entry.label}</MenuItem>
			</span>
		{/each}
	</Menu>
{/if}

{#if itemOpen && itemMenu}
	{@const { item, anchor, point, section } = itemOpen ?? itemLast.open!}
	{@render itemMenu({ item, anchor, point, onclose: () => (itemOpen = null), rename: onitemrename ? () => (renamingDoc = item.id) : undefined, select: canSelect(item, section) ? () => onitemselect?.(item, "pick", section) : undefined, section })}
{/if}

<style>
	/* Dashed means one thing: you can drop here. The row a dragged item would be added to. */
	.drop-on {
		outline: 2px dashed var(--focus);
		outline-offset: -2px;
	}
	/* In dark the stone and the page are close: the sidebar keeps a stronger edge, and the drop row a filled ground. */
	:global([data-theme="dark"]) .sidebar {
		box-shadow: inset -1px 0 0 var(--line-strong);
	}
	:global([data-theme="dark"]) .drop-on {
		background: var(--surface-active);
	}
	@media (prefers-color-scheme: dark) {
		:global(:root:not([data-theme="light"])) .sidebar {
			box-shadow: inset -1px 0 0 var(--line-strong);
		}
		:global(:root:not([data-theme="light"])) .drop-on {
			background: var(--surface-active);
		}
	}
</style>
