<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		name: string;
		blockCount: number;
		/** The workspace canvas (not a container) is the current view. */
		active: boolean;
		/** How many of the workspace's chat agents are running: the row says so, as a project row does for its agent. */
		running?: number;
		/** While one runs: the step it is on, or the one it finished last ("Reading schema.ts"). */
		activity?: string | null;
		onselect: () => void;
	}

	let { name, blockCount, active, running = 0, activity = null, onselect }: Props = $props();

	const working = $derived(running > 0 ? (running === 1 ? "Agent working" : `${running} agents working`) : null);
</script>

<!-- Bordered like the project rows under it, so it reads as one more place to go; away from the canvas a chevron says it leads there. -->
<button
	type="button"
	onclick={onselect}
	aria-current={active ? "page" : undefined}
	title={active ? undefined : "Open the workspace canvas"}
	class={cx(
		"group flex w-full flex-none items-center gap-[9px] rounded-[9px] border p-[8px] text-left text-fg transition-colors duration-100",
		active ? "border-accent/40 bg-accent/13" : "border-line-dim bg-transparent hover:border-line-2 hover:bg-white/4",
	)}
>
	<Avatar {name} square accent letters={1} size={22} class="!text-[11px]" />
	<span class="flex min-w-0 flex-1 flex-col">
		<span class="flex min-w-0 items-center gap-[7px]">
			{#if working}<StatusDot tone="accent" size={7} halo label="workspace agent running" />{/if}
			<span class="min-w-0 truncate text-[13px] font-semibold">{name}</span>
		</span>
		{#if working}
			<span class="truncate text-[11px] text-fg-4" title={activity ? `${working} · ${activity}` : working} data-workspace-agent={running}><span class="text-accent-text">{working}</span>{#if activity}{" · "}{activity}{/if}</span>
		{:else}
			<span class="truncate text-[11px] text-fg-4">Workspace canvas · {blockCount} {blockCount === 1 ? "block" : "blocks"}</span>
		{/if}
	</span>
	{#if !active}
		<Icon name="chevron-right" size={14} class="flex-none text-fg-4 transition-[color,translate] duration-100 group-hover:translate-x-[2px] group-hover:text-fg" />
	{/if}
</button>
