<script lang="ts" module>
	import type { PillTone } from "../Pill.svelte";

	export type ContainerBoxStatus = "creating" | "draft" | "ready" | "done";
	export type LinkedBlockKind = "note" | "image" | "link" | "file" | "repo" | "context" | "chatlog";

	export interface LinkedBlock {
		id: string;
		kind: LinkedBlockKind;
		title: string;
	}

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
		linked: LinkedBlock[];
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
		specLine,
		selected,
		dropActive = false,
		onopen,
	}: Props = $props();

	const info = $derived(STATUS[status]);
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
		<Badge tone="accent-solid">CONTAINER</Badge>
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
	<div
		class={cx(
			"canvas-dots-inner grid flex-1 grid-cols-[repeat(auto-fill,minmax(110px,1fr))] content-start gap-[7px] overflow-hidden p-[10px] transition-colors duration-100",
			dropActive && "bg-accent/8",
		)}
	>
		{#each linked as block (block.id)}
			<div
				class={cx(
					"box-border min-h-[46px] rounded-[8px] border px-[8px] py-[7px] text-[11px] leading-[1.35]",
					block.kind === "note" ? "border-transparent bg-paper text-ink" : "border-line bg-hover text-fg-2",
				)}
			>
				<span class="font-mono text-[9px] opacity-70">{block.kind.toUpperCase()} · LINKED</span><br />
				<b class="break-words">{block.title}</b>
			</div>
		{/each}
	</div>
	<div class="flex gap-[8px] border-t border-line-dim px-[11px] py-[7px] text-[11px] text-fg-4">
		<span class="min-w-0 flex-1 truncate">{specLine}</span>
		<span class="flex-none">drop to link</span>
	</div>
</div>
