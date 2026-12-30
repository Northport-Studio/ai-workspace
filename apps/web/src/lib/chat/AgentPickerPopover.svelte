<script lang="ts">
	/** The agent, model and effort picker, hung off a composer's model pill. */
	import { goto } from "$app/navigation";
	import { modelRows, modelValue, Picker, Popover, Segmented } from "@yard/shared/ui";
	import type { AgentChoiceState } from "./agent-choice.svelte.ts";

	interface Props {
		agent: AgentChoiceState;
		anchor: HTMLElement;
		onclose: () => void;
	}

	let { agent, anchor, onclose }: Props = $props();
	const rowOf = (value: string) => agent.agents.flatMap((a) => a.models.map((m) => ({ value: modelValue(a.id, m.id), agent: a.id, model: m.id }))).find((row) => row.value === value);
</script>

<Popover {anchor} placement="top-start" width={280} padding={0} label="Agent and model" {onclose}>
	<div data-chat-picker>
		<Picker
			inline
			label="Agent and model"
			items={modelRows(agent.agents)}
			value={modelValue(agent.provider ?? "", agent.model)}
			onchange={(value) => {
				const row = rowOf(value);
				if (row) agent.select(row.agent, row.model);
				onclose();
			}}
		>
			{#snippet groupAside(group)}
				{#if agent.agents.find((a) => a.label === group)?.connected === false}
					<span class="flex-none font-normal">Not connected</span>
					<button
						type="button"
						class="min-h-6 rounded-(--r-2) border-none bg-transparent px-1 font-medium text-accent-text hover:bg-(--hover)"
						onclick={() => {
							onclose();
							void goto("/account#agents");
						}}>Connect</button
					>
				{/if}
			{/snippet}
			{#snippet footer()}
				<!-- Agents without effort levels (Cursor) have no such row. -->
				{#if agent.efforts.length}
					<div class="flex items-center gap-2.5 border-t border-line px-3 py-2" data-chat-picker-effort>
						<span class="flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">Effort</span>
						<Segmented size="sm" label="Effort" items={agent.efforts.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }))} value={agent.effort} onchange={(value) => agent.setEffort(value)} />
					</div>
				{/if}
			{/snippet}
		</Picker>
	</div>
</Popover>
