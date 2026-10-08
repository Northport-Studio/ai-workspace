<script lang="ts" module>
	import type { PillTone } from "../Pill.svelte";
	import { containerStatusInfo, type ContainerAgentState, type ContainerStatusCriteria } from "../app/container-status.ts";
	import type { BlockTileItem } from "./BlockTile.svelte";

	export type ContainerBoxStatus = "creating" | "draft" | "ready" | "done";
	export type LinkedBlockKind = "note" | "image" | "link" | "file" | "repo" | "context" | "chatlog";

	/** A workspace block linked into the project. */
	export interface LinkedBlock {
		id: string;
		kind: LinkedBlockKind;
		title: string;
	}

	const TILE_KIND: Record<LinkedBlockKind, BlockTileItem["kind"]> = { note: "note", image: "image", link: "link", file: "file", repo: "repo", context: "group", chatlog: "file" };

	/** The exact tint the design uses for each tone of the status pill (the Pill's own where there is none). */
	const TINT: Partial<Record<PillTone, string>> = { amber: "bg-warn-bg!", green: "bg-ok-bg!" };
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
		/** What the agent is doing: with the status it decides the pill (WORKING only while it runs, a done project's agent at it again included; NEEDS INPUT, ERROR, STOPPED otherwise). */
		agentState: ContainerAgentState;
		/** The project skips the spec: it reads SETTING UP while it is created. */
		direct?: boolean;
		/** The spec's criteria: a done project with some still open (and not accepted) reads N/M · K OPEN. */
		criteria?: ContainerStatusCriteria | null;
		additions: number;
		deletions: number;
		/** Number of worktrees. */
		worktrees: number;
		/** The workspace blocks linked into the project, as tiles. */
		linked: LinkedBlock[];
		/** Footer text, e.g. `spec.md · 2/3 criteria`. */
		specLine: string;
		selected: boolean;
		/** Double-click on the box. */
		onopen?: () => void;
	}

	let {
		title,
		status,
		agentText,
		agentState,
		direct = false,
		criteria = null,
		additions,
		deletions,
		worktrees,
		linked,
		specLine,
		selected,
		onopen,
	}: Props = $props();

	const info = $derived(containerStatusInfo(status, { direct, agentState, criteria }));
	const tiles = $derived<BlockTileItem[]>(linked.map((block) => ({ id: block.id, kind: TILE_KIND[block.kind], title: block.title, linked: true })));
	const count = (n: number) => `${n} ${n === 1 ? "BLOCK" : "BLOCKS"}`;
</script>

<!-- A project as a card: its state and what the workspace linked into it. Not a canvas block (projects are listed in the sidebar); the marketing scene shows one. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={cx(
		"box-border flex h-full flex-col overflow-hidden rounded-panel border-[1.5px] border-solid bg-surface transition-colors duration-100",
		selected ? "border-accent" : "border-accent",
	)}
	ondblclick={() => onopen?.()}
>
	<div class="flex flex-wrap items-center gap-[8px] border-b border-line bg-surface px-[11px] py-[9px]">
		<Badge tone="accent-solid">PROJECT</Badge>
		<span class="min-w-[100px] flex-1 truncate text-small font-semibold">{title}</span>
		<Pill tone={info.tone} round class={info.kind === "working" || info.kind === "background" ? "bg-accent-subtle!" : (TINT[info.tone] ?? "")}>{info.label}</Pill>
		{#if agentText}
			<span class="flex items-center gap-[5px] font-mono text-small text-accent-text">
				<StatusDot tone="accent" size={6} />{agentText}
			</span>
		{/if}
		<span class="font-mono text-small">
			<span class="text-ok-text">+{additions}</span>
			<span class="text-danger-text">−{deletions}</span>
		</span>
		<span class="font-mono text-small text-fg-muted">{worktrees} worktree(s)</span>
	</div>
	<div class="canvas-dots-inner flex min-h-0 flex-1 flex-col gap-[6px] overflow-y-auto overscroll-contain p-[10px]">
		<span class="flex-none font-mono text-small text-fg-muted">LINKED FROM THE WORKSPACE · {count(tiles.length)}</span>
		<div class="grid flex-none auto-rows-max grid-cols-[repeat(auto-fill,minmax(116px,1fr))] content-start gap-[7px]">
			{#each tiles as item (item.id)}
				<BlockTile {item} />
			{:else}
				<span class="col-span-full py-[4px] text-small text-fg-muted">Nothing linked yet.</span>
			{/each}
		</div>
	</div>
	<div class="flex gap-[8px] border-t border-line px-[11px] py-[7px] text-small text-fg-muted">
		<span class="min-w-0 flex-1 truncate">{specLine}</span>
	</div>
</div>
