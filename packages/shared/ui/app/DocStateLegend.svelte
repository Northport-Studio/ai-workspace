<script lang="ts">
	import Status from "../Status.svelte";
	import { DOC_STATES, DOC_STATE_INFO, type DocState } from "./doc-state.ts";

	interface Props {
		/** The states to explain, in this order; all nine by default. */
		states?: readonly DocState[];
		/** Marks the state the doc is in now. */
		current?: DocState;
		class?: string;
	}

	let { states = DOC_STATES, current, class: klass }: Props = $props();
</script>

<dl class={["grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-sm", klass]} aria-label="Doc states">
	{#each states as s (s)}
		<dt class={["justify-self-start", current && current !== s && "opacity-60"]} aria-current={current === s ? "true" : undefined}>
			<Status label={DOC_STATE_INFO[s].label} tone={DOC_STATE_INFO[s].tone} />
		</dt>
		<dd class="text-fg-muted">{DOC_STATE_INFO[s].legend}</dd>
	{/each}
</dl>
