<script lang="ts">
	import { AgentMark, agentMarkFor } from "@yard/shared/ui";

	interface Props {
		/** A provider of the agent catalog, or any other id: an unknown one gets a colour from data. */
		agent: string;
		size: "sm" | "md" | "lg" | "xl";
	}

	let { agent, size }: Props = $props();
</script>

<AgentMark {...agentMarkFor(agent)} {size} />
