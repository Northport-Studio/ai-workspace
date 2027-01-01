<script lang="ts" module>
	export type { NavCard, NavDoc, NavItemMenuArgs, NavKindSection, NavPlace, NavSectionLink, NavSelectHow } from "./sidebar/nav-types.ts";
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
	import { untrack } from "svelte";
	import type { MenuPoint } from "../controls/context-menu.ts";
	import { refsOfDrop } from "./composer/work.ts";
	import { dragKinds } from "../dnd/item.ts";
	import { createHoldTracker } from "../dnd/hold.ts";
	import DragIcon from "../resource/DragIcon.svelte";
	import type { NavDoc, NavKindSection, NavPlace, NavSectionLink, SidebarProps } from "./sidebar/nav-types.ts";
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";
	import Dot from "../Dot.svelte";
	import Status from "../Status.svelte";
	import { TONE_TEXT as TONE } from "../tone.ts";
	import ProjectStateCard from "./ProjectStateCard.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import { contextMenuAt } from "../controls/context-menu.ts";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	let {
		variant = "beside",
		switcher,
		context,
		onnew,
		newKeys,
		places,
		sections,
		after,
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
	}: SidebarProps = $props();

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

	function placeMenu(event: MouseEvent, place: NavPlace) {
		if (!place.oncontextmenu) return;
		const at = contextMenuAt(event);
		if (at) place.oncontextmenu(event.currentTarget as HTMLElement, at.point);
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

	/** One row of the sidebar: 8px in from each side, 8px of padding, icon and words 8px apart. */
	const ROW = "mx-2 flex items-center gap-2 rounded-(--r-2) px-2 text-(length:--text-sm)/(--lh) no-underline";
	/** The current place is a lichen fill with dark text; the others are stone with a hover. */
	const CURRENT = "bg-accent font-bold text-accent-contrast";
	const OTHER = "text-fg hover:bg-(--hover)";
	const SELECTED = "bg-(--press) text-fg";
	/** A count, note or icon on a row: its own colour on stone, the fill's dark text on the current row. */
	const aside = (current: boolean | undefined, tone = "text-(--text-2)") => (current ? "text-accent-contrast" : tone);
</script>

{#if hoverCard}
	{@const card = hoverCard.item.card!}
	<div class="pointer-events-none fixed z-50 flex w-72 flex-col overflow-hidden rounded-(--r-2) border border-line-strong bg-(--panel) text-(length:--text-sm)/(--lh) text-fg shadow-overlay" style="left:{hoverCard.x}px;top:{hoverCard.y}px" role="tooltip" data-nav-card={hoverCard.item.id}>
		{#if card.project}
			<ProjectStateCard {...card.project} />
		{:else}
			{#if card.image}<img src={card.image} alt="" class="max-h-40 w-full border-b border-line object-cover object-top" />{/if}
			<div class="flex flex-col gap-1.5 px-3 py-2.5">
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-nav-card-kind>{card.kind}</span>
				<span class="line-clamp-2 text-(length:--text-md)/(--lh) font-semibold">{card.title}</span>
				{#if card.text}<span class="line-clamp-4 whitespace-pre-line text-(--text-2)">{card.text}</span>{/if}
				{#if card.facts?.length}
					<dl class="m-0 flex flex-col gap-0.5">
						{#each card.facts as fact (fact.label)}<div class="flex justify-between gap-3"><dt class="text-(--text-2)">{fact.label}</dt><dd class="m-0 truncate text-right">{fact.value}</dd></div>{/each}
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
	{@const indent = 8 + (doc.depth ?? 0) * 16}
	{@const over = hover?.id === doc.id && canAttach(doc) && attaching === doc.id}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class={[
			"group group/doc relative mx-2 flex items-center rounded-(--r-2)",
			onitemdrag && (rowdraggable?.(doc) ?? true) && "cursor-grab",
			row,
			over ? "drop-on bg-accent-subtle text-fg" : doc.current ? CURRENT : doc.selected ? SELECTED : OTHER,
			doc.archived && !doc.current && "text-(--text-2)",
			doc.related && !over && "outline outline-1 -outline-offset-1 outline-accent",
			pinnedIndex !== null && pinAt === pinnedIndex && "shadow-[0_-2px_0_0_var(--accent)]",
			pinnedIndex !== null && pinAt === pinnedIndex + 1 && pinAt === pinnedCount && "shadow-[0_2px_0_0_var(--accent)]",
			moveAt?.id === doc.id && (moveAt.after ? "shadow-[0_2px_0_0_var(--accent)]" : "shadow-[0_-2px_0_0_var(--accent)]"),
			held === doc.id && "relative z-10 scale-[1.02] bg-(--panel) shadow-overlay transition-transform duration-150",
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
				class="my-0.5 ml-1 mr-1 h-7 min-w-0 flex-1 rounded-(--r-2) border border-accent bg-(--panel) px-1.5 text-(length:--text-sm)/(--lh) text-fg"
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
					class={["grid flex-none place-items-center self-center rounded-(--r-2) border-none bg-transparent", roomy ? "size-8" : "size-6", doc.current ? "text-accent-contrast hover:bg-accent-hover" : "text-(--text-2) hover:bg-(--press) hover:text-fg"]}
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
				class={["flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-(--r-2) pr-2 text-(length:--text-sm)/(--lh) no-underline", over || !doc.current ? "text-fg" : "text-accent-contrast", (canSelect(doc, section) || (onitemhold && doc.menu)) && "select-none [-webkit-touch-callout:none]"]}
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
						<span class={["truncate", doc.unread ? "font-semibold" : "font-medium", doc.untitled && "italic", doc.unread === false && !doc.current && "text-(--text-2)"]} title={doc.tip ?? doc.title}>{doc.title}</span>
						<span class={["truncate font-normal", aside(doc.current)]} data-nav-detail>{doc.detail}</span>
					</span>
				{:else}
					<span class={["min-w-0 flex-1 truncate", doc.mono && "font-mono", doc.unread && "font-semibold", (doc.untitled || doc.running) && "italic", (doc.running || doc.unread === false) && (doc.current ? "opacity-70" : "text-(--text-2)")]} title={doc.tip ?? doc.title}>{doc.title}</span>
				{/if}
				{#if over}
					<span class="flex flex-none items-center gap-1 text-(length:--text-sm)/(--lh) font-medium text-fg" data-nav-drop-hint><Icon name="plus" size={14} />Add</span>
				{:else}
					{#if doc.pinned && section !== "pinned"}<Icon name="pin" size={12} class={cx("flex-none", aside(doc.current))} label="Pinned" />{/if}
					{#if doc.mark}<span class="flex flex-none" title={doc.mark.label} data-nav-mark={doc.mark.icon}><Icon name={doc.mark.icon} size={12} class={aside(doc.current, "text-accent-text")} label={doc.mark.label} /></span>{/if}
					{#if doc.selected}<Icon name="check" size={12} class={cx("flex-none", aside(doc.current, "text-accent-text"))} label="Selected" />{/if}
					{#if doc.ticked}<Icon name="check" size={12} class={cx("flex-none", aside(doc.current, "text-accent-text"))} label="Picked whole" />{/if}
					{#if doc.note}<span class={["flex-none text-(length:--text-sm)/(--lh)", doc.current ? "font-bold" : "font-normal", aside(doc.current, TONE[doc.note.tone ?? "neutral"])]} data-nav-note>{doc.note.label}</span>{/if}
					{#if doc.running && !doc.status}<Spinner size={10} tone={doc.current ? "current" : "accent"} class="flex-none" />{/if}
					{#if doc.count}<span class={["flex-none text-(length:--text-sm)/(--lh) font-normal", aside(doc.current)]} data-nav-doc-count>{doc.count}</span>{/if}
					{#if doc.branch}<span class={["flex min-w-0 max-w-[45%] flex-none items-center gap-1 text-(length:--text-sm)/(--lh) font-normal", aside(doc.current)]} title="Read at {doc.branch}" data-nav-branch={doc.branch}><span class="truncate font-mono">{doc.branch}</span></span>{/if}
					{#if doc.mentions}<span class={["flex-none text-(length:--text-sm)/(--lh) font-semibold", aside(doc.current, "text-info-text")]} title="{doc.mentions} {doc.mentions === 1 ? 'mention' : 'mentions'} of you" data-nav-mentions={doc.mentions}>@{doc.mentions}</span>{/if}
					{#if doc.dot}<Dot tone={doc.dot} data-nav-dot={doc.dot} />
					{:else if doc.unread}<span class={["size-2 flex-none rounded-full", doc.current ? "bg-accent-contrast" : "bg-info"]} role="img" aria-label="Unread" data-nav-unread></span>{/if}
					{#if doc.chats}<span class={["flex-none text-(length:--text-sm)/(--lh) font-normal", aside(doc.current)]} title="{doc.chats} {doc.chats === 1 ? 'chat' : 'chats'}" data-nav-doc-chats>{doc.chats}</span>{/if}
					{#if doc.unfolds && !doc.onfold}<span class={cx("flex flex-none", aside(doc.current))} data-nav-unfolds={doc.unfolds}><Icon name={doc.unfolds === "open" ? "chevron-down" : "chevron-right"} size={14} /></span>{/if}
				{/if}
			</a>
			{#if doc.menu && itemMenu && !over}
				<button
					type="button"
					class={["mr-1 grid flex-none place-items-center rounded-(--r-2) border-none bg-transparent", roomy ? "size-8" : "size-6", doc.current ? "text-accent-contrast hover:bg-accent-hover" : "text-(--text-2) hover:bg-(--press) hover:text-fg", itemOpen?.item.id === doc.id ? "opacity-100" : "absolute right-0 opacity-0 focus-visible:static focus-visible:opacity-100 group-hover/doc:static group-hover/doc:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:opacity-100"]}
					aria-label={`More for ${doc.title}`}
					aria-haspopup="menu"
					aria-expanded={itemOpen?.item.id === doc.id}
					data-tip={`More for ${doc.title}`}
					data-doc-menu={doc.id}
					onclick={(event) => (itemOpen = itemOpen?.item.id === doc.id ? null : { item: doc, anchor: event.currentTarget, section })}
				>
					<Icon name="ellipsis" size={14} />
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
	<a href={link.href} class={[ROW, row, "text-fg hover:bg-(--hover)"]} aria-label={link.ariaLabel} data-place-list-link={link.id} data-place-list-link-count={link.count} onclick={(event) => go(event, link.href)}>
		{#if link.icon}<Icon name={link.icon} size={16} class="flex-none" />{/if}
		<span class="flex min-w-0 flex-1">{#if link.tone}<Status variant="plain" tone={link.tone} label={link.label} class="min-w-0 shrink" />{:else}<span class="truncate">{link.label}</span>{/if}</span>
		{#if link.count !== undefined}<span class="flex-none text-(--text-2)">{link.count}</span>{/if}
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
		class={["flex flex-none flex-col gap-px", section.folder && !section.group ? "" : "pt-3", pinnedHere && pinAt !== null && "rounded-(--r-2) bg-accent-subtle"]}
		aria-label={section.label}
		data-sidebar-section={section.id}
		data-nav-kind-section={section.id}
		data-folded={section.folded ? "" : undefined}
		data-drop={pinnedHere && pinAt !== null ? "pin" : undefined}
		ondragover={pinnedHere ? (event) => overPinned(event, section.items.length) : undefined}
		ondragleave={pinnedHere ? (event) => !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null) && (pinAt = null) : undefined}
		ondrop={pinnedHere ? dropPinned : undefined}
	>
		{#if section.group}<h3 class={[ROW, row, "m-0 font-medium text-(--text-2)"]} data-nav-group={section.id}>{section.group}</h3>{/if}
		{#if section.headless}
			<!-- Its rows only. -->
		{:else if section.href}
			{@const href = section.href}
			<!-- The heading goes to its page (Projects → the projects list); the chevron beside it folds. -->
			<div class="group/fold flex min-w-0 items-center">
				<a {href} class={[ROW, row, "min-w-0 flex-1 font-medium text-(--text-2) no-underline hover:bg-(--hover) hover:text-fg"]} data-nav-section-link={section.id} onclick={(event) => go(event, href)}>
					<h3 class="m-0 min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium">{section.label}</h3>
					<span class="flex-none font-normal text-(--text-2)" data-nav-count>{section.total ?? section.items.length}</span>
				</a>
				{#if folds}<span class="mr-1 flex flex-none"><IconButton label={section.folded ? `Show ${section.label}` : `Fold ${section.label}`} size={roomy ? 44 : 24} toggle active={!section.folded} data-nav-section-fold={section.id} onclick={() => onkindfold?.(section.id)}><Icon name={section.folded ? "chevron-right" : "chevron-down"} size={14} /></IconButton></span>{/if}
			</div>
		{:else if folds && !section.folder}
			<!-- Laid out as Projects' heading: the label and count, then the chevron apart on the right (Recents). -->
			<div class="group/fold flex min-w-0 items-center">
				<button
					type="button"
					class={[ROW, row, "min-w-0 flex-1 border-none bg-transparent text-left font-medium text-(--text-2) hover:bg-(--hover) hover:text-fg", !onkindfold && "pointer-events-none"]}
					aria-expanded={!section.folded}
					data-nav-section-fold={section.id}
					onclick={() => onkindfold?.(section.id)}
				>
					<svelte:element this={section.group ? "h4" : "h3"} class="m-0 min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium">{section.label}</svelte:element>
					<span class="flex-none font-normal text-(--text-2)" data-nav-count>{section.total ?? section.items.length}</span>
				</button>
				{@render headActions(section)}
				<span class="mr-1 flex flex-none"><IconButton label={section.folded ? `Show ${section.label}` : `Fold ${section.label}`} size={roomy ? 44 : 24} toggle active={!section.folded} data-nav-section-fold={section.id} onclick={() => onkindfold?.(section.id)}><Icon name={section.folded ? "chevron-right" : "chevron-down"} size={14} /></IconButton></span>
			</div>
		{:else if folds}
			<div class="group/fold flex min-w-0 items-center" data-nav-folder={section.folder ? section.id : undefined} data-open={section.folder && !section.folded ? "" : undefined}>
				<button
					type="button"
					class={[ROW, row, "min-w-0 flex-1 border-none bg-transparent text-left font-medium hover:bg-(--hover) hover:text-fg", section.folder ? "text-fg" : "text-(--text-2)", !onkindfold && "pointer-events-none"]}
					aria-expanded={!section.folded}
					data-nav-section-fold={section.id}
					onclick={() => onkindfold?.(section.id)}
				>
					{#if section.folder}<Icon name={section.folded ? "folder" : "folder-open"} size={16} class="flex-none text-(--text-2)" />{/if}
					<svelte:element this={section.group || section.folder ? "h4" : "h3"} class="m-0 min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium">{section.label}</svelte:element>
					<span class="flex-none font-normal text-(--text-2)" data-nav-count>{section.total ?? section.items.length}</span>
					<Icon name={section.folded ? "chevron-right" : "chevron-down"} size={16} class="flex-none text-(--text-2)" />
				</button>
				{@render headActions(section)}
			</div>
		{:else if section.add || section.menu?.length}
			<!-- A heading that does not fold but makes something: Messages' "+" starts a conversation, as a folder's "+" adds to it. -->
			<div class="group/fold flex min-w-0 items-center" data-nav-section-head={section.id}>
				<h3 class={[ROW, row, "m-0 min-w-0 flex-1 font-medium text-(--text-2)"]}><span class="min-w-0 flex-1 truncate">{section.label}</span></h3>
				{@render headActions(section)}
			</div>
		{:else}
			<h3 class={[ROW, row, "m-0 font-medium text-(--text-2)"]}>{section.label}</h3>
		{/if}
		{#if !section.folded && section.body}
			<div class="min-w-0 px-2" data-nav-section-body={section.id}>{@render section.body(section.id)}</div>
		{:else if !section.folded}
			{#each live as item, index (item.id)}{@render docRow(item, pinnedHere ? index : null, section.id)}{/each}
			{#if archived.length}
				<button type="button" class={[ROW, row, "border-none bg-transparent text-left text-(--text-2) hover:bg-(--hover)"]} style:padding-left="24px" aria-expanded={archivedShown} data-nav-archived={section.id} onclick={() => toggleArchived(section.id)}>
					<Icon name={archivedShown ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
					<span class="min-w-0 flex-1 truncate">Archived</span>
					<span class="flex-none">{archived.length}</span>
				</button>
				{#if archivedShown}{#each archived as item (item.id)}{@render docRow(item, null, section.id)}{/each}{/if}
			{/if}
			{#if !section.items.length && section.empty}
				<span class={[ROW, row, "text-(--text-2)"]} data-nav-empty={section.id}>{section.empty}</span>
			{/if}
			{#each section.links ?? [] as link (link.id)}{@render navLink(link)}{/each}
			{#if section.more && "onselect" in section.more}
				{@const toggle = section.more}
				<button type="button" class={[ROW, row, "border-none bg-transparent text-left text-fg hover:bg-(--hover)"]} aria-expanded={toggle.expanded} aria-controls={`${uid}-section-${section.id}`} data-nav-section-more={section.id} data-expanded={toggle.expanded ? "" : undefined} onclick={toggle.onselect}>
					<Icon name={toggle.expanded ? "chevron-up" : "chevron-down"} size={14} class="flex-none text-(--text-2)" />
					<span class="min-w-0 flex-1 truncate">{toggle.label}</span>
				</button>
			{:else if section.more}
				{@const link = section.more}
				<a href={link.href} class={[ROW, row, "text-fg hover:bg-(--hover)"]} data-nav-section-more={section.id} onclick={(event) => go(event, link.href)}>{link.label}</a>
			{/if}
		{/if}
	</section>
{/snippet}

{#snippet headActions(section: NavKindSection)}
	{#if section.add}<span class={["flex flex-none", !section.menu?.length && "mr-1"]} data-nav-folder-add={section.id}><IconButton label={section.add.label} size={roomy ? 44 : 24} onclick={section.add.onselect}><Icon name="plus" size={14} /></IconButton></span>{/if}
	{#if section.menu?.length}<span class="mr-1 flex flex-none" data-nav-folder-menu={section.id}><IconButton label={`More for ${section.label}`} size={roomy ? 44 : 24} active={folderMenu?.section.id === section.id} onclick={(event: MouseEvent) => (folderMenu = folderMenu?.section.id === section.id ? null : { section, anchor: event.currentTarget as HTMLElement })}><Icon name="ellipsis" size={14} /></IconButton></span>{/if}
{/snippet}

{#snippet placeInner(place: NavPlace)}
	<Icon name={place.icon} size={16} class="flex-none" />
	<span class="min-w-0 flex-1 truncate">{place.label}</span>
	{#if place.dot}<Dot tone={place.dot.tone} label={place.dot.label} data-nav-place-dot={place.dot.tone} />{/if}
	{#if place.count !== undefined}<span class={["flex-none font-normal", aside(place.current)]} data-nav-count>{place.count}</span>{/if}
	{#if place.keys && !roomy}<kbd class={["flex-none border-none bg-transparent p-0 font-sans text-(length:--text-sm)/(--lh) font-normal", aside(place.current)]}>{place.keys}</kbd>{/if}
{/snippet}

{#snippet placeRow(place: NavPlace)}
	{@const look = [ROW, row, "border-none text-left", place.current ? CURRENT : ["font-medium", place.menu?.open ? SELECTED : ["bg-transparent", OTHER]]]}
	{@const keys = place.keys ? place.keys.replace("⌘", "Meta+").replace(/^Ctrl /, "Control+") : undefined}
	{#if place.href && !place.onselect}
		<a {...place.data} href={place.href} class={look} aria-current={place.current ? "page" : undefined} aria-keyshortcuts={keys} data-sidebar-nav={place.id} data-current={place.current ? "" : undefined} onclick={(event) => placeClick(event, place)} oncontextmenu={(event) => placeMenu(event, place)} onpointerenter={(event) => place.onhover?.(event.currentTarget)} onpointerleave={() => place.onhover?.(null)} onfocus={(event) => place.onhover?.(event.currentTarget)} onblur={() => place.onhover?.(null)}>{@render placeInner(place)}</a>
	{:else}
		<button {...place.data} type="button" class={look} aria-current={place.current ? "page" : undefined} aria-haspopup={place.menu ? "menu" : undefined} aria-expanded={place.menu ? place.menu.open : undefined} aria-keyshortcuts={keys} data-sidebar-nav={place.id} data-current={place.current ? "" : undefined} onclick={(event) => placeClick(event, place)} oncontextmenu={(event) => placeMenu(event, place)}>{@render placeInner(place)}</button>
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
		{#if onclose}<span class="flex" data-sidebar-toggle><IconButton label="Close the sidebar" size={44} onclick={onclose}><Icon name="x" size={20} /></IconButton></span>{/if}
	</div>
	{#if context}{@render context()}{/if}
	{#if onnew}
		<button type="button" class={[ROW, row, "flex-none border border-line-strong bg-transparent font-medium text-fg transition-colors duration-150 hover:bg-(--hover)"]} aria-keyshortcuts="Control+J Meta+J" data-new-project onclick={onnew}>
			<Icon name="plus" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate text-left">New</span>
			{#if newKeys && !roomy}<kbd class="flex-none border-none bg-transparent p-0 font-sans text-(length:--text-sm)/(--lh) font-normal text-(--text-2)">{newKeys}</kbd>{/if}
		</button>
	{/if}
	<nav class="flex flex-none flex-col gap-px pt-2" aria-label="Places" data-sidebar-places>
		{#each places as place (place.id)}{@render placeRow(place)}{/each}
	</nav>
	<!-- Beside the page the list scrolls between the places and the foot; in a drawer everything scrolls as one, the foot too. -->
	<div class={["flex flex-col pb-2", roomy ? "flex-none" : "min-h-0 flex-1 overflow-y-auto overflow-x-hidden"]} data-nav-scroll data-sidebar-list>
		{#each sections as section (section.id)}{@render kindSection(section)}{/each}
		{#if after}<div class="flex flex-col gap-2 px-3 pt-2" data-sidebar-after>{@render after()}</div>{/if}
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
		outline: 2px dashed var(--accent);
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
