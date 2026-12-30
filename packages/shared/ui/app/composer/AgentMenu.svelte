<script lang="ts">
	/*
	 * Who works on it: the composer's agent menu. A row per agent with its mark and the model it runs, ticked when it
	 * works on this; an agent with no account says so and offers Connect. Under them the ticked agent's models and
	 * effort. With `multiple`, several can be ticked (the menu stays open while ticking) and "Who does what" says how
	 * they share the work. Stateless: the host keeps the choice.
	 */
	import { cx } from "../../cx.ts";
	import Icon from "../../Icon.svelte";
	import Menu from "../../controls/Menu.svelte";
	import AgentLogo from "../../resource/AgentLogo.svelte";
	import type { PickerAgent } from "../../resource/picker-rows.ts";

	interface Props {
		anchor: HTMLElement | null;
		agents: PickerAgent[];
		/** The ticked agents, the one that builds first. */
		selected: string[];
		/** The model of the first ticked agent. */
		model: string;
		/** Effort levels of the first ticked agent; none, no effort row. */
		efforts?: string[];
		effort?: string;
		/** Several agents may be ticked. */
		multiple?: boolean;
		/** With two or more ticked: how they share it ("Claude Code builds, Codex reviews"), and Change. */
		roles?: { text: string; onchange?: () => void } | null;
		/** An agent (and, from the model rows, its model) was picked. */
		onpick: (agent: string, model?: string) => void;
		/** With `multiple`: an agent was ticked or unticked. */
		ontoggle?: (agent: string) => void;
		oneffort?: (effort: string) => void;
		/** Connect an agent that has no account here. */
		onconnect: (agent: string) => void;
		onclose: () => void;
	}

	let { anchor, agents, selected, model, efforts = [], effort = "", multiple = false, roles = null, onpick, ontoggle, oneffort, onconnect, onclose }: Props = $props();

	const lead = $derived(agents.find((agent) => agent.id === selected[0]));
	const modelOf = (agent: PickerAgent) => (agent.id === lead?.id ? agent.models.find((m) => m.id === model) : undefined) ?? agent.models[0];
	const row = "flex min-h-9 w-full items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) focus-visible:bg-(--hover) focus-visible:-outline-offset-2 max-sm:min-h-11";
	const head = "m-0 px-2 pb-1 pt-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)";
	const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
</script>

<Menu {anchor} placement="bottom-start" width={360} label="Who works on it" {onclose} data={{ "data-chat-picker": "", "data-agent-menu": "" }}>
	<p class={head} role="presentation">Who works on it</p>
	{#each agents as agent (agent.id)}
		{#if agent.connected}
			{@const on = selected.includes(agent.id)}
			<button
				type="button"
				role="menuitemcheckbox"
				aria-checked={on}
				class={row}
				data-agent-row={agent.id}
				onclick={(event) => {
					if (multiple && ontoggle) {
						event.stopPropagation();
						ontoggle(agent.id);
					} else onpick(agent.id);
				}}
			>
				<span class={cx("grid size-4 flex-none place-items-center rounded-check border-[1.5px]", on ? "border-accent-text bg-accent-text text-bg" : "border-(--text-2) bg-(--panel)")} aria-hidden="true">{#if on}<Icon name="check" size={12} />{/if}</span>
				<AgentLogo provider={agent.id} size={16} label={agent.label} />
				<span class="min-w-0 flex-1 truncate">{agent.label}</span>
				{#if modelOf(agent)}<span class="flex-none text-(--text-2)">{modelOf(agent)!.label}</span>{/if}
			</button>
		{:else}
			<button type="button" role="menuitem" class={row} data-agent-connect={agent.id} onclick={() => onconnect(agent.id)}>
				<Icon name="plus" size={16} class="flex-none" />
				<span class="min-w-0 flex-1 truncate">Connect {agent.label}</span>
				<span class="flex-none text-(--text-2)">Not connected</span>
			</button>
		{/if}
	{/each}
	{#if lead && lead.models.length > 1}
		<hr class="mx-0 my-2 border-0 border-t border-line" />
		<p class={head} role="presentation">{lead.label} runs</p>
		{#each lead.models as option (option.id)}
			<button type="button" role="menuitemradio" aria-checked={option.id === modelOf(lead)?.id} class={cx(row, option.id === modelOf(lead)?.id && "bg-(--press)")} data-model-row="" data-model-agent={lead.label} onclick={() => onpick(lead.id, option.id)}>
				<span class="min-w-0 flex-1 truncate">{option.label}</span>
				{#if option.hint}<span class="flex-none text-(--text-2)">{option.hint}</span>{/if}
				<span class="grid w-4 flex-none place-items-center text-accent-text" aria-hidden="true">{#if option.id === modelOf(lead)?.id}<Icon name="check" size={16} />{/if}</span>
			</button>
		{/each}
	{/if}
	{#if efforts.length && oneffort}
		<div class="flex items-center gap-1 px-2 pt-1" role="group" aria-label="Effort" data-chat-picker-effort>
			<span class="flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">Effort</span>
			{#each efforts as value (value)}
				<button type="button" role="menuitemradio" aria-checked={value === effort} class={cx("h-8 rounded-(--r-2) border px-2 text-(length:--text-sm)/(--lh) transition-colors duration-150", value === effort ? "border-(--text-2) bg-(--press) text-fg" : "border-transparent bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg")} onclick={(event) => (event.stopPropagation(), oneffort(value))}>{capital(value)}</button>
			{/each}
		</div>
	{/if}
	{#if roles && selected.length > 1}
		<hr class="mx-0 my-2 border-0 border-t border-line" />
		<p class={head} role="presentation">Who does what</p>
		<button type="button" role="menuitem" class={row} data-agent-roles onclick={() => roles.onchange?.()}>
			<span class="min-w-0 flex-1">{roles.text}</span>
			{#if roles.onchange}<span class="flex-none text-(--text-2)">Change</span>{/if}
		</button>
	{/if}
	<p class="m-0 px-2 pb-1 pt-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Arrow keys move, {multiple ? "Space ticks" : "Enter picks"}, Esc closes.</p>
</Menu>
