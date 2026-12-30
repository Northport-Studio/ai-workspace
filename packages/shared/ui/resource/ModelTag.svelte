<script lang="ts">
	/* Who answered: the agent's logo and name, and the model and effort as a wash. What is unknown is left out. */
	import AgentLogo from "./AgentLogo.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		provider: string;
		/** What the agent is called: "Claude". */
		name: string;
		/** "Opus 5.5". */
		model?: string | null;
		/** "high". */
		effort?: string | null;
		class?: string;
	}

	let { provider, name, model, effort, class: klass = "" }: Props = $props();
	const detail = $derived([model, effort ? `${effort} effort` : null].filter(Boolean).join(", "));
</script>

<span class={cx("inline-flex min-w-0 max-w-full items-center gap-2 text-(length:--text-sm)/(--lh)", klass)} data-model-tag>
	<AgentLogo {provider} size={18} label={name} />
	<span class="flex-none font-medium text-fg">{name}</span>
	{#if detail}<span class="min-w-0 truncate rounded-(--r-2) bg-accent-subtle px-2 py-0.5 font-medium text-fg">{detail}</span>{/if}
</span>
