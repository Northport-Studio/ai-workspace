<script lang="ts">
	import type { ComponentProps } from "svelte";
	import { AgentMark, agentMarkFor, agentName, Count, Icon } from "@yard/shared/ui";
	import Bell from "./Bell.svelte";
	import type { TopbarAction } from "./panel/slots.svelte.ts";
	import Presence from "./Presence.svelte";

	/**
	 * The shell's actions (plan F39), at the right end of the tab strip: the `topbar.action` slot, who else is here, the
	 * bell, Comments, Share, Ask and the right panel's toggle. Where the page is, the tab and the sidebar already say;
	 * Invite and light or dark are in the org menu. Ask's key is the registry's (`ask`), not this button's.
	 */
	interface Props {
		people: ComponentProps<typeof Presence>["people"];
		bell: ComponentProps<typeof Bell>;
		agent: string;
		askOpen: boolean;
		askKeys?: string;
		onask: () => void;
		panelOpen: boolean;
		panelKeys?: string;
		onpanel: () => void;
		onshare: () => void;
		/** The `topbar.action` slot. */
		slotActions?: readonly TopbarAction[];
		/** The page's object has comments: the button opens them in the right panel. */
		comments?: { count: number; open: boolean; onpress: () => void } | null;
	}

	let { people, bell, agent, askOpen, askKeys, onask, panelOpen, panelKeys, onpanel, onshare, slotActions = [], comments = null }: Props = $props();
</script>

<div class="shell-top" data-mount="top">
	{#each slotActions as action (action.key)}
		<button type="button" class="p-ib" aria-label={action.label} data-tip={action.label} aria-pressed={action.pressed} onclick={action.onpress}><Icon name={action.icon} class="p-i" /></button>
	{/each}
	<Presence {people} />
	<Bell {...bell} />
	{#if comments}
		<button type="button" class={comments.count ? "p-btn ghost sm" : "p-ib"} aria-label={comments.count ? `Comments, ${comments.count}` : "Comments"} aria-pressed={comments.open} data-tip="Comments" onclick={comments.onpress} data-shell="comments"><Icon name="message-square" class="p-i" />{#if comments.count}<Count value={comments.count} tone="muted" />{/if}</button>
	{/if}
	<button type="button" class="p-ib" aria-label="Share" data-tip="Share" onclick={onshare} data-shell="share"><Icon name="share-2" class="p-i" /></button>
	<button type="button" class="p-btn ghost sm p-ask" aria-pressed={askOpen} aria-keyshortcuts={askKeys} data-tip="Ask about what is on this page" data-tip-kbd={askKeys} onclick={onask} data-shell="ask">
		<AgentMark {...agentMarkFor(agent)} size="sm" /><span class="ask-label">Ask {agentName(agent)}</span>
	</button>
	<button type="button" class="p-ib" aria-label="Toggle right panel" data-tip="Right panel" data-tip-kbd={panelKeys} aria-pressed={panelOpen} onclick={onpanel} data-shell="panel-toggle"><Icon name="panel-right" class="p-i" /></button>
</div>

<style>
	.shell-top {
		display: flex;
		align-items: center;
		gap: 2px;
		flex: none;
		padding-left: var(--s1);
	}
	@media (max-width: 900px) {
		.ask-label {
			display: none;
		}
	}
</style>
