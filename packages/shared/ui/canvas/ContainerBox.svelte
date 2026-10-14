<script lang="ts" module>
	import { containerStatusInfo, type ContainerAgentState, type ContainerStatusCriteria, type ContainerStatusPr } from "../app/container-status.ts";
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
</script>

<script lang="ts">
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import { cx } from "../cx.ts";
	import BlockTile from "./BlockTile.svelte";

	interface Props {
		title: string;
		status: ContainerBoxStatus;
		/** Agent activity line, shown while an agent runs. */
		agentText?: string;
		/** A test of a run still going failed: the agent line, which says how many failed, takes the failing colour. */
		agentFailing?: boolean;
		/** What the agent is doing: with the status it decides the pill ("Working" only while it runs, a done project's agent at it again included; "Needs input", "Failed", "Stopped" otherwise). */
		agentState: ContainerAgentState;
		/** The project skips the spec: it reads "Setting up" while it is created. */
		direct?: boolean;
		/** The spec's criteria: a done project with some still open (and not accepted) reads "K criteria open". */
		criteria?: ContainerStatusCriteria | null;
		/** Its worktrees\' pull requests: all merged reads "Merged" once it is done. */
		prs?: readonly ContainerStatusPr[] | null;
		additions: number;
		deletions: number;
		/** Number of worktrees. */
		worktrees: number;
		/** The workspace blocks linked into the project, as tiles. */
		linked: LinkedBlock[];
		/** Footer text, e.g. `spec.md, 2/3 criteria`. */
		specLine: string;
		selected: boolean;
		/** Double-click on the box. */
		onopen?: () => void;
	}

	let {
		title,
		status,
		agentText,
		agentFailing = false,
		agentState,
		direct = false,
		criteria = null,
		prs = null,
		additions,
		deletions,
		worktrees,
		linked,
		specLine,
		selected,
		onopen,
	}: Props = $props();

	const info = $derived(containerStatusInfo(status, { direct, agentState, criteria, prs }));
	const tiles = $derived<BlockTileItem[]>(linked.map((block) => ({ id: block.id, kind: TILE_KIND[block.kind], title: block.title, linked: true })));
	const count = (n: number) => `${n} ${n === 1 ? "block" : "blocks"}`;
</script>

<!-- A project as a card: its state and what the workspace linked into it. Not a canvas block (projects are listed in the sidebar); the marketing scene shows one. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={cx(
		"box-border flex h-full flex-col overflow-hidden rounded-panel border border-line bg-surface",
		selected && "shadow-selected",
	)}
	ondblclick={() => onopen?.()}
>
	<div class="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
		<Tag>Project</Tag>
		<span class="min-w-[100px] flex-1 truncate text-body font-semibold">{title}</span>
		<Status label={info.label} tone={info.tone} />
		{#if agentText}<span class={cx("min-w-0 truncate text-small", agentFailing ? "text-danger-text" : "text-fg-muted")} data-failing={agentFailing || undefined}>{agentText}</span>{/if}
		<span class="text-small tabular-nums" title="{additions} lines added, {deletions} removed">
			<span class="text-ok-text">+{additions}</span>
			<span class="text-danger-text">−{deletions}</span>
		</span>
		<span class="text-small text-fg-muted">{worktrees} {worktrees === 1 ? "worktree" : "worktrees"}</span>
	</div>
	<!-- Focusable so the keyboard can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div role="region" aria-label="Linked into {title}" tabindex="0" data-scroll class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain bg-bg-subtle p-3">
		<span class="flex-none text-small font-medium text-fg-muted">Linked from the workspace, {count(tiles.length)}</span>
		<div class="grid flex-none auto-rows-max grid-cols-[repeat(auto-fill,minmax(116px,1fr))] content-start gap-2">
			{#each tiles as item (item.id)}
				<BlockTile {item} />
			{:else}
				<span class="col-span-full py-1 text-small text-fg-muted">Nothing linked yet.</span>
			{/each}
		</div>
	</div>
	<div class="flex gap-2 border-t border-line px-3 py-2 text-small text-fg-muted">
		<span class="min-w-0 flex-1 truncate">{specLine}</span>
	</div>
</div>
