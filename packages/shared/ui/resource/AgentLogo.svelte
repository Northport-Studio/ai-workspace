<script lang="ts">
	/* An agent's mark. The picker names the model; the logo says the agent. An agent with no mark yet gets a plain one. */
	import Icon from "../Icon.svelte";
	import { AGENT_LOGOS } from "./agent-logos.ts";

	interface Props {
		/** A provider of the agent catalog: `claude`, `codex`, `cursor`, `grok`, `gemini`. */
		provider: string;
		size?: number;
		/** Its name, when the agent is named differently here; else the provider's. */
		label?: string;
		class?: string;
	}

	let { provider, size = 20, label, class: klass = "" }: Props = $props();
	const mark = $derived(AGENT_LOGOS[provider]);
</script>

{#if mark}
	<svg class={klass} width={size} height={size} viewBox="0 0 24 24" style="fill:{mark.color};flex:none" role="img" aria-label={label ?? mark.name} data-tip={label ?? mark.name} data-agent-logo={provider}>
		<path d={mark.path} />
	</svg>
{:else}
	<Icon name="circle" {size} label={label ?? provider} class={klass} />
{/if}
