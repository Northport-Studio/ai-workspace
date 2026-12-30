<script lang="ts">
	/*
	 * "This could be a mod" under an agent's reply (prototype "mod-suggest"): how often it was asked, what the mod would
	 * do and add, whom it is for and whose key it uses, then Make the mod, Just for me, Not now and Never for <topic>.
	 * The system is `ModSuggestions` (mod-suggest.svelte.ts).
	 */
	import { Button, Icon, Tag } from "@yard/shared/ui";
	import { countText, forLine, topicOf, type ModAction } from "./mod-suggest.svelte.ts";

	interface Props {
		action: ModAction;
		orgName: string | null;
		/** False for viewers: the card says what is offered, without buttons. */
		canAct: boolean;
		onmake: () => void;
		onme: () => void;
		onlater: () => void;
		onnever: () => void;
	}

	let { action, orgName, canAct, onmake, onme, onlater, onnever }: Props = $props();

	const times = $derived(countText(action.count));
	const line = $derived(forLine(action, orgName));
</script>

<div class="flex flex-col gap-2 rounded-(--r-3) border border-accent bg-(--panel) px-3.5 py-2.5" data-mod-suggest>
	<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh)">
		<Icon name="pencil" size={14} class="flex-none" />
		<span class="font-bold text-fg">This could be a mod</span>
		<span class="ml-auto truncate text-(--text-2)" data-mod-suggest-count>suggested{times ? ` · ${times}` : ""}</span>
	</div>
	<p class="whitespace-pre-line text-(length:--text-sm)/(--lh) text-fg">{action.what}</p>
	{#if action.parts.length}
		<div class="flex flex-wrap gap-1.5" data-mod-suggest-parts>
			{#each action.parts as part, i (i)}<Tag>{part}</Tag>{/each}
		</div>
	{/if}
	<p class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-mod-suggest-for>
		For <span class="font-semibold text-fg">{line.who}</span>{line.rest ? ` · ${line.rest}` : ""}
	</p>
	{#if canAct}
		<div class="flex flex-wrap items-center gap-2">
			<Button variant="primary" size="sm" onclick={onmake} data-mod-suggest-action="make">Make the mod</Button>
			{#if action.for !== "user"}<Button variant="secondary" size="sm" onclick={onme} data-mod-suggest-action="me">Just for me</Button>{/if}
			<Button variant="secondary" size="sm" onclick={onlater} data-mod-suggest-action="later" title="Hide it, and the agent does not suggest it again this week">Not now</Button>
			<Button variant="secondary" size="sm" onclick={onnever} data-mod-suggest-action="never" title="The agent stops suggesting mods about this">Never for {topicOf(action)}</Button>
		</div>
	{:else}
		<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">Someone who can write in this chat can make it.</p>
	{/if}
</div>
