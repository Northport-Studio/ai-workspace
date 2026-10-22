<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { StatusTone } from "../Status.svelte";
	import type { NavItemKind } from "./NavItemMenu.svelte";
	import { refsOfDrop, type WorkRef } from "./composer/work.ts";
	import { dragKinds } from "../dnd/item.ts";
	import { createHoldTracker } from "../dnd/hold.ts";
	import type { ProjectState } from "./ProjectStateCard.svelte";

	/**
	 * A place of the workspace: Home, the chats, Files and Work at the top, then Monitors, Insights, Apps and Feedback,
	 * above the content sections. A place may list rows under it (Work: its open projects).
	 */
	export interface NavPlace {
		id: string;
		label: string;
		icon: IconName;
		href: string;
		current?: boolean;
		/** How many it holds, at the right: 9. */
		count?: number | string;
		/** A few words at the right, with a tone: "1 failing", "2 running". Before the count when both are given. */
		note?: { label: string; tone?: StatusTone };
		/** A panel rather than a page (Files beside the sidebar): the row is a toggle button, `current` while the panel is open. */
		onselect?: () => void;
		/** Rows listed under it, drawn like a section's rows (Work: its open projects). */
		items?: NavDoc[];
		/** The section its rows are selected in, for `onitemselect` and `selecting`. */
		section?: NavKindSection["id"];
		/** Drawn under its rows: what can be done with the rows selected. */
		footer?: Snippet;
	}

	/** A row at the foot: Repositories, People, Settings. A link when it has an address, else a button. */
	export interface NavFootRow {
		id: string;
		label: string;
		icon: IconName;
		href?: string;
		count?: number;
	}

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

	/** A row of a kind section: a doc, a prototype, a project, an investigation (research), a canvas, a pin or a repository. */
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
		/** How many chats it has, at the right. */
		chats?: number;
		/** Still being worked on: a spinner at the right, and its title greyed in italics. */
		running?: boolean;
		/** Shown in a card beside the row while it is hovered. */
		card?: NavCard;
		/** A few words at the right, with a tone: a project's "needs you". */
		note?: { label: string; tone?: StatusTone };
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
		/** Pinned to the sidebar's Pinned section: a pin icon at the right. */
		pinned?: boolean;
		/** A small icon at the right, before the note, saying how it relates to something: a prototype in a project. */
		mark?: { icon: IconName; label: string };
		/** Outlined: it belongs with what is on screen (the project of the prototype shown). */
		related?: boolean;
		/** What it stands for when kind and id do not say (a pinned file or block); a drag carries it. */
		ref?: WorkRef;
	}

	/** A top-level kind of thing in the sidebar: every doc, prototype, project or piece of research of the workspace. */
	export interface NavKindSection {
		id: "docs" | "prototypes" | "projects" | "research" | "canvases" | "pinned" | "repos" | "goals";
		label: string;
		/** Its rows. */
		items: NavDoc[];
		/** Only its header shows. */
		folded?: boolean;
		/** The section's overview page: its heading is a link to it, and the chevron alone folds the list. */
		href?: string;
		/** On screen: the heading is the lichen row. */
		current?: boolean;
		/** "+" beside its label: starts the composer in this kind's mode. */
		onadd?: () => void;
		/** Names the "+" button: "New doc". */
		addLabel?: string;
		/** Drawn under the rows: what can be done with the rows selected in this section. */
		footer?: Snippet;
	}

	/** What a row's ⋯ menu is drawn with (`itemMenu`): the row, the button it hangs from, and the row's own commands. */
	export interface NavItemMenuArgs {
		item: NavDoc;
		anchor: HTMLElement;
		onclose: () => void;
		/** Types a new name in the row; absent without `onitemrename`. */
		rename?: () => void;
		/** Selects the row or takes it out of the selection, as a long press does; absent when it cannot be selected. */
		select?: () => void;
	}

	/**
	 * How a row joins the selection: "toggle" (⌘/Ctrl-click, which takes the open row along), "range" (Shift-click), or
	 * "pick" (a long press, "Select" in its menu, or a tap while picking): that row alone.
	 */
	export type NavSelectHow = "toggle" | "range" | "pick";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";
	import ProjectStateCard from "./ProjectStateCard.svelte";
	import Icon from "../Icon.svelte";
	import Button from "../Button.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		/** Open (the tree), or collapsed to a rail of icons. */
		open: boolean;
		/** `beside` the page; a `drawer` over it (always open, roomier rows). */
		variant?: "beside" | "drawer";
		/** Home, the chats, Files and Work (with its open projects under it), at the top. */
		places: NavPlace[];
		/** Under Home and Files: Monitors, Insights, Apps, Feedback. */
		lower: NavPlace[];
		/** Pinned, Goals, Docs, Prototypes, Research, Repositories and Canvases, each its own expandable section. */
		kinds?: NavKindSection[];
		/** A kind section's header was pressed: fold it or unfold it. */
		onkindfold?: (kind: NavKindSection["id"]) => void;
		/** The "Customize sidebar" button at the head of the lower places was pressed. Omit to leave the button out. */
		oncustomize?: () => void;
		/** At the foot: Repositories, People, Settings. */
		foot?: NavFootRow[];
		/** A foot row without an address was pressed. */
		onfoot?: (id: string) => void;
		/** The last line: "Runner connected", "Runner offline". */
		runner?: { label: string; tone: StatusTone; title?: string } | null;
		/** A row's ⋯ menu, drawn by the host (`NavItemMenu`) while it is open. */
		itemMenu?: Snippet<[NavItemMenuArgs]>;
		/** The name typed in a row after "Rename" in its menu; absent for someone who may not rename. */
		onitemrename?: (item: NavDoc, title: string) => void;
		/** A row is dragged: the host puts what it stands for on the drag. Rows are not draggable without it. */
		onitemdrag?: (item: NavDoc, event: DragEvent) => void;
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
		/** A place or a row was clicked without a modifier key: the host goes there (and closes a drawer). */
		onnavigate: (href: string) => void;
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
		/** "Start work", the primary button above the places: starts the work composer with nothing in its context yet. Left out for viewers. */
		onstartwork?: () => void;
		/** The keys that open the work composer, shown on the button. */
		startWorkKeys?: string;
	}

	let {
		open,
		variant = "beside",
		places,
		lower,
		kinds = [],
		oncustomize,
		onkindfold,
		foot = [],
		onfoot,
		runner = null,
		itemMenu,
		onitemrename,
		onitemdrag,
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
		header,
		ontoggle,
		width = 232,
		resize,
		onstartwork,
		startWorkKeys,
		toggleKeys,
	}: Props = $props();

	const roomy = $derived(variant !== "beside");

	/** Collapsed: the sidebar floats over the page while the expand button, the rail or the floating panel is hovered. */
	let peek = $state(false);
	let peekTimer: ReturnType<typeof setTimeout> | undefined;
	function peekAsk() {
		clearTimeout(peekTimer);
		peekTimer = setTimeout(() => (peek = true), 120);
	}
	function peekStay() {
		if (peek) clearTimeout(peekTimer);
	}
	function peekAway() {
		clearTimeout(peekTimer);
		peekTimer = setTimeout(() => (peek = false), 200);
	}
	$effect(() => {
		if (open) peek = false;
		return () => clearTimeout(peekTimer);
	});
	const row = $derived(roomy ? "min-h-11" : "min-h-8");
	/** The row whose ⋯ menu is open, and the button it hangs from. */
	type ItemOpen = { item: NavDoc; anchor: HTMLElement; section: NavKindSection["id"] | null };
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
	/** Sections whose archived rows are unfolded. */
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
		}
	}

	function rowClick(event: MouseEvent, doc: NavDoc, section: NavKindSection["id"] | null) {
		if (event.defaultPrevented) return;
		if (canSelect(doc, section) && (event.metaKey || event.ctrlKey || event.shiftKey)) {
			event.preventDefault();
			return onitemselect?.(doc, event.shiftKey && !(event.metaKey || event.ctrlKey) ? "range" : "toggle", section);
		}
		go(event, doc.href);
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
	const pinnedCount = $derived(kinds.find((section) => section.id === "pinned")?.items.filter((item) => !item.archived).length ?? 0);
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
	{@const armed = hover?.id === doc.id && hover.armed && !!onattachdrop && (attachable?.(doc) ?? false)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class={["group/doc relative flex items-center rounded-control", row, doc.current ? CURRENT : doc.selected ? SELECTED : OTHER, doc.archived && !doc.current && "text-fg-muted", doc.related && !armed && "outline outline-1 -outline-offset-1 outline-accent", armed && "outline outline-2 -outline-offset-2 outline-focus", pinnedIndex !== null && pinAt === pinnedIndex && "shadow-[0_-2px_0_0_var(--color-focus)]", pinnedIndex !== null && pinAt === pinnedIndex + 1 && pinAt === pinnedCount && "shadow-[0_2px_0_0_var(--color-focus)]"]}
		ondragover={(event) => overRow(event, doc, pinnedIndex, event.currentTarget)}
		ondragleave={(event) => leaveRow(event, doc)}
		ondrop={(event) => dropOnRow(event, doc, pinnedIndex)}
		onmouseenter={(event) => doc.card && showCard(doc, event.currentTarget)}
		onmouseleave={hideCard}
		onfocusin={(event) => doc.card && showCard(doc, event.currentTarget)}
		onfocusout={hideCard}
		data-drop={armed ? "attach" : undefined}
		data-nav-doc={doc.id} data-nav-kind={kind} data-current={doc.current ? "" : undefined} data-archived={doc.archived ? "" : undefined} data-untitled={doc.untitled ? "" : undefined} data-tick={kind === "doc" && doc.menu ? (doc.ticked ? "on" : "off") : undefined}
		data-selected={doc.selected ? "" : undefined}
		data-pinned={doc.pinned ? "" : undefined}
		data-related={doc.related ? "" : undefined}
	>
		{#if renamingDoc === doc.id}
			<!-- svelte-ignore a11y_autofocus -->
			<input
				class={["my-0.5 mr-1 h-7 min-w-0 flex-1 rounded-control border border-focus bg-surface px-1.5 text-small text-fg", roomy ? "ml-[36px]" : "ml-[24px]"]}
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
				class={[LINK, "self-stretch text-small", roomy ? "pl-[36px]" : "pl-[24px]", doc.current ? "text-accent-contrast" : "text-fg", canSelect(doc, section) && "select-none [-webkit-touch-callout:none]"]}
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
				<Icon name={doc.archived ? "archive" : doc.icon} size={14} class={cx("flex-none", aside(doc.current))} />
				<span class={["min-w-0 flex-1 truncate", (doc.untitled || doc.running) && "italic", doc.running && (doc.current ? "opacity-70" : "text-fg-muted")]} title={doc.title}>{doc.title}</span>
				{#if doc.pinned}<Icon name="pin" size={12} class={cx("flex-none", aside(doc.current))} label="Pinned" />{/if}
				{#if doc.mark}<span class="flex flex-none" title={doc.mark.label} data-nav-mark={doc.mark.icon}><Icon name={doc.mark.icon} size={12} class={aside(doc.current, "text-accent-text")} label={doc.mark.label} /></span>{/if}
				{#if armed}<span class={["flex-none text-small font-normal", aside(doc.current, "text-accent-text")]} data-nav-drop-hint>Add to {doc.title}</span>{/if}
				{#if doc.selected}<Icon name="check" size={12} class="flex-none text-accent-text" label="Selected" />{/if}
				{#if doc.ticked}<Icon name="check" size={12} class={cx("flex-none", aside(doc.current, "text-accent-text"))} label="Picked whole" />{/if}
				{#if doc.note}<span class={["flex-none text-small font-normal", aside(doc.current, TONE[doc.note.tone ?? "neutral"])]} data-nav-note>{doc.note.label}</span>{/if}
				{#if doc.running}<Spinner size={10} tone={doc.current ? "current" : "accent"} class="flex-none" />{/if}
				{#if doc.chats}<span class={["flex-none text-small font-normal", aside(doc.current)]} title="{doc.chats} {doc.chats === 1 ? 'chat' : 'chats'}" data-nav-doc-chats>{doc.chats}</span>{/if}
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
{/snippet}

<!-- A kind section: its header folds it (chevron, name, count) with its "+"; then every row of the workspace. -->
{#snippet kindSection(section: NavKindSection)}
	{@const live = section.items.filter((item) => !item.archived)}
	{@const archived = section.items.filter((item) => item.archived)}
	{@const shown = archivedOpen.has(section.id) || archived.some((item) => item.current)}
	{@const pinnedHere = section.id === "pinned"}
	<section
		class={["flex flex-none flex-col gap-px rounded-control", pinnedHere && pinAt !== null && "bg-accent-subtle"]}
		aria-label={section.label}
		data-sidebar-section={section.id}
		data-nav-kind-section={section.id}
		data-folded={section.folded ? "" : undefined}
		data-drop={pinnedHere && pinAt !== null ? "pin" : undefined}
		ondragover={pinnedHere ? (event) => overPinned(event, live.length) : undefined}
		ondragleave={pinnedHere ? (event) => !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null) && (pinAt = null) : undefined}
		ondrop={pinnedHere ? dropPinned : undefined}
	>
		<div class={["flex items-center gap-1 pr-1 pt-2", row]}>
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
						<h2 class="m-0 min-w-0 flex-1 truncate text-small font-semibold">{section.label}</h2>
						<span class="flex-none font-normal" data-nav-count>{live.length}</span>
					</a>
				</div>
			{:else}
				<button
					type="button"
					class={["flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-control border-none bg-transparent pl-0 pr-2 text-left text-small font-semibold text-fg-muted hover:bg-surface-hover hover:text-fg", !onkindfold && "pointer-events-none"]}
					aria-expanded={!section.folded}
					data-nav-section-fold={section.id}
					onclick={() => onkindfold?.(section.id)}
				>
					<span class={["grid flex-none place-items-center", roomy ? "w-8" : "w-5"]}><Icon name={section.folded ? "chevron-right" : "chevron-down"} size={14} /></span>
					<h2 class="m-0 min-w-0 flex-1 truncate text-small font-semibold">{section.label}</h2>
					<span class="flex-none font-normal" data-nav-count>{live.length}</span>
				</button>
			{/if}
			{#if section.onadd}<span class="flex" data-nav-kind-add={section.id}><IconButton label={section.addLabel ?? `New ${section.label}`} size={roomy ? 44 : 28} onclick={section.onadd}><Icon name="plus" size={16} /></IconButton></span>{/if}
		</div>
		{#if !section.folded}
			{#each live as item, index (item.id)}{@render docRow(item, pinnedHere ? index : null, section.id)}{/each}
			{#if archived.length}
				<button type="button" class={["flex items-center gap-2 rounded-control border-none bg-transparent pr-2 text-left text-small text-fg-muted hover:bg-surface-hover", row, roomy ? "pl-[36px]" : "pl-[24px]"]} aria-expanded={shown} data-nav-archived={section.id} onclick={() => toggleArchived(section.id)}>
					<Icon name={shown ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
					<span class="min-w-0 flex-1 truncate">Archived</span>
					<span class="flex-none">{archived.length}</span>
				</button>
				{#if shown}{#each archived as item (item.id)}{@render docRow(item, null, section.id)}{/each}{/if}
			{/if}
			{#if !live.length && !archived.length}
				<span class={["flex items-center text-small text-fg-muted", row, roomy ? "pl-[36px]" : "pl-[24px]"]} data-nav-empty={section.id}>{pinnedHere && onpindrop ? "Drag things here to pin them" : "None yet"}</span>
			{/if}
			{#if section.footer}{@render section.footer()}{/if}
		{/if}
	</section>
{/snippet}

{#snippet placeBody(place: NavPlace)}
	<Icon name={place.icon} size={16} class={cx("flex-none", aside(place.current))} />
	<span class="min-w-0 flex-1 truncate">{place.label}</span>
	{#if place.note}<span class={["min-w-0 truncate text-small font-medium", aside(place.current, TONE[place.note.tone ?? "neutral"])]} data-nav-note>{place.note.label}</span>{/if}
	{#if place.count !== undefined}<span class={["flex-none text-small font-normal", aside(place.current)]} data-nav-count>{place.count}</span>{/if}
{/snippet}

<!-- A place is a link to its page; a panel (Files beside the sidebar) is a toggle button. -->
{#snippet placeRow(place: NavPlace)}
	<div class={["flex items-center rounded-control", place.current ? CURRENT : OTHER]} data-nav-place={place.id}>
		{#if place.onselect}
			<button type="button" class={[LINK, row, "border-none bg-transparent text-left", place.current ? "text-accent-contrast" : "text-fg"]} aria-pressed={!!place.current} data-sidebar-nav={place.id} onclick={place.onselect}>{@render placeBody(place)}</button>
		{:else}
			<a href={place.href} class={[LINK, row, place.current ? "text-accent-contrast" : "text-fg"]} aria-current={place.current ? "page" : undefined} data-sidebar-nav={place.id} onclick={(event) => go(event, place.href)}>{@render placeBody(place)}</a>
		{/if}
	</div>
{/snippet}

{#snippet toggleButton()}
	{#if variant === "beside"}
		<span class="flex" data-sidebar-toggle><IconButton label="Collapse the sidebar" shortcut={toggleKeys} onclick={() => ontoggle(false)}><Icon name="panel-left" size={16} /></IconButton></span>
	{:else}
		<span class="flex" data-sidebar-toggle><IconButton label="Close" size={44} onclick={() => ontoggle(false)}><Icon name="close" size={20} /></IconButton></span>
	{/if}
{/snippet}

{#snippet railLink(place: NavPlace)}
	{@const label = place.note ? `${place.label}, ${place.note.label}` : place.label}
	{@const look = ["relative grid size-10 flex-none place-items-center rounded-control no-underline", place.current ? "bg-accent text-accent-contrast" : "bg-transparent text-fg hover:bg-surface-hover"]}
	{#if place.onselect}
		<button type="button" class={[look, "border-none"]} aria-label={label} data-tip={place.label} aria-pressed={!!place.current} data-sidebar-nav={place.id} onclick={place.onselect}>{@render railBody(place)}</button>
	{:else}
		<a href={place.href} class={look} aria-label={label} data-tip={place.label} aria-current={place.current ? "page" : undefined} data-sidebar-nav={place.id} onclick={(event) => go(event, place.href)}>{@render railBody(place)}</a>
	{/if}
{/snippet}

{#snippet railBody(place: NavPlace)}
	<Icon name={place.icon} size={20} />
	{#if place.note && place.note.tone !== "neutral"}<span class={["absolute right-1.5 top-1.5 size-2 rounded-full", place.note.tone === "danger" ? "bg-danger" : "bg-warn"]} aria-hidden="true"></span>{/if}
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

{#snippet heading(label: string, count: number | undefined)}
	<div class="flex min-h-8 items-center gap-1 pl-2 pr-1 pt-3">
		<h2 class="m-0 flex min-w-0 flex-1 items-baseline gap-2 text-small font-semibold text-fg-muted">{label}{#if count !== undefined}<span class="font-normal" data-nav-count>{count}</span>{/if}</h2>
	</div>
{/snippet}

{#snippet panel(floating: boolean)}
<aside
	aria-label="Workspace"
	class={["frame-stone box-border flex min-h-0 flex-none flex-col overflow-hidden bg-surface", floating && "h-full shadow-overlay", variant === "beside" ? "relative max-w-[calc(100vw-24px)]" : "h-full w-full"]}
	style:width={variant === "beside" ? `${width}px` : undefined}
	data-sidebar="left"
	data-projects-panel={floating ? "peek" : variant === "beside" ? "open" : "drawer"}
	data-workspace-nav={floating ? "peek" : "open"}
>
	{#if header}
		<div class="flex flex-none items-center gap-1 border-b border-line py-2 pl-2 pr-1" data-sidebar-header>
			<div class="min-w-0 flex-1">{@render header()}</div>
			{#if variant !== "beside"}{@render toggleButton()}{/if}
		</div>
	{/if}
	<div class="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden p-2" data-nav-scroll>
		{#if onstartwork}
			<div class="mb-2 flex flex-none" data-sidebar-start-work>
				<Button variant="primary" size={variant === "drawer" ? "lg" : "md"} full onclick={onstartwork}>
					<Icon name="plus" size={14} />Start work{#if startWorkKeys}<span class="ml-auto text-small font-normal opacity-80">{startWorkKeys}</span>{/if}
				</Button>
			</div>
		{/if}
		<nav aria-label="Places" class="flex flex-none flex-col gap-0.5" data-sidebar-section="nav">
			{#each places as place, index (place.id)}
				<div class="flex items-center gap-1">
					<div class="min-w-0 flex-1">{@render placeRow(place)}</div>
					<!-- The sidebar's toggle stays on the Home row whatever is open; a drawer's close is in its header. -->
					{#if index === 0 && (variant === "beside" || !header)}{@render toggleButton()}{/if}
				</div>
				{#if place.items?.length}
					<div class="flex flex-col gap-0.5" data-nav-place-items={place.id}>
						{#each place.items as item (item.id)}{@render docRow(item, null, place.section ?? null)}{/each}
					</div>
				{/if}
				{#if place.footer}{@render place.footer()}{/if}
			{/each}
		</nav>

		<nav class="mt-2 flex flex-none flex-col gap-0.5" aria-label="Monitors and apps" data-sidebar-section="lower">
			{#each lower as place (place.id)}{@render placeRow(place)}{/each}
		</nav>
		{#if oncustomize}
			<div class="mt-1 flex flex-none justify-end" data-sidebar-customize>
				<IconButton label="Customize sidebar" size={variant === "drawer" ? 44 : 24} onclick={oncustomize}><Icon name="sliders" size={14} /></IconButton>
			</div>
		{/if}

		{#each kinds as section (section.id)}{@render kindSection(section)}{/each}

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
{/snippet}

{#if !open && variant === "beside"}
	<!-- Collapsed: a rail. Home and Files, the lower places, and the foot. -->
	<!-- Hovering the expand button floats the full sidebar over the page for as long as the pointer is on the button, the rail or the panel. -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="relative flex min-h-0 flex-none" onpointerleave={peekAway} onpointerenter={peekStay} data-sidebar-peek-host>
	<nav aria-label="Workspace" class="frame-stone flex w-14 flex-none flex-col items-center gap-1 overflow-y-auto bg-surface py-2" data-sidebar="left" data-projects-panel="rail" data-workspace-nav="rail">
		<span class="flex" onpointerenter={peekAsk} data-sidebar-peek-trigger><IconButton label="Show the sidebar" shortcut={toggleKeys} onclick={() => { peek = false; ontoggle(true); }}><Icon name="panel-left" size={20} /></IconButton></span>
		<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
		{#each places as place (place.id)}{@render railLink(place)}{/each}
		<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
		{#each lower as place (place.id)}{@render railLink(place)}{/each}
		<span class="min-h-2 flex-1"></span>
		{@render footRail()}
		{#if runner}
			<span class="grid size-10 flex-none place-items-center" role="status" aria-label={runner.label} data-tip={runner.label} data-nav-runner={runner.tone}><span class={["size-2 rounded-full", runner.tone === "ok" ? "bg-ok" : runner.tone === "danger" ? "bg-danger" : "bg-warn"]} aria-hidden="true"></span></span>
		{/if}
	</nav>
	{#if peek}
		<div class="absolute inset-y-0 left-0 z-40 flex" style:width={`${width}px`} data-sidebar-peek>{@render panel(true)}</div>
	{/if}
	</div>
{:else}
	{@render panel(false)}
{/if}

{#if itemOpen && itemMenu}
	{@const { item, anchor, section } = itemOpen ?? itemLast.open!}
	{@render itemMenu({ item, anchor, onclose: () => (itemOpen = null), rename: onitemrename ? () => (renamingDoc = item.id) : undefined, select: canSelect(item, section) ? () => onitemselect?.(item, "pick", section) : undefined })}
{/if}

