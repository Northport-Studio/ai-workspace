<script lang="ts">
	import type { ComponentProps, Snippet } from "svelte";
	import { AgentMark, agentMarkFor, agentName, Banner, Button, Icon } from "@yard/shared/ui";
	import Bell from "./Bell.svelte";
	import Breadcrumbs from "./Breadcrumbs.svelte";
	import type { ShellCrumb } from "./panel/crumbs.ts";
	import type { TopbarAction } from "./panel/slots.svelte.ts";
	import Presence from "./Presence.svelte";

	/**
	 * The shell's top bar (plan F39, Pane's `.p-main-head`): where the page is (breadcrumbs with their siblings), the
	 * page's own actions, the `topbar.action` slot, who else is here, the bell, Share, Ask and the right panel's
	 * toggle. Offline, a banner under it says so. Ask's key is the registry's (`ask`), not this button's.
	 */
	interface Props {
		crumbs: readonly ShellCrumb[];
		goto: (href: string) => void;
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
		/** The page's own actions, before the slot's. */
		actions?: Snippet;
		offline?: boolean;
		onretry?: () => void;
	}

	let { crumbs, goto, people, bell, agent, askOpen, askKeys, onask, panelOpen, panelKeys, onpanel, onshare, slotActions = [], actions, offline = false, onretry }: Props = $props();
</script>

<header class="p-main-head shell-top" data-mount="top">
	<Breadcrumbs {crumbs} {goto} />
	<div class="p-main-actions">
		{@render actions?.()}
		{#each slotActions as action (action.key)}
			<button type="button" class="p-ib" aria-label={action.label} title={action.label} aria-pressed={action.pressed} onclick={action.onpress}><Icon name={action.icon} class="p-i" /></button>
		{/each}
		<Presence {people} />
		<Bell {...bell} />
		<Button variant="ghost" size="sm" icon="share-2" onclick={onshare} data-shell="share">Share</Button>
		<button type="button" class="p-btn ghost sm p-ask" aria-pressed={askOpen} aria-keyshortcuts={askKeys} title={askKeys ? `Ask ${agentName(agent)} (${askKeys})` : undefined} onclick={onask} data-shell="ask">
			<AgentMark {...agentMarkFor(agent)} size="sm" /><span class="ask-label">Ask {agentName(agent)}</span>{#if askKeys}<kbd class="p-kbd">{askKeys}</kbd>{/if}
		</button>
		<button type="button" class="p-ib" aria-label="Toggle right panel" title={panelKeys ? `Right panel (${panelKeys})` : "Right panel"} aria-pressed={panelOpen} onclick={onpanel} data-shell="panel-toggle"><Icon name="panel-right" class="p-i" /></button>
	</div>
</header>
{#if offline}
	<Banner tone="amber" strip>
		You are offline. Changes wait here and are sent when the connection is back.
		{#snippet action()}{#if onretry}<Button variant="secondary" size="sm" icon="refresh-cw" onclick={onretry}>Retry</Button>{/if}{/snippet}
	</Banner>
{/if}

<style>
	.shell-top {
		gap: 12px;
	}
	.shell-top .p-main-actions {
		gap: 4px;
		flex: none;
	}
	@media (max-width: 640px) {
		.ask-label,
		.shell-top .p-kbd {
			display: none;
		}
	}
</style>
