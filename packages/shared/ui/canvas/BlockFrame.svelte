<script lang="ts" module>
	export type ResizeCorner = "nw" | "ne" | "sw" | "se";
	export type ResizeEdge = "n" | "e" | "s" | "w";
	/** A corner grip or an edge of the frame. */
	export type ResizeGrip = ResizeCorner | ResizeEdge;

	const BADGE_TONES = { accent: "bg-accent-text text-on-light", amber: "bg-amber-solid text-on-light", red: "bg-red-solid text-white", green: "bg-green text-on-light" } as const;
	/** A long badge (a project's title in `DONE IN "…"`) stops short of the frame's left corner and ends in an ellipsis. */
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
		/** Stacking order: groups use 1, blocks 3. */
		z?: number;
		selected: boolean;
		/** Caps tag at the top-right corner, e.g. `IN 2 PROJECTS`. */
		badge?: string;
		/** `amber` marks a block changed only in a container (`LOCAL EDIT`); `red` one whose file has a conflict (`CONFLICT`); `green` one whose projects are done (`DONE IN "…"`). */
		badgeTone?: "accent" | "amber" | "red" | "green";
		/** The badge was pressed: it is then a button (the projects that link the block hang from it). */
		onbadge?: (anchor: HTMLElement) => void;
		/** What the badge button does, for its tooltip and for assistive tech. */
		badgeLabel?: string;
		/** Pinned: always part of the agent's context. A striped accent border goes around the frame, selected or not, and a pin sits on the top-left corner. */
		pinned?: boolean;
		/**
		 * Who made the block, in that person's cursor and avatar colour (a CSS colour, see `personColor`): a dot on the
		 * bottom-left corner, which becomes their name and an outline at the frame's edge when hovered or selected.
		 */
		owner?: { name: string; color: string };
		/** A drag is hovering this block and dropping would act on it. */
		dropTarget?: boolean;
		dimmed?: boolean;
		/** The block is being moved: it lifts off the canvas and the cursor closes. */
		dragging?: boolean;
		/** Corner grips and edge strips to resize with. */
		resizable?: boolean;
		onpointerdown?: (event: PointerEvent) => void;
		ondblclick?: (event: MouseEvent) => void;
		onresizestart?: (handle: ResizeGrip, event: PointerEvent) => void;
		/** A grip or an edge was double-clicked: back to the size the content asks for. */
		onresizereset?: (handle: ResizeGrip) => void;
		/** Floats 40px above the block (usually a `BlockActionBar`). */
		toolbar?: Snippet;
		/**
		 * The canvas's zoom. Below `FAR_ZOOM` the block shows only `title`, large enough to read from afar, unless
		 * `farContent` (a tree, which shows its top levels instead).
		 */
		zoom?: number;
		/** What the block is called, for that far view. */
		title?: string;
		farContent?: boolean;
		children: Snippet;
	}

	let {
		id,
		kind,
		x,
		y,
		width,
		height,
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
		onresizestart,
		onresizereset,
		toolbar,
		zoom = 1,
		title,
		farContent = false,
		children,
	}: Props = $props();

	/** Zoomed out this far, a block shows its title instead of its content. */
	const FAR_ZOOM = 0.5;
	const far = $derived(zoom < FAR_ZOOM && !!title && !farContent);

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
	data-dragging={dragging ? "" : undefined}
	data-pinned={pinned ? "" : undefined}
	data-far={far ? "" : undefined}
	class={cx(
		"group/frame absolute rounded-[12px] leading-[normal] transition-[opacity,box-shadow] duration-100",
		dragging ? "cursor-grabbing" : "cursor-grab",
		selected ? "shadow-selected" : dragging ? "shadow-toolbar" : "shadow-block",
		dimmed && "opacity-45",
	)}
	style="left:{x}px;top:{y}px;width:{width}px;height:{height === undefined ? 'auto' : `${height}px`};z-index:{z}"
	{onpointerdown}
	{ondblclick}
>
	{#if toolbar}
		<div data-nodrag="1" class="absolute -top-[40px] left-0 z-[6] cursor-default">{@render toolbar()}</div>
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
			class={cx(
				"absolute right-[12px] -top-[9px] z-[9] cursor-pointer whitespace-nowrap rounded-[5px] border-none px-[6px] py-[2px] font-mono text-[9.5px] font-semibold hover:brightness-110 before:absolute before:-inset-[5px] before:content-['']",
				BADGE_FIT,
				BADGE_TONES[badgeTone],
			)}
			onclick={(event) => onbadge(event.currentTarget)}
		>
			{badge}
		</button>
	{:else if badge}
		<span data-block-badge data-badge-tone={badgeTone} class={cx("pointer-events-none absolute right-[12px] -top-[9px] z-[2] whitespace-nowrap rounded-[5px] px-[6px] py-[2px] font-mono text-[9.5px] font-semibold", BADGE_FIT, BADGE_TONES[badgeTone])}>
			{badge}
		</span>
	{/if}

	{#if pinned}
		<!-- Outside the selection ring, so a selected pinned block shows both. -->
		<span data-pin-border class="pinned-ring pointer-events-none absolute -inset-[6px] z-[4] rounded-[18px]" aria-hidden="true"></span>
		<!-- Over the top-left corner, clear of its grip; the action bar opens above it. -->
		<span
			data-pin-marker
			title="Pinned: always part of the agent's context in this workspace"
			class="pointer-events-auto absolute -top-[9px] left-[12px] z-[9] flex items-center gap-[3px] whitespace-nowrap rounded-[5px] bg-accent px-[5px] py-[2px] font-mono text-[9.5px] font-semibold text-white shadow-bar"
		>
			<Icon name="pin" size={10} />PINNED
		</span>
	{/if}

	{#if far}
		<!-- Seen from afar: the title alone, at a size that stays readable on screen (about 13px whatever the zoom). -->
		<div class="flex h-full min-h-[48px] items-center overflow-hidden rounded-[12px] border border-line-soft bg-surface px-[14px] py-[10px]" data-far-title>
			<span class="line-clamp-3 font-medium break-words text-fg-2" style="font-size:{Math.min(13 / zoom, 64)}px;line-height:1.2">{title}</span>
		</div>
	{:else}
		{@render children()}
	{/if}

	{#if owner}
		<!-- At the frame's edge, inside the pin ring and under the drop ring, so each still shows. Faint at rest, full when hovered or selected. -->
		<span
			data-owner-outline
			class={cx("pointer-events-none absolute inset-0 z-[3] rounded-[12px] border-[1.5px] transition-opacity duration-100", selected ? "opacity-100" : "opacity-25 group-hover/frame:opacity-100")}
			style="border-color:{owner.color}"
			aria-hidden="true"
		></span>
		<!-- On the bottom-left corner, clear of its grip and outside the content. -->
		<span
			data-owner={owner.name}
			title="Made by {owner.name}"
			class={cx(
				"pointer-events-none absolute left-[12px] z-[9] flex items-center justify-center whitespace-nowrap rounded-full border-2 border-bg font-sans text-[10.5px] font-semibold leading-none text-on-light",
				selected ? "-bottom-[10px] h-[20px] px-[7px]" : "-bottom-[7px] h-[14px] w-[14px] group-hover/frame:-bottom-[10px] group-hover/frame:h-[20px] group-hover/frame:w-auto group-hover/frame:px-[7px]",
			)}
			style="background:{owner.color}"
		>
			<span class={cx(selected ? "inline" : "hidden group-hover/frame:inline")}>{owner.name}</span>
		</span>
	{/if}

	{#if dropTarget}
		<span
			class="pointer-events-none absolute -inset-[3px] z-[5] rounded-[15px] border-2 border-accent bg-accent/8 shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-accent)_22%,transparent)]"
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
				class={cx("absolute z-[7] touch-none border-none bg-transparent p-0", edge.pos)}
				onpointerdown={(event) => press(edge.id, event)}
				ondblclick={(event) => reset(edge.id, event)}
			></button>
		{/each}
		{#each CORNERS as corner (corner.id)}
			<!-- The grip is 10px; its hit area reaches 6px further so a finger finds it. -->
			<button
				type="button"
				tabindex="-1"
				data-nodrag="1"
				data-resize={corner.id}
				aria-label="Resize from the {corner.label} corner"
				class={cx(
					"absolute z-[8] h-[10px] w-[10px] touch-none rounded-[3px] border border-accent bg-fg p-0 transition-opacity duration-100 before:absolute before:-inset-[6px] before:content-['']",
					corner.pos,
					selected ? "opacity-100" : "opacity-0 hover:opacity-100",
				)}
				onpointerdown={(event) => press(corner.id, event)}
				ondblclick={(event) => reset(corner.id, event)}
			></button>
		{/each}
	{/if}
</div>
