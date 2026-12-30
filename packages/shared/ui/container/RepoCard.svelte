<script lang="ts">
	/*
	 * One worktree of a project with several: its number in the deploy order, its name, what changed and how far it
	 * got. The number and "Deploys first" are the order they merge in. Picking one scopes Changes to it.
	 */
	import Status from "../Status.svelte";
	import type { StatusTone } from "../Status.svelte";

	interface Props {
		number: number;
		name: string;
		additions: number;
		deletions: number;
		/** "Deploys first", or "2nd" where room is short. */
		order: string;
		status?: { label: string; tone: StatusTone };
		selected?: boolean;
		onselect?: () => void;
		data?: Record<string, string | undefined>;
	}

	let { number, name, additions, deletions, order, status, selected = false, onselect, data = {} }: Props = $props();
</script>

<button type="button" aria-pressed={selected} class={["flex w-full min-w-0 cursor-grab flex-col gap-1 rounded-(--r-3) border border-line p-2.5 text-left transition-colors duration-100 active:cursor-grabbing", selected ? "bg-(--press)" : "bg-(--panel) hover:bg-(--hover)"]} onclick={() => onselect?.()} data-repo-card={name} {...data}>
	<span class="flex min-w-0 items-center gap-2">
		<span class="grid size-5 flex-none place-items-center rounded-full border border-line-strong text-(length:--text-sm)/(--lh) font-medium tabular-nums text-fg" data-repo-number>{number}</span>
		<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg" title={name}>{name}</span>
	</span>
	<span class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh)">
		<span class="flex-none font-mono tabular-nums"><span class="text-ok-text">+{additions}</span> <span class="text-danger-text">-{deletions}</span></span>
		<span class="min-w-0 flex-1 truncate text-right text-(--text-2)" data-repo-order>{order}</span>
	</span>
	{#if status}<span class="flex min-w-0 text-(length:--text-sm)/(--lh)"><Status variant="plain" label={status.label} tone={status.tone} /></span>{/if}
</button>
