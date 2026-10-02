<script lang="ts" module>
	export type ContainerStatus = "creating" | "draft" | "ready" | "done";

	export interface ContainerStatusInfo {
		label: string;
		tone: "accent" | "amber" | "green";
		/** Position in Explore → Draft → Working → Done (0–3). */
		stageIndex: number;
	}

	const STATUS: Record<ContainerStatus, ContainerStatusInfo> = {
		creating: { label: "WRITING SPEC", tone: "accent", stageIndex: 0 },
		draft: { label: "DRAFT", tone: "amber", stageIndex: 1 },
		ready: { label: "WORKING", tone: "accent", stageIndex: 2 },
		done: { label: "DONE", tone: "green", stageIndex: 3 },
	};

	/** Label, tone and stage for a container status. */
	export function containerStatusInfo(status: ContainerStatus): ContainerStatusInfo {
		return STATUS[status];
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		title: string;
		status: ContainerStatus;
		agentRunning: boolean;
		/** The agent is waiting on the user; replaces the status text. */
		needsInput?: boolean;
		additions: number;
		deletions: number;
		active: boolean;
		onselect: () => void;
	}

	let { title, status, agentRunning, needsInput = false, additions, deletions, active, onselect }: Props = $props();

	const info = $derived(containerStatusInfo(status));
	const TONES = { accent: "text-accent-text", amber: "text-amber", green: "text-green" };
</script>

<button
	type="button"
	onclick={onselect}
	aria-current={active ? "page" : undefined}
	class={cx(
		"flex w-full flex-col gap-[7px] rounded-[9px] border p-[10px] text-left text-fg transition-colors duration-100",
		active ? "border-accent/40 bg-accent/13" : "border-line-dim bg-transparent hover:bg-white/4",
	)}
>
	<span class="flex items-center gap-[7px]">
		{#if needsInput}
			<StatusDot tone="amber" size={7} halo label="agent needs input" />
		{:else if agentRunning}
			<StatusDot tone="accent" size={7} halo label="agent running" />
		{/if}
		<span class="min-w-0 flex-1 truncate text-[12.5px] font-medium" {title}>{title}</span>
	</span>
	<span class="flex gap-[2px]" aria-hidden="true">
		{#each [1, 2, 3] as i (i)}
			<span class={cx("h-[3px] flex-1 rounded-[2px]", i < info.stageIndex ? "bg-accent" : i === info.stageIndex ? "bg-fg" : "bg-line-soft")}></span>
		{/each}
	</span>
	<span class="flex items-center gap-[8px] font-mono text-[10.5px] text-fg-4">
		{#if needsInput}
			<span class="text-amber">needs input</span>
		{:else}
			<span class={TONES[info.tone]}>{info.label}</span>
		{/if}
		<span class="flex-1"></span>
		<span class="text-green">+{additions}</span>
		<span class="text-red">−{deletions}</span>
	</span>
</button>
