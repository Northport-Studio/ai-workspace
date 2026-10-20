<script lang="ts" module>
	/** `ask`: every open decision waits for the person. `autopilot`: the agent decides and writes each assumption down. */
	export type GoalAutonomyValue = "ask" | "autopilot";
</script>

<script lang="ts">
	/* Goal mode's autonomy, on the right of the mode row: "Ask me before deciding" or "Autopilot". */
	import Icon from "../../Icon.svelte";
	import type { IconName } from "../../icons.ts";
	import Menu from "../../controls/Menu.svelte";
	import MenuItem from "../../controls/MenuItem.svelte";

	interface Props {
		value: GoalAutonomyValue;
		onchange: (value: GoalAutonomyValue) => void;
		disabled?: boolean;
	}

	let { value, onchange, disabled = false }: Props = $props();
	let anchor = $state<HTMLElement | null>(null);

	const OPTIONS: { value: GoalAutonomyValue; label: string; hint: string; icon: IconName }[] = [
		{ value: "ask", label: "Ask me before deciding", hint: "Every open decision waits for you", icon: "question" },
		{ value: "autopilot", label: "Autopilot", hint: "Decides on its own and writes each assumption down; still asks for what is listed above", icon: "steer" },
	];
	const current = $derived(OPTIONS.find((option) => option.value === value) ?? OPTIONS[0]!);
</script>

<button
	type="button"
	aria-haspopup="menu"
	aria-expanded={!!anchor}
	{disabled}
	title="How the goal agent decides"
	class="inline-flex h-9 min-w-0 max-w-full flex-none items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-small text-fg enabled:hover:bg-surface-hover"
	data-goal-autonomy={current.value}
	onclick={(event) => (anchor = anchor ? null : event.currentTarget)}
>
	<Icon name={current.icon} size={14} class="flex-none text-fg-muted" /><span class="min-w-0 truncate">{current.label}</span><Icon name="chevron-down" size={14} class="flex-none text-fg-muted" />
</button>
{#if anchor}
	<Menu {anchor} placement="top-end" width={320} label="How the goal agent decides" onclose={() => (anchor = null)}>
		{#each OPTIONS as option (option.value)}
			<MenuItem checked={option.value === current.value} onselect={() => ((anchor = null), onchange(option.value))}>
				{#snippet leading()}<Icon name={option.icon} size={16} class="flex-none self-start pt-0.5 text-fg-muted" />{/snippet}
				<span class="flex flex-col" data-goal-autonomy-option={option.value}>
					<span>{option.label}</span>
					<span class="text-small text-fg-muted">{option.hint}</span>
				</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}
