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

	const HEAD = "h-11 px-3 text-left text-(length:--text-sm)/(--lh) font-medium text-(--text-2)";
	const CELL = "h-11 px-3 py-2 align-middle text-(length:--text-sm)/(--lh) text-(--text-2)";
</script>

<!-- What runs inside one container. Narrow windows keep the pid, the command and the button. -->
<div class="min-w-0 overflow-hidden rounded-(--r-3) border border-line" data-process-table>
	<table class="w-full table-fixed border-collapse">
		<thead class="bg-(--panel)">
			<tr>
				<th scope="col" class="{HEAD} w-[72px]">PID</th>
				<th scope="col" class="{HEAD} w-[96px] max-sm:hidden">User</th>
				<th scope="col" class={HEAD}>Command</th>
				<th scope="col" class="{HEAD} w-[104px] max-sm:hidden">Elapsed</th>
				<th scope="col" class="{HEAD} w-[96px] !text-right">Memory</th>
				{#if onkill}<th scope="col" class="{HEAD} w-[76px]"><span class="sr-only">Actions</span></th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each processes as process (process.pid)}
				<tr class="border-t border-line" data-process={process.pid}>
					<td class="{CELL} tabular-nums text-(--text-2)">{process.pid}</td>
					<td class="{CELL} truncate max-sm:hidden">{process.user}</td>
					<td class="{CELL} truncate font-mono !text-fg" title={process.command}>{process.command}</td>
					<td class="{CELL} tabular-nums max-sm:hidden">{process.elapsed}</td>
					<td class="{CELL} text-right tabular-nums">{process.memory}</td>
					{#if onkill}
						<td class="px-2 py-1.5 text-right align-middle">
							<button
								type="button"
								disabled={busy !== null}
								aria-label={`Kill process ${process.pid}`}
								class="inline-flex h-8 items-center gap-1.5 rounded-(--r-2) border border-danger bg-transparent px-3 text-(length:--text-sm)/(--lh) font-medium text-danger-text transition-colors duration-150 hover:bg-danger-bg disabled:opacity-55"
								onclick={() => onkill(process)}
							>
								{#if busy === process.pid}<Spinner size={12} tone="current" />{/if}Kill
							</button>
						</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
