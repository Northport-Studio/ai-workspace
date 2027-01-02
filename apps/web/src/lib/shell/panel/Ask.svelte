<script lang="ts">
	import { tick, untrack } from "svelte";
	import { Icon, IconButton, LookingAtRow, agentName } from "@yard/shared/ui";
	import type { AskSession } from "#lib/ask/ask-panel.svelte.ts";
	import AgentDm from "#lib/chat-web/AgentDm.svelte";

	/**
	 * The right panel's Ask tab (plan F39, W39): a chat with the person's agent in the project's folder, the same as
	 * one of Chat's, with "Looking at" chips over the composer (the page's object and what the page registered with
	 * `askContext`, each removable for the next question).
	 */
	interface Props {
		ask: AskSession;
		/** Bumped to put the keyboard in the composer. */
		focus: number;
		/** The place in view: another project shows its own chat. */
		place: string;
	}

	let { ask, focus, place }: Props = $props();

	// ui-state: the panel, to focus its composer
	let root = $state<HTMLElement | null>(null);

	$effect(() => {
		void place;
		untrack(() => void ask.show());
	});
	$effect(() => {
		if (focus > 0) void tick().then(() => root?.querySelector<HTMLTextAreaElement>("textarea")?.focus());
	});
</script>

<div class="wrap" bind:this={root} data-panel="ask">
	<AgentDm
		dm={ask.dm}
		panel
		intro="{agentName(ask.agent)} works in this project's folder: it can answer, change things itself, or make an item when the work needs one."
	>
		{#snippet actions()}
			{#if ask.dm.chatId}<IconButton label="Open in Chat" onclick={() => ask.openInChat()} data-ask="open-in-chat"><Icon name="maximize-2" size={16} /></IconButton>{/if}
		{/snippet}
		{#snippet above()}<LookingAtRow chips={ask.chips()} ondrop={(ref) => ask.registry.drop(ref)} onrestore={(ref) => ask.registry.restore(ref)} />{/snippet}
	</AgentDm>
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
	}
</style>
