<script lang="ts">
	/** The agent, model and effort picker, hung off a composer's model pill. */
	import { goto } from "$app/navigation";
	import { ModelPicker, Popover } from "@yard/shared/ui";
	import type { AgentChoiceState } from "./agent-choice.svelte.ts";

	interface Props {
		agent: AgentChoiceState;
		anchor: HTMLElement;
		onclose: () => void;
	}

	let { agent, anchor, onclose }: Props = $props();
</script>

<Popover {anchor} placement="top-start" width={280} padding={0} label="Agent and model" {onclose}>
	<div data-chat-picker>
		<ModelPicker
			agents={agent.agents}
			agent={agent.provider ?? ""}
			model={agent.model}
			effort={agent.effort}
			efforts={agent.efforts}
			onselect={(provider, model) => {
				agent.select(provider, model);
				onclose();
			}}
			oneffort={(effort) => agent.setEffort(effort)}
			onconnect={() => {
				onclose();
				void goto("/account#agents");
			}}
		/>
	</div>
</Popover>
