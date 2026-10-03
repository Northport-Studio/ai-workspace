<script lang="ts" module>
	export interface ContainerUsageRow {
		/** Unique across the table: `<workspace id>:<container slug or "">`. */
		key: string;
		workspace: string;
		/** Where the workspace's numbers are looked at more closely (its Resources settings). */
		href?: string;
		/** A project's title; null for the workspace's own container. */
		project: string | null;
		runner: string | null;
		runnerOnline: boolean;
		/** `running`, `stopped`, or why there is nothing to show (`offline`, `no runner`, `error`, `not measured`). */
		state: "running" | "stopped" | "offline" | "no-runner" | "error" | "unmeasured";
		/** Said in place of the numbers when there are none ("The runner did not answer"). */
		note?: string;
		cpuText: string;
		/** 0–1 of what it may use, for the bar; null without a limit or a reading. */
		cpu: number | null;
		memoryText: string;
		memory: number | null;
		diskText: string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import StatusDot from "../StatusDot.svelte";
	import Meter from "./Meter.svelte";

	interface Props {
		rows: ContainerUsageRow[];
		/** Accessible name of the table. */
		label: string;
		/** The numbers are old (the last reading failed). */
		stale?: boolean;
	}

	let { rows, label, stale = false }: Props = $props();

	const STATE: Record<ContainerUsageRow["state"], { text: string; tone: "green" | "muted" | "amber" | "red" }> = {
		running: { text: "running", tone: "green" },
		stopped: { text: "stopped", tone: "muted" },
		offline: { text: "runner offline", tone: "amber" },
		"no-runner": { text: "no runner", tone: "muted" },
		error: { text: "not answered", tone: "red" },
		unmeasured: { text: "not measured", tone: "muted" },
	};
	const TEXT = { green: "text-green", muted: "text-fg-5", amber: "text-amber", red: "text-red-text" };
	const measured = (row: ContainerUsageRow) => row.state === "running" || row.state === "stopped";
	/** The workspace's name is printed once, on its first row. */
	const firstOf = (i: number) => i === 0 || rows[i - 1]!.workspace !== rows[i]!.workspace || rows[i - 1]!.href !== rows[i]!.href;
</script>

<!-- Every container of an organization: whose it is, where it runs, and what it uses. Scrolls sideways on a phone. -->
<div class="min-w-0 overflow-x-auto rounded-[10px] border border-line" data-usage-table data-stale={stale || undefined}>
	<table class="w-full min-w-[760px] border-collapse text-left text-[12.5px]" aria-label={label}>
		<thead>
			<tr class="border-b border-line bg-surface text-[11px] text-fg-4">
				<th scope="col" class="px-[12px] py-[8px] font-medium">Workspace</th>
				<th scope="col" class="px-[12px] py-[8px] font-medium">Project</th>
				<th scope="col" class="px-[12px] py-[8px] font-medium">Runner</th>
				<th scope="col" class="px-[12px] py-[8px] font-medium">State</th>
				<th scope="col" class="w-[150px] px-[12px] py-[8px] font-medium">CPU</th>
				<th scope="col" class="w-[150px] px-[12px] py-[8px] font-medium">Memory</th>
				<th scope="col" class="px-[12px] py-[8px] text-right font-medium">Disk</th>
			</tr>
		</thead>
		<tbody>
			{#each rows as row, i (row.key)}
				{@const state = STATE[row.state]}
				<tr class={cx("align-middle", i > 0 && (firstOf(i) ? "border-t border-line" : "border-t border-line-dim"))} data-usage-container={row.key} data-state={row.state}>
					<td class="max-w-[200px] px-[12px] py-[9px]">
						{#if firstOf(i)}
							{#if row.href}
								<a href={row.href} class="block truncate text-fg hover:text-accent-link-hover" title="Resources of {row.workspace}">{row.workspace}</a>
							{:else}
								<span class="block truncate text-fg">{row.workspace}</span>
							{/if}
						{/if}
					</td>
					<td class="max-w-[220px] px-[12px] py-[9px]">
						<span class={cx("block truncate", row.project ? "text-fg-2" : "text-fg-4")} title={row.project ?? undefined}>{row.project ?? "Workspace"}</span>
					</td>
					<td class="max-w-[160px] px-[12px] py-[9px]">
						{#if row.runner}
							<span class="flex min-w-0 items-center gap-[6px]">
								<StatusDot tone={row.runnerOnline ? "green" : "muted"} size={6} label={row.runnerOnline ? "online" : "offline"} />
								<span class="min-w-0 truncate font-mono text-[11.5px] text-fg-3">{row.runner}</span>
							</span>
						{:else}
							<span class="text-fg-5">—</span>
						{/if}
					</td>
					<td class="whitespace-nowrap px-[12px] py-[9px]">
						<span class={cx("font-mono text-[11px]", stale ? "text-fg-5" : TEXT[state.tone])}>{state.text}</span>
					</td>
					{#if measured(row)}
						<td class="px-[12px] py-[9px]">{#if row.state === "running"}<Meter label="CPU of {row.project ?? row.workspace}" value={row.cpu} text={row.cpuText} {stale} />{:else}<span class="text-fg-5">—</span>{/if}</td>
						<td class="px-[12px] py-[9px]">{#if row.state === "running"}<Meter label="Memory of {row.project ?? row.workspace}" value={row.memory} text={row.memoryText} {stale} />{:else}<span class="text-fg-5">—</span>{/if}</td>
						<td class="whitespace-nowrap px-[12px] py-[9px] text-right font-mono text-[11.5px] tabular-nums text-fg-3">{row.diskText}</td>
					{:else}
						<td colspan="2" class="px-[12px] py-[9px] text-[12px] leading-[1.45] text-fg-5">{row.note ?? ""}</td>
						<td class="whitespace-nowrap px-[12px] py-[9px] text-right font-mono text-[11.5px] tabular-nums text-fg-3">{row.diskText}</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
