<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import type { AgentMarkData } from "./types.ts";

	/**
	 * An agent's mark (Pane's `.p-avatar.agent`): data, not a fixed list of agents. `agentMarkFor(provider)` builds one
	 * from the agent catalog; an agent it does not know gets a colour from data too.
	 */
	interface Props extends AgentMarkData, Omit<HTMLAttributes<HTMLSpanElement>, "class"> {
		size?: "sm" | "md" | "lg" | "xl";
		class?: string;
	}

	let { label, bg, fg, icon, size = "md", class: klass = "", ...rest }: Props = $props();
</script>

<span {...rest} class={["p-avatar", "agent", size !== "md" && size, klass]} style:--ag-bg={bg} style:--ag-fg={fg}
	>{#if icon}<Icon name={icon} class="p-i xs" />{:else}{label}{/if}</span
>
