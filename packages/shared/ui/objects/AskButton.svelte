<script lang="ts">
	import type { HTMLButtonAttributes } from "svelte/elements";
	import AgentMark from "./AgentMark.svelte";
	import { agentMarkFor, agentName } from "./agent-mark.ts";

	/** "Ask Claude" in a header (Pane's `.p-ask`): opens the agent panel; Cmd or Ctrl+J presses it from anywhere. */
	interface Props extends Omit<HTMLButtonAttributes, "class"> {
		/** The agent's provider id from the catalog. */
		agent?: string;
		label?: string;
		/** The panel it opens is open. */
		pressed?: boolean;
		/** The shortcut's text on the key cap. */
		shortcut?: string;
		onpress?: () => void;
		class?: string;
	}

	let { agent = "claude", label, pressed, shortcut = "⌘J", onpress, class: klass = "", ...rest }: Props = $props();

	function onkeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
			e.preventDefault();
			onpress?.();
		}
	}
</script>

<svelte:window {onkeydown} />

<button {...rest} type="button" class={["p-btn ghost p-ask", klass]} aria-pressed={pressed} onclick={onpress}>
	<AgentMark {...agentMarkFor(agent)} size="sm" />{label ?? `Ask ${agentName(agent)}`}<kbd class="p-kbd">{shortcut}</kbd>
</button>
