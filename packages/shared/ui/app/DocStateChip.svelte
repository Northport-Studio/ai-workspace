<script lang="ts">
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Status from "../Status.svelte";
	import { DOC_STATE_INFO, type DocState } from "./doc-state.ts";

	interface Props {
		/** The doc's one state, from `docState`. */
		state: DocState;
		/** Working: the step the agent is on, shown after the chip ("Step 2 of 4 · writing the parser"). */
		step?: string;
		/** Working: stops the agent. The Stop button shows only when it is given. */
		onstop?: () => void;
		/** `chip` on a doc's head or a card, `plain` in a list row. */
		variant?: "chip" | "plain";
		class?: string;
	}

	let { state, step, onstop, variant = "chip", class: klass }: Props = $props();
	const info = $derived(DOC_STATE_INFO[state]);
</script>

<span class={["inline-flex min-w-0 items-center gap-2", klass]} data-doc-state={state}>
	<Status label={info.label} tone={info.tone} {variant} title={info.legend} />
	{#if state === "working" && step}
		<span class="min-w-0 truncate text-xs text-fg-muted" title={step}>{step}</span>
	{/if}
	{#if state === "working" && onstop}
		<IconButton label="Stop" size={24} variant="bare" onclick={() => onstop()}><Icon name="stop" size={14} /></IconButton>
	{/if}
</span>
