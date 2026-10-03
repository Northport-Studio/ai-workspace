<script lang="ts" module>
	export interface ProcessRow {
		pid: number;
		user: string;
		/** How long it has run, as `ps` prints it: "02:14", "1-03:20:11". */
		elapsed: string;
		/** Resident memory in words: "212 MB". */
		memory: string;
		command: string;
	}
</script>

<script lang="ts">
	import Spinner from "../Spinner.svelte";

	interface Props {
		processes: ProcessRow[];
		/** The pid whose kill is in flight. */
		busy?: number | null;
		/** Omit for someone who may only look: the Kill column goes away. */
		onkill?: (process: ProcessRow) => void;
	}

	let { processes, busy = null, onkill }: Props = $props();

	const HEAD = "px-[8px] py-[6px] text-left font-mono text-[10px] font-medium tracking-[.04em] text-fg-5";
	const CELL = "px-[8px] py-[6px] align-middle font-mono text-[11.5px] text-fg-3";
</script>

<!-- What runs inside one container. Narrow windows keep the pid, the command and the button. -->
<div class="min-w-0 overflow-hidden rounded-[9px] border border-line" data-process-table>
	<table class="w-full table-fixed border-collapse">
		<thead class="bg-surface">
			<tr>
				<th scope="col" class="{HEAD} w-[62px]">PID</th>
				<th scope="col" class="{HEAD} w-[84px] max-sm:hidden">USER</th>
				<th scope="col" class={HEAD}>COMMAND</th>
				<th scope="col" class="{HEAD} w-[92px] max-sm:hidden">ELAPSED</th>
				<th scope="col" class="{HEAD} w-[74px] !text-right">MEMORY</th>
				{#if onkill}<th scope="col" class="{HEAD} w-[58px]"><span class="sr-only">Actions</span></th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each processes as process (process.pid)}
				<tr class="border-t border-line-dim" data-process={process.pid}>
					<td class="{CELL} tabular-nums text-fg-4">{process.pid}</td>
					<td class="{CELL} truncate max-sm:hidden">{process.user}</td>
					<td class="{CELL} truncate !text-fg" title={process.command}>{process.command}</td>
					<td class="{CELL} tabular-nums max-sm:hidden">{process.elapsed}</td>
					<td class="{CELL} text-right tabular-nums">{process.memory}</td>
					{#if onkill}
						<td class="px-[6px] py-[4px] text-right align-middle">
							<button
								type="button"
								disabled={busy !== null}
								aria-label={`Kill process ${process.pid}`}
								class="inline-flex items-center gap-[5px] rounded-[6px] border border-red-tint/40 bg-transparent px-[8px] py-[3px] text-[11px] text-red-text transition-colors duration-100 hover:bg-red-tint/10 disabled:opacity-55"
								onclick={() => onkill(process)}
							>
								{#if busy === process.pid}<Spinner size={9} tone="current" />{/if}Kill
							</button>
						</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
