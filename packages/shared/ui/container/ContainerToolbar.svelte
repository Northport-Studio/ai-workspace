<script lang="ts" module>
	export type ContainerToolbarStatus = "creating" | "draft" | "ready" | "done";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Badge from "../Badge.svelte";
	import StatusDot from "../StatusDot.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		status: ContainerToolbarStatus;
		/** The agent is waiting for an answer: replaces the status pill with an amber NEEDS INPUT. */
		needsInput?: boolean;
		/** Agent line, e.g. "agent running · step 3/6". Hidden when empty. */
		agentText?: string;
		additions: number;
		deletions: number;
		/** Worktree pills, e.g. "atlas @ ctr/bulk-select". */
		worktrees: string[];
		onback: () => void;
		onterminal: () => void;
		/** Tab switch (Canvas + spec / Files / Git), provided by the page. */
		tabs?: Snippet;
		/** Extra buttons before Terminal. */
		actions?: Snippet;
	}

	let { title, status, needsInput = false, agentText, additions, deletions, worktrees, onback, onterminal, tabs, actions }: Props = $props();

	const STATUS: Record<ContainerToolbarStatus, { label: string; tone: string }> = {
		creating: { label: "WRITING SPEC", tone: "bg-accent/18 text-accent-text" },
		draft: { label: "DRAFT", tone: "bg-amber-tint/16 text-amber" },
		ready: { label: "WORKING", tone: "bg-accent/20 text-accent-text" },
		done: { label: "DONE", tone: "bg-green-tint/14 text-green" },
	};

	const pill = $derived(needsInput ? { label: "NEEDS INPUT", tone: "bg-amber-tint/16 text-amber" } : STATUS[status]);

	const OUTLINE = "flex-none rounded-[7px] border border-line-2 bg-transparent px-[10px] py-[6px] text-[12px] text-fg-2 transition-colors duration-100 hover:bg-white/4 hover:text-fg";
</script>

<div class="flex flex-none flex-wrap items-center gap-[10px] border-b border-line bg-surface-2 px-[14px] py-[10px] text-fg">
	<button type="button" class={OUTLINE} onclick={() => onback()}>← Workspace</button>
	<Badge tone="accent-solid">CONTAINER</Badge>
	<span class="min-w-0 truncate text-[15px] font-semibold">{title}</span>
	<span class={cx("flex-none whitespace-nowrap rounded-full px-[8px] py-[3px] font-mono text-[11px]", pill.tone)}>{pill.label}</span>
	{#if agentText}
		<span class="flex items-center gap-[6px] whitespace-nowrap font-mono text-[11px] text-accent-text">
			<StatusDot tone="accent" size={7} halo />{agentText}
		</span>
	{/if}
	{#if tabs}<div class="ml-[6px] flex-none">{@render tabs()}</div>{/if}
	<div class="flex-1"></div>
	<span class="flex-none whitespace-nowrap font-mono text-[11px]">
		<span class="text-green">+{additions}</span>
		<span class="text-red">−{deletions}</span>
	</span>
	{#each worktrees as worktree (worktree)}
		<span class="whitespace-nowrap rounded-[6px] bg-hover px-[8px] py-[3px] font-mono text-[11px] text-fg-3">{worktree}</span>
	{/each}
	{#if actions}{@render actions()}{/if}
	<button type="button" class={OUTLINE} onclick={() => onterminal()}>Terminal</button>
</div>
