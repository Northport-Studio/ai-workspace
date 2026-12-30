<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface FirstRunRow {
		id: string;
		title: string;
		text: string;
		icon: IconName;
		/** Done: what it is ("northport-gpu-01", "Claude Code"). */
		done?: string | null;
		/** Not done: the button. */
		action?: string;
		/** Being opened. */
		busy?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The first run of a workspace: three things before anything can start. Stateless; a done row says what it is, and only
	 * the first open row has the primary button.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Logo from "../Logo.svelte";

	interface Props {
		rows: FirstRunRow[];
		onaction?: (id: string) => void;
		/** "Not now": Home without it. */
		onlater?: () => void;
		later?: boolean;
	}

	let { rows, onaction, onlater, later = false }: Props = $props();
	const next = $derived(rows.find((row) => !row.done)?.id ?? null);
</script>

<section class="flex w-full min-w-0 flex-col gap-6" aria-labelledby="first-run-title" data-first-run>
	<Logo size={22} />
	<h1 id="first-run-title" class="m-0 text-h1 font-bold text-fg">Three things, then you can start</h1>
	<ul class="m-0 flex min-w-0 list-none flex-col divide-y divide-line p-card p-0">
		{#each rows as row (row.id)}
			<li class="flex min-h-[76px] min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-first-run-row={row.id} data-done={row.done ? "" : undefined}>
				<Icon name={row.icon} size={20} class="flex-none text-fg" />
				<span class="flex min-w-[160px] flex-1 flex-col gap-0.5">
					<span class="text-(length:--text-md)/(--lh) font-medium text-fg">{row.title}</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{row.text}</span>
				</span>
				{#if row.done}
					<span class="inline-flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) font-medium text-ok-text" data-first-run-done><Icon name="circle-check" size={16} class="flex-none" /><span class="min-w-0 truncate">{row.done}</span></span>
				{:else if row.action}
					<span class="flex-none"><Button variant={row.id === next ? "primary" : "secondary"} size={row.id === next ? "md" : "sm"} loading={row.busy} onclick={() => onaction?.(row.id)}>{row.action}</Button></span>
				{/if}
			</li>
		{/each}
	</ul>
	{#if later}<span class="self-start" data-first-run-later><Button variant="ghost" size="sm" onclick={onlater}>Not now</Button></span>{/if}
</section>
