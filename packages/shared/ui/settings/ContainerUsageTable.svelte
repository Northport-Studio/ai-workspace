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
	import Status, { type StatusTone } from "../Status.svelte";
	import Meter from "./Meter.svelte";

	interface Props {
		rows: ContainerUsageRow[];
		/** Accessible name of the table. */
		label: string;
		/** The numbers are old (the last reading failed). */
		stale?: boolean;
	}

	let { rows, label, stale = false }: Props = $props();

	const STATE: Record<ContainerUsageRow["state"], { text: string; tone: StatusTone }> = {
		running: { text: "Running", tone: "ok" },
		stopped: { text: "Stopped", tone: "neutral" },
		offline: { text: "Computer offline", tone: "warn" },
		"no-runner": { text: "No computer", tone: "neutral" },
		error: { text: "Not answered", tone: "danger" },
		unmeasured: { text: "Not measured", tone: "neutral" },
	};
	const TH = "h-11 px-3 font-medium";
	const TD = "h-11 px-3 py-2";
	const measured = (row: ContainerUsageRow) => row.state === "running" || row.state === "stopped";
	/** The workspace's name is printed once, on its first row. */
	const firstOf = (i: number) => i === 0 || rows[i - 1]!.workspace !== rows[i]!.workspace || rows[i - 1]!.href !== rows[i]!.href;
</script>

<!-- Every container of an organization: whose it is, where it runs, and what it uses. Scrolls sideways on a phone. -->
<div class="min-w-0 overflow-x-auto rounded-(--r-3) border border-line" data-usage-table data-stale={stale || undefined}>
	<table class="w-full min-w-[760px] border-collapse text-left text-(length:--text-sm)/(--lh)" aria-label={label}>
		<thead>
			<tr class="border-b border-line bg-(--panel) text-(length:--text-sm)/(--lh) text-(--text-2)">
				<th scope="col" class={TH}>Workspace</th>
				<th scope="col" class={TH}>Project</th>
				<th scope="col" class={TH}>Computer</th>
				<th scope="col" class={TH}>State</th>
				<th scope="col" class="{TH} w-[160px]">CPU</th>
				<th scope="col" class="{TH} w-[160px]">Memory</th>
				<th scope="col" class="{TH} text-right">Disk</th>
			</tr>
		</thead>
		<tbody>
			{#each rows as row, i (row.key)}
				{@const state = STATE[row.state]}
				<tr class={cx("align-middle", i > 0 && "border-t border-line")} data-usage-container={row.key} data-state={row.state}>
					<td class="{TD} max-w-[200px]">
						{#if firstOf(i)}
							{#if row.href}
								<a href={row.href} class="block truncate text-fg underline-offset-2 hover:underline" title="Resources of {row.workspace}">{row.workspace}</a>
							{:else}
								<span class="block truncate text-fg">{row.workspace}</span>
							{/if}
						{/if}
					</td>
					<td class="{TD} max-w-[220px]">
						<span class={cx("block truncate", row.project ? "text-fg" : "text-(--text-2)")} title={row.project ?? undefined}>{row.project ?? "Workspace"}</span>
					</td>
					<td class="{TD} max-w-[160px]">
						{#if row.runner}
							<span class="flex min-w-0 items-center gap-1.5">
								<Status variant="icon" tone={row.runnerOnline ? "ok" : "danger"} label={row.runnerOnline ? "Computer online" : "Computer offline"} />
								<span class="min-w-0 truncate text-(--text-2)">{row.runner}</span>
							</span>
						{:else}
							<span class="text-(--text-2)">None</span>
						{/if}
					</td>
					<td class="{TD} whitespace-nowrap">
						<Status variant="plain" tone={stale ? "neutral" : state.tone} label={state.text} />
					</td>
					{#if measured(row)}
						<td class={TD}>{#if row.state === "running"}<Meter label="CPU of {row.project ?? row.workspace}" value={row.cpu} text={row.cpuText} {stale} />{:else}<span class="text-(--text-2)">None</span>{/if}</td>
						<td class={TD}>{#if row.state === "running"}<Meter label="Memory of {row.project ?? row.workspace}" value={row.memory} text={row.memoryText} {stale} />{:else}<span class="text-(--text-2)">None</span>{/if}</td>
						<td class="{TD} whitespace-nowrap text-right tabular-nums text-(--text-2)">{row.diskText}</td>
					{:else}
						<td colspan="2" class="{TD} text-(--text-2)">{row.note ?? ""}</td>
						<td class="{TD} whitespace-nowrap text-right tabular-nums text-(--text-2)">{row.diskText}</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
