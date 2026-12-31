<script lang="ts">
	import type { ComponentProps, Snippet } from "svelte";
	import { AgentMark, agentMarkFor, agentName, Banner, Button, Count, Icon } from "@yard/shared/ui";
	import Bell from "./Bell.svelte";
	import Breadcrumbs from "./Breadcrumbs.svelte";
	import type { ShellCrumb } from "./panel/crumbs.ts";
	import type { TopbarAction } from "./panel/slots.svelte.ts";
	import Presence from "./Presence.svelte";

	/**
	 * The shell's top bar (plan F39, Pane's `.p-main-head`): where the page is (breadcrumbs with their siblings), the
	 * page's own head (`head`: a title count, List/Board, on the crumbs' row), its actions, the `topbar.action` slot,
	 * who else is here, the bell, Comments, Invite, Share, the light/dark switch, Ask and the right panel's toggle.
	 * Offline, a banner under it says so. Ask's key is the registry's (`ask`), not this button's.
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
		/** The page's part of the head, right after the crumbs (`pageChrome` `head`). */
		head?: Snippet | null;
		/** The page's object has comments: the button opens them in the right panel. */
		comments?: { count: number; open: boolean; onpress: () => void } | null;
		/** Invite people (admins). */
		oninvite?: () => void;
		/** Switch light or dark, and its key. */
		ontheme?: () => void;
		themeKeys?: string;
		offline?: boolean;
		onretry?: () => void;
	}

	let { crumbs, goto, people, bell, agent, askOpen, askKeys, onask, panelOpen, panelKeys, onpanel, onshare, slotActions = [], actions, head = null, comments = null, oninvite, ontheme, themeKeys, offline = false, onretry }: Props = $props();
</script>

<header class="p-main-head shell-top" data-mount="top">
	<Breadcrumbs {crumbs} {goto} />
	{#if head}<div class="page-head" data-mount="page-head">{@render head()}</div>{/if}
	<div class="p-main-actions">
		{@render actions?.()}
		{#each slotActions as action (action.key)}
			<button type="button" class="p-ib" aria-label={action.label} data-tip={action.label} aria-pressed={action.pressed} onclick={action.onpress}><Icon name={action.icon} class="p-i" /></button>
		{/each}
		<Presence {people} />
		<Bell {...bell} />
		{#if comments}
			<button type="button" class="p-btn ghost sm" aria-label={comments.count ? `Comments, ${comments.count}` : "Comments"} aria-pressed={comments.open} data-tip="Comments" onclick={comments.onpress} data-shell="comments"><Icon name="message-square" class="p-i" />{#if comments.count}<Count value={comments.count} tone="muted" />{/if}</button>
		{/if}
		{#if oninvite}<button type="button" class="p-ib wide-only" aria-label="Invite people" data-tip="Invite people" onclick={oninvite} data-shell="invite"><Icon name="user-plus" class="p-i" /></button>{/if}
		<Button variant="ghost" size="sm" icon="share-2" onclick={onshare} data-shell="share">Share</Button>
		{#if ontheme}<button type="button" class="p-ib wide-only" aria-label="Switch light or dark" data-tip="Switch light or dark" data-tip-kbd={themeKeys} onclick={ontheme} data-theme-toggle><Icon name="contrast" class="p-i" /></button>{/if}
		<button type="button" class="p-btn ghost sm p-ask" aria-pressed={askOpen} aria-keyshortcuts={askKeys} data-tip="Ask about what is on this page, with it attached" data-tip-kbd={askKeys} onclick={onask} data-shell="ask">
			<AgentMark {...agentMarkFor(agent)} size="sm" /><span class="ask-label">Ask {agentName(agent)}</span>{#if askKeys}<kbd class="p-kbd">{askKeys}</kbd>{/if}
		</button>
		<button type="button" class="p-ib" aria-label="Toggle right panel" data-tip="Right panel" data-tip-kbd={panelKeys} aria-pressed={panelOpen} onclick={onpanel} data-shell="panel-toggle"><Icon name="panel-right" class="p-i" /></button>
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
	.page-head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
	}
	/* Narrow windows keep Share, Ask and the panel: Invite and the switch are in the org menu. */
	@media (max-width: 900px) {
		.wide-only {
			display: none;
		}
	}
	@media (max-width: 640px) {
		.ask-label,
		.shell-top .p-kbd {
			display: none;
		}
	}
</style>
