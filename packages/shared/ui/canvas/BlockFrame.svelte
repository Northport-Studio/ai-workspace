<script lang="ts" module>
	export type ResizeCorner = "nw" | "ne" | "sw" | "se";
	export type ResizeEdge = "n" | "e" | "s" | "w";
	/** A corner grip or an edge of the frame. */
	export type ResizeGrip = ResizeCorner | ResizeEdge;

	/**
	 * Zoomed out below this, a block shows its title instead of its content. Low enough that the 50% step still shows
	 * what blocks say; only the farthest zoom (25%) turns them into titles.
	 */
	export const FAR_ZOOM = 0.35;

	/** `accent` is the neutral usage tag (`In 1 project`); the others are statuses, with their word and icon. */
	const BADGE_TONES = {
		accent: "border border-line bg-surface text-fg-muted",
		amber: "bg-warn-bg text-warn-text",
		red: "bg-danger-bg text-danger-text",
		green: "bg-ok-bg text-ok-text",
	} as const;
	const BADGE_ICONS = { accent: undefined, amber: "alert", red: "x-circle", green: "check-circle" } as const;
	const BADGE = "absolute right-3 -top-3 inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-small font-medium";
	/** A long badge (a project's title in `Done in "…"`) stops short of the frame's left corner and ends in an ellipsis. */
	const BADGE_FIT = "max-w-[calc(100%-24px)] overflow-hidden text-ellipsis";

	const CORNERS: { id: ResizeCorner; label: string; pos: string }[] = [
		{ id: "nw", label: "top left", pos: "-left-[5px] -top-[5px] cursor-nwse-resize" },
		{ id: "ne", label: "top right", pos: "-right-[5px] -top-[5px] cursor-nesw-resize" },
		{ id: "sw", label: "bottom left", pos: "-left-[5px] -bottom-[5px] cursor-nesw-resize" },
		{ id: "se", label: "bottom right", pos: "-right-[5px] -bottom-[5px] cursor-nwse-resize" },
	];

	/** Strips along the edges, between the corner grips. They straddle the border, so most of each is outside the block. */
	const EDGES: { id: ResizeEdge; label: string; pos: string }[] = [
		{ id: "n", label: "top", pos: "inset-x-[10px] -top-[5px] h-[8px] cursor-ns-resize" },
		{ id: "s", label: "bottom", pos: "inset-x-[10px] -bottom-[5px] h-[8px] cursor-ns-resize" },
		{ id: "w", label: "left", pos: "inset-y-[10px] -left-[5px] w-[8px] cursor-ew-resize" },
		{ id: "e", label: "right", pos: "inset-y-[10px] -right-[5px] w-[8px] cursor-ew-resize" },
	];
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Block id; written to `data-bid` so the canvas engine can hit-test. */
		id: string;
		/** Block type, written to `data-kind`. */
		kind?: string;
		x: number;
		y: number;
		width: number;
		/** Fixed height in px; when omitted the content decides. The content fills a fixed height (`h-full`). */
		height?: number;
		/**
		 * The most a block that sizes to its content may take (px). Content past it is cut, faded, and a button at the
		 * bottom edge offers the rest. Ignored when `height` is set: a block made taller by hand stays as it was set.
		 */
		maxHeight?: number;
		/** What the button that shows the rest says, e.g. `Show all 64 lines`. */
		moreLabel?: string;
		/** The button was pressed; `full` is the height the whole content asks for. */
		onshowall?: (full: number) => void;
		/** Stacking order: groups use 1, blocks 3. */
		z?: number;
		selected: boolean;
		/** A tag at the top-right corner, e.g. `In 2 projects`. */
		badge?: string;
		/** `accent` (the default) is a neutral tag; `amber` marks a block changed only in a container (`Local edit`); `red` one whose file has a conflict (`Conflict`); `green` one whose projects are done (`Done in "…"`). */
		badgeTone?: "accent" | "amber" | "red" | "green";
		/** The badge was pressed: it is then a button (the projects that link the block hang from it). */
		onbadge?: (anchor: HTMLElement) => void;
		/** What the badge button does, for its tooltip and for assistive tech. */
		badgeLabel?: string;
		/** Pinned: always part of the agent's context. A ring goes around the frame, selected or not, and a "Pinned" tag sits on the top-left corner. */
		pinned?: boolean;
		/**
		 * Who made the block, in that person's cursor and avatar colour (a CSS colour, see `personColor`): a dot on the
		 * bottom-left corner, which becomes their name and an outline at the frame's edge when hovered or selected.
		 */
		owner?: { name: string; color: string };
		/** A drag is hovering this block and dropping would act on it. */
		dropTarget?: boolean;
		/** Set aside (e.g. hidden from a view): a dashed outline marks it. The content keeps full contrast, so it is not faded. */
		dimmed?: boolean;
		/** The block is being moved: it lifts off the canvas and the cursor closes. */
		dragging?: boolean;
		/** Corner grips and edge strips to resize with. */
		resizable?: boolean;
		onpointerdown?: (event: PointerEvent) => void;
		ondblclick?: (event: MouseEvent) => void;
		/**
		 * Opens the block, as a double-click does. A button in the bottom-right corner shows it on hover and focus (always on
		 * a touch screen). Left out for a block with nothing to open.
		 */
		onexpand?: () => void;
		/** What the expand button says, for its tooltip and for assistive tech. */
		expandLabel?: string;
		onresizestart?: (handle: ResizeGrip, event: PointerEvent) => void;
		/** A grip or an edge was double-clicked: back to the size the content asks for. */
		onresizereset?: (handle: ResizeGrip) => void;
		/** Floats 40px above the block (usually a `BlockActionBar`); 60px above a pinned one, clear of its tag. */
		toolbar?: Snippet;
		/**
		 * The canvas's zoom. Below `FAR_ZOOM` the block shows only `title`, large enough to read from afar, unless
		 * `farContent` (a tree, which shows its top levels instead).
		 */
		zoom?: number;
		/** What the block is called, for that far view. */
		title?: string;
		farContent?: boolean;
		/** A frame around other blocks (a group): no selection shadow, its content draws its own border. */
		plain?: boolean;
		/** The frame this block sits in, written to `data-frame-member`. */
		member?: string;
		children: Snippet;
	}

	let {
		id,
		kind,
		x,
		y,
		width,
		height,
		maxHeight,
		moreLabel = "Show all",
		onshowall,
		z = 3,
		selected,
		badge,
		badgeTone = "accent",
		onbadge,
		badgeLabel,
		pinned = false,
		owner,
		dropTarget = false,
		dimmed = false,
		dragging = false,
		resizable = false,
		onpointerdown,
		ondblclick,
		onexpand,
		expandLabel = "Expand",
		onresizestart,
		onresizereset,
		toolbar,
		zoom = 1,
		title,
		farContent = false,
		plain = false,
		member,
		children,
	}: Props = $props();

	const far = $derived(zoom < FAR_ZOOM && !!title && !farContent);

	/** The content, at the height it asks for, while a cap applies: taller than the cap, it is cut. */
	const capped = $derived(maxHeight !== undefined && height === undefined && !far);
	let content = $state<HTMLDivElement>();
	let natural = $state(0);
	$effect(() => {
		const el = content;
		if (!el || typeof ResizeObserver === "undefined") return;
		// The element itself is watched, not what is in it: a block's content may be drawn, or replaced, after the frame.
		const read = () => (natural = el.offsetHeight);
		const observer = new ResizeObserver(read);
		observer.observe(el);
		read();
		return () => observer.disconnect();
	});
	const cut = $derived(capped && maxHeight !== undefined && natural > maxHeight);

	function press(handle: ResizeGrip, event: PointerEvent) {
		event.stopPropagation();
		onresizestart?.(handle, event);
	}

	function reset(handle: ResizeGrip, event: MouseEvent) {
		event.stopPropagation();
		onresizereset?.(handle);
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	data-bid={id}
	data-kind={kind}
	data-frame-member={member}
	data-selected={selected ? "" : undefined}
	data-dragging={dragging ? "" : undefined}
	data-pinned={pinned ? "" : undefined}
	data-far={far ? "" : undefined}
	class={cx(
		"group/frame absolute rounded-panel transition-[opacity,box-shadow] duration-100",
		dragging ? "cursor-grabbing" : "cursor-grab",
		plain ? "" : selected ? "shadow-selected" : dragging ? "shadow-overlay" : "",
	)}
	style="left:{x}px;top:{y}px;width:{width}px;height:{height === undefined ? 'auto' : `${height}px`};z-index:{z}"
	{onpointerdown}
	{ondblclick}
>
	{#if toolbar}
		<!-- A pinned block's tag stands 12px over the top edge: the bar opens above it, not over it. -->
		<div data-nodrag="1" class={cx("absolute left-0 z-[6] cursor-default", pinned ? "-top-[60px]" : "-top-[40px]")} data-block-toolbar>{@render toolbar()}</div>
	{/if}
	<!-- Inside the top-right corner, clear of its grip; as a button it lies over the top edge's resize strip. A press on it that travels still moves the block. -->
	{#if badge && onbadge}
		<button
			type="button"
			data-block-badge
			data-badge-tone={badgeTone}
			title={badgeLabel}
			aria-label={badgeLabel ? `${badge}: ${badgeLabel}` : badge}
			aria-haspopup="menu"
			class={cx(BADGE, "z-[9] cursor-pointer transition-colors duration-150 hover:border-line-strong before:absolute before:-inset-[5px] before:content-['']", BADGE_FIT, BADGE_TONES[badgeTone])}
			onclick={(event) => onbadge(event.currentTarget)}
		>
			{#if BADGE_ICONS[badgeTone]}<Icon name={BADGE_ICONS[badgeTone]} size={14} class="flex-none" />{/if}<span class="min-w-0 truncate">{badge}</span>
		</button>
	{:else if badge}
		<span data-block-badge data-badge-tone={badgeTone} class={cx(BADGE, "pointer-events-none z-[2]", BADGE_FIT, BADGE_TONES[badgeTone])}>
			{#if BADGE_ICONS[badgeTone]}<Icon name={BADGE_ICONS[badgeTone]} size={14} class="flex-none" />{/if}<span class="min-w-0 truncate">{badge}</span>
		</span>
	{/if}

	{#if dimmed}
		<span data-dimmed-border class="pointer-events-none absolute -inset-[3px] z-[4] rounded-panel border border-dashed border-line-strong" aria-hidden="true"></span>
	{/if}

	{#if pinned}
		<!-- Outside the selection ring, so a selected pinned block shows both. -->
		<span data-pin-border class="pinned-ring pointer-events-none absolute -inset-[6px] z-[4] rounded-panel" aria-hidden="true"></span>
		<!-- Over the top-left corner, clear of its grip; the action bar opens above it. -->
		<span
			data-pin-marker
			title="Pinned: always part of the agent's context in this workspace"
			class="pointer-events-auto absolute -top-3 left-3 z-[9] inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-control border border-line-strong bg-surface px-2 text-small font-medium text-fg"
		>
			<Icon name="pin" size={14} class="flex-none" />Pinned
		</span>
	{/if}

	{#if far}
		<!-- Seen from afar: the title alone, centred in the block, at a size that stays readable on screen (about 13px whatever the zoom). -->
		<div class="flex h-full min-h-[48px] items-center justify-center overflow-hidden rounded-panel border border-line bg-surface px-[14px] py-[10px]" data-far-title>
			<span class="line-clamp-3 text-center font-medium break-words text-fg" style="font-size:{Math.min(13 / zoom, 64)}px;line-height:1.2">{title}</span>
		</div>
	{:else if capped}
		<!-- Sized by its content, up to the cap. Past it the content is cut (its own bottom edge with it), and the foot below draws that edge again. -->
		<div class={cx(cut && "overflow-hidden rounded-panel")} style={cut ? `max-height:${maxHeight}px` : undefined} data-block-cut={cut ? "" : undefined}>
			<div bind:this={content}>{@render children()}</div>
		</div>
		{#if cut}
			<div data-nodrag="1" class="absolute inset-x-0 bottom-0 z-[2] cursor-default rounded-b-panel border border-t-0 border-line bg-surface px-[14px] pb-3" data-block-more>
				<span class="pointer-events-none absolute inset-x-px bottom-full h-[28px] bg-linear-to-t from-surface to-transparent" aria-hidden="true"></span>
				<button
					type="button"
					class="flex h-8 w-full items-center justify-center gap-1.5 rounded-control border border-line bg-surface text-small font-medium text-fg transition-colors duration-150 hover:bg-surface-hover"
					onclick={() => onshowall?.(natural)}
				>
					<Icon name="chevron-down" size={14} class="flex-none text-fg-muted" />{moreLabel}
				</button>
			</div>
		{/if}
	{:else}
		{@render children()}
	{/if}

	{#if onexpand && !far}
		<!--
			Inside the bottom-right corner, clear of its grip (and above the "Show all" foot of a cut block): the top-right one is
			where a block is grabbed to move it. Hidden until the frame is hovered or holds the focus; always there for a finger.
		-->
		<button
			type="button"
			data-nodrag="1"
			data-block-expand
			title={expandLabel}
			aria-label={expandLabel}
			class={cx(
				"absolute right-[6px] z-[9] inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-control border border-line bg-surface p-0 text-fg-muted opacity-0 shadow-overlay transition-opacity duration-100 hover:bg-surface-hover hover:text-fg focus-visible:opacity-100 group-hover/frame:opacity-100 group-focus-within/frame:opacity-100 pointer-coarse:opacity-100",
				cut ? "bottom-[52px]" : "bottom-[6px]",
			)}
			onclick={(event) => {
				event.stopPropagation();
				onexpand();
			}}
		>
			<Icon name="expand" size={14} />
		</button>
	{/if}

	{#if owner}
		<!-- At the frame's edge, inside the pin ring and under the drop ring, so each still shows. Faint at rest, full when hovered or selected. -->
		<span
			data-owner-outline
			class={cx("pointer-events-none absolute inset-0 z-[3] rounded-panel border-[1.5px] transition-opacity duration-100", selected ? "opacity-100" : "opacity-25 group-hover/frame:opacity-100")}
			style="border-color:{owner.color}"
			aria-hidden="true"
		></span>
		<!-- On the bottom-left corner, clear of its grip and outside the content. -->
		<span
			data-owner={owner.name}
			title="Made by {owner.name}"
			class={cx(
				"pointer-events-none absolute left-[12px] z-[9] flex items-center justify-center whitespace-nowrap rounded-full border-2 border-bg font-sans text-small font-semibold leading-none text-avatar-fg",
				selected ? "-bottom-[10px] h-[20px] px-[7px]" : "-bottom-[7px] h-[14px] w-[14px] group-hover/frame:-bottom-[10px] group-hover/frame:h-[20px] group-hover/frame:w-auto group-hover/frame:px-[7px]",
			)}
			style="background:{owner.color}"
		>
			<span class={cx(selected ? "inline" : "hidden group-hover/frame:inline")}>{owner.name}</span>
		</span>
	{/if}

	{#if dropTarget}
		<span
			class="pointer-events-none absolute -inset-[3px] z-[5] rounded-panel border-2 border-focus bg-accent-subtle"
		></span>
	{/if}

	{#if resizable}
		{#each EDGES as edge (edge.id)}
			<button
				type="button"
				tabindex="-1"
				data-nodrag="1"
				data-resize={edge.id}
				aria-label="Resize from the {edge.label} edge"
				class={cx("absolute z-[7] touch-none border-none bg-transparent p-0", edge.pos, !selected && "pointer-coarse:pointer-events-none")}
				onpointerdown={(event) => press(edge.id, event)}
				ondblclick={(event) => reset(edge.id, event)}
			></button>
		{/each}
		{#each CORNERS as corner (corner.id)}
			<!--
				The grip is 10px; its hit area reaches 6px further so a finger finds it (7px, 24px across, for a finger: `pointer: coarse`).
				Nothing hovers on a touch screen: there the grips show on the selected block (a tap selects), and an unselected block's
				take no touch, or a swipe that starts near a corner would resize the block instead of panning the board.
			-->
			<button
				type="button"
				tabindex="-1"
				data-nodrag="1"
				data-resize={corner.id}
				aria-label="Resize from the {corner.label} corner"
				class={cx(
					"absolute z-[8] h-[10px] w-[10px] touch-none rounded-control border border-focus bg-surface p-0 transition-opacity duration-100 before:absolute before:-inset-[6px] before:content-[''] pointer-coarse:before:-inset-[7px]",
					corner.pos,
					selected ? "opacity-100" : "opacity-0 hover:opacity-100 pointer-coarse:pointer-events-none",
				)}
				onpointerdown={(event) => press(corner.id, event)}
				ondblclick={(event) => reset(corner.id, event)}
			></button>
		{/each}
	{/if}
</div>
