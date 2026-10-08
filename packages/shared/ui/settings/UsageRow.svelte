<script lang="ts">
	import { cx } from "../cx.ts";
	import StatusDot from "../StatusDot.svelte";
	import Meter from "./Meter.svelte";

	interface Props {
		/** Whose container this is: "Workspace" or a project's title. */
		name: string;
		/** "workspace" or "project", in small caps before the numbers. */
		kind?: string;
		running: boolean;
		/** Share of what it may use (or of the machine), 0–1; null when not measured. */
		cpu: number | null;
		/** "38%", "212% of 4 cores". */
		cpuText: string;
		/** Share of its memory limit, 0–1; null without a limit or a reading. */
		memory: number | null;
		/** "1.2 of 4 GB", "820 MB". */
		memoryText: string;
		/** "↓ 1.2 GB  ↑ 340 MB" since the container started. */
		network?: string;
		/** Number of processes inside. */
		processes?: number | null;
		/** The most memory it used since it started: "3.9 GB". */
		peak?: string | null;
		/** Processes the kernel ended in it for memory in the last 24 hours. */
		kills?: number;
		/** The numbers are old (the runner is away). */
		stale?: boolean;
	}

	let { name, kind, running, cpu, cpuText, memory, memoryText, network, processes = null, peak = null, kills = 0, stale = false }: Props = $props();
</script>

<!-- One container's live numbers: who it is, whether it runs, then CPU and memory against what it may use. -->
<div class="flex min-w-0 flex-col gap-[7px] rounded-panel bg-bg px-[12px] py-[10px]" data-usage-row={name} data-running={running}>
	<div class="flex min-w-0 items-center gap-[8px]">
		<StatusDot tone={stale || !running ? "muted" : "green"} size={7} />
		<span class={cx("min-w-0 flex-1 truncate text-small", stale ? "text-fg-muted" : "text-fg")} title={name}>{name}</span>
		{#if kind}<span class="flex-none font-mono text-small text-fg-muted">{kind}</span>{/if}
		<span class={cx("flex-none font-mono text-small", running && !stale ? "text-ok-text" : "text-fg-muted")}>{running ? "running" : "stopped"}</span>
	</div>
	{#if running}
		<div class="grid min-w-0 gap-x-[18px] gap-y-[5px] sm:grid-cols-2">
			<Meter label="CPU" showLabel value={cpu} text={cpuText} {stale} />
			<Meter label="RAM" showLabel value={memory} text={memoryText} {stale} />
		</div>
	{/if}
	{#if (running && (network || processes !== null || peak)) || kills > 0}
		<div class="flex flex-wrap gap-x-[14px] gap-y-[2px] font-mono text-small text-fg-muted">
			{#if running && peak}<span data-usage-peak>peak {peak}</span>{/if}
			{#if running && network}<span data-usage-network>{network}</span>{/if}
			{#if running && processes !== null}<span>{processes} {processes === 1 ? "process" : "processes"}</span>{/if}
			{#if kills > 0}<span class="text-danger-text" data-usage-kills>{kills} memory {kills === 1 ? "kill" : "kills"} in 24 h</span>{/if}
		</div>
	{/if}
</div>
