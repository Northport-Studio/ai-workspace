<script lang="ts" module>
	import type { PillTone } from "../Pill.svelte";
	import type { BlockTileItem } from "./BlockTile.svelte";

	export type ContainerBoxStatus = "creating" | "draft" | "ready" | "done";
	export type LinkedBlockKind = "note" | "image" | "link" | "file" | "repo" | "context" | "chatlog";

	/** A workspace block linked into the project: what the frame lists while the project's own canvas is not at hand. */
	export interface LinkedBlock {
		id: string;
		kind: LinkedBlockKind;
		title: string;
	}

	const TILE_KIND: Record<LinkedBlockKind, BlockTileItem["kind"]> = { note: "note", image: "image", link: "link", file: "file", repo: "repo", context: "group", chatlog: "file" };

	/** Label, pill tone and the exact tint the design uses for each status. */
	const STATUS: Record<ContainerBoxStatus, { label: string; tone: PillTone; tint: string }> = {
		creating: { label: "WRITING SPEC", tone: "accent", tint: "" },
		draft: { label: "DRAFT", tone: "amber", tint: "bg-amber-tint/16!" },
		ready: { label: "WORKING", tone: "accent", tint: "bg-accent/20!" },
		done: { label: "DONE", tone: "green", tint: "bg-green-tint/14!" },
	};
</script>

<script lang="ts">
	import Badge from "../Badge.svelte";
	import Pill from "../Pill.svelte";
	import StatusDot from "../StatusDot.svelte";
	import { cx } from "../cx.ts";
	import BlockTile from "./BlockTile.svelte";

	interface Props {
		title: string;
		status: ContainerBoxStatus;
		/** Agent activity line; shown with a violet dot while an agent runs. */
		agentText?: string;
		/** The agent is waiting on the user; replaces the status pill. */
		needsInput?: boolean;
		additions: number;
		deletions: number;
		/** Number of worktrees. */
		worktrees: number;
		/** The workspace blocks linked into the project. Listed while `items` is not given. */
		linked: LinkedBlock[];
		/** The blocks on the project's own canvas, once it has been read. Shown instead of `linked`. */
		items?: BlockTileItem[];
		/** Why `linked` is on show and not the project's canvas: `Loading the project's canvas…`, `Runner offline`. */
		itemsNote?: string;
		/** Tiles can be dragged out of the frame onto the workspace canvas (the canvas does the dragging; each tile carries `data-project-item`). */
		draggable?: boolean;
		/** Footer text, e.g. `spec.md · 2/3 criteria`. */
		specLine: string;
		selected: boolean;
		/** Blocks are being dragged over the container. */
		dropActive?: boolean;
		/** Double-click on the box. */
		onopen?: () => void;
	}

	let {
		title,
		status,
		agentText,
		needsInput = false,
		additions,
		deletions,
		worktrees,
		linked,
		items,
		itemsNote,
		draggable = false,
		specLine,
		selected,
		dropActive = false,
		onopen,
	}: Props = $props();

	const info = $derived(STATUS[status]);
	const live = $derived(items !== undefined);
	const tiles = $derived<BlockTileItem[]>(items ?? linked.map((block) => ({ id: block.id, kind: TILE_KIND[block.kind], title: block.title, linked: true })));
	const count = (n: number) => `${n} ${n === 1 ? "BLOCK" : "BLOCKS"}`;
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={cx(
		"box-border flex h-full flex-col overflow-hidden rounded-[14px] border-[1.5px] border-solid bg-surface/92 leading-[normal] transition-colors duration-100",
		selected || dropActive ? "border-accent" : "border-accent/45",
	)}
	ondblclick={() => onopen?.()}
>
	<div class="flex flex-wrap items-center gap-[8px] border-b border-line bg-surface-3 px-[11px] py-[9px]">
		<Badge tone="accent-solid">PROJECT</Badge>
		<span class="min-w-[100px] flex-1 truncate text-[13px] font-semibold">{title}</span>
		{#if needsInput}
			<Pill tone="amber" round class="bg-amber-tint/16!">NEEDS INPUT</Pill>
		{:else}
			<Pill tone={info.tone} round class={info.tint}>{info.label}</Pill>
		{/if}
		{#if agentText}
			<span class="flex items-center gap-[5px] font-mono text-[10.5px] text-accent-text">
				<StatusDot tone="accent" size={6} />{agentText}
			</span>
		{/if}
		<span class="font-mono text-[10.5px]">
			<span class="text-green">+{additions}</span>
			<span class="text-red">−{deletions}</span>
		</span>
		<span class="font-mono text-[10.5px] text-fg-4">{worktrees} worktree(s)</span>
	</div>
	<!-- The project's own canvas, small: every block on it as a tile. Read-only here; a tile dragged out goes to the workspace. -->
	<div class={cx("canvas-dots-inner flex min-h-0 flex-1 flex-col gap-[6px] overflow-y-auto overscroll-contain p-[10px] transition-colors duration-100", dropActive && "bg-accent/8")} data-project-canvas={live ? "live" : "linked"}>
		<span class="flex flex-none items-center gap-[6px] font-mono text-[9px] tracking-[.05em] text-fg-4">
			<span>{live ? `PROJECT CANVAS · ${count(tiles.length)}` : `LINKED FROM THE WORKSPACE · ${count(tiles.length)}`}</span>
			{#if !live && itemsNote}<span class="min-w-0 truncate text-fg-5">· {itemsNote}</span>{/if}
		</span>
		<div class="grid flex-none auto-rows-max grid-cols-[repeat(auto-fill,minmax(116px,1fr))] content-start gap-[7px]">
			{#each tiles as item (item.id)}
				<BlockTile {item} grab={draggable && live} data-project-item={item.id} data-project-drag={draggable && live ? item.id : undefined} />
			{:else}
				<span class="col-span-full py-[4px] text-[11px] text-fg-5">{live ? "Nothing on this project's canvas yet." : "Nothing linked yet."}</span>
			{/each}
		</div>
	</div>
	<div class="flex gap-[8px] border-t border-line-dim px-[11px] py-[7px] text-[11px] text-fg-4">
		<span class="min-w-0 flex-1 truncate">{specLine}</span>
		<span class={cx("flex-none", dropActive && "text-accent-text")}>{dropActive ? "release to link" : draggable && live && tiles.length ? "drag a tile out · drop to link" : "drop to link"}</span>
	</div>
</div>
