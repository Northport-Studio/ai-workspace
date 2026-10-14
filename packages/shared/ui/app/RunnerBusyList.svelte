<script lang="ts" module>
	/** One thing running on a runner that an update stops: where it is, what it is, and for how long it has run. */
	export interface RunnerBusyRow {
		/** The project, or the workspace for its own chat or terminal. */
		title: string;
		/** `Agent turn`, `Terminal`, `Background work`, … */
		what: string;
		/** `for 4 min`. */
		since: string;
		/** Where its chat is (the project, or the workspace), when known: the title links there. */
		href?: string;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		rows: RunnerBusyRow[];
		/** Running in workspaces the person cannot see: only counted. */
		hidden?: number;
	}

	let { rows, hidden = 0 }: Props = $props();
</script>

<!-- What an update stops, in the confirmation before it. -->
<ul class="m-0 flex max-h-[240px] list-none flex-col gap-1 overflow-y-auto p-0" aria-label="What stops" data-runner-busy-list>
	{#each rows as row, i (i)}
		<li class="flex min-h-10 items-center gap-2.5 rounded-control bg-bg-subtle px-2.5 py-1.5" data-runner-busy-row={row.what}>
			<Icon name={row.what === "Agent turn" ? "chat" : row.what === "Terminal" ? "terminal" : row.what === "Background work" ? "activity" : "file"} size={16} class="flex-none text-fg-muted" />
			<span class="flex min-w-0 flex-1 flex-col">
				{#if row.href}
					<a class="min-w-0 truncate text-body text-fg underline decoration-line underline-offset-2 hover:decoration-fg-muted" href={row.href} data-runner-busy-link>{row.title}</a>
				{:else}
					<span class="min-w-0 truncate text-body text-fg">{row.title}</span>
				{/if}
				<span class="text-small text-fg-muted">{row.what}, {row.since}</span>
			</span>
		</li>
	{/each}
	{#if hidden > 0}
		<li class="px-2.5 py-1 text-small text-fg-muted" data-runner-busy-hidden>{hidden === 1 ? "1 more thing" : `${hidden} more things`} in workspaces you cannot see.</li>
	{/if}
</ul>
