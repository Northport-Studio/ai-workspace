<script lang="ts">
	/*
	 * What an agent found when it looked at a failed run: "<agent> looked at it", its words, and the two ways on: Let the
	 * agent fix it (the fix comes back as a proposed version) or Edit myself (the action's editor). `text` keeps its
	 * `code` spans: what is between backticks is drawn as code.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		agent: string;
		text: string;
		/** A version the agent proposed for it already. */
		proposed?: string | null;
		canEdit?: boolean;
		onfix: () => void;
		onedit: () => void;
	}

	let { agent, text, proposed = null, canEdit = true, onfix, onedit }: Props = $props();

	const parts = $derived(text.split(/(`[^`]+`)/g).map((part) => (part.startsWith("`") && part.endsWith("`") && part.length > 1 ? { code: true, text: part.slice(1, -1) } : { code: false, text: part })));
</script>

<section class="flex min-w-0 flex-col p-card" data-action-diagnosis>
	<h3 class="m-0 flex items-center gap-2 border-b border-line px-4 py-3 text-(length:--text-md)/(--lh) font-semibold"><Icon name="message-square" size={16} class="flex-none" />{agent} looked at it</h3>
	<div class="flex min-w-0 flex-col gap-3 px-4 py-3">
		<p class="m-0 min-w-0 whitespace-pre-line break-words text-(length:--text-md)/(--lh) leading-relaxed">{#each parts as part, i (i)}{#if part.code}<code class="rounded-(--r-2) border border-line bg-bg-subtle px-1 font-mono text-(length:--text-sm)/(--lh)">{part.text}</code>{:else}{part.text}{/if}{/each}</p>
		{#if proposed}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{proposed}</p>{/if}
		<div class="flex flex-wrap gap-2">
			<Button variant="primary" size="sm" disabled={!canEdit} onclick={onfix}><Icon name="message-square" size={14} />Let the agent fix it</Button>
			<Button variant="secondary" size="sm" disabled={!canEdit} onclick={onedit}><Icon name="pencil" size={14} />Edit myself</Button>
		</div>
	</div>
</section>
