<script lang="ts">
	import { Count, Icon, Popover, Spinner } from "@yard/shared/ui";
	import type { NotificationDto } from "#lib/state/notifications.svelte.ts";
	import { BELL_ICON, groupNotifications, type BellGroup } from "./notify/bell.ts";

	/**
	 * The top bar's bell (plan F44): the unread count, and a popover with the 20 newest notifications, a row per page
	 * they point at. A row opens its page (and reads it); Mark all read; Open Inbox.
	 */
	interface Props {
		items: readonly NotificationDto[];
		unread: number;
		loaded: boolean;
		inboxHref: string;
		onopen: (href: string) => void;
		onread: (ids: string[]) => void;
		onreadall: () => void;
	}

	let { items, unread, loaded, inboxHref, onopen, onread, onreadall }: Props = $props();

	// ui-state: the popover is open
	let open = $state(false);
	// ui-state: the bell button, the popover's anchor
	let anchor = $state<HTMLElement | null>(null);

	const groups = $derived(groupNotifications(items));
	const ago = (iso: string) => {
		const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
		if (min < 1) return "now";
		if (min < 60) return `${min}m`;
		if (min < 60 * 24) return `${Math.round(min / 60)}h`;
		return `${Math.round(min / 1440)}d`;
	};

	function pick(group: BellGroup) {
		if (group.unreadIds.length) onread(group.unreadIds);
		open = false;
		onopen(group.href);
	}
</script>

<button type="button" class="p-ib bell" bind:this={anchor} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-haspopup="dialog" aria-expanded={open} data-shell="bell" onclick={() => (open = !open)}>
	<Icon name="bell" class="p-i" />
	{#if unread}<Count value={unread > 99 ? "99+" : unread} class="badge" />{/if}
</button>

{#if open}
	<Popover {anchor} placement="bottom-end" width={360} padding={0} maxHeight={480} label="Notifications" onclose={() => (open = false)}>
		<div class="head">
			<b>Notifications</b>
			{#if unread}<button type="button" class="p-btn ghost sm" onclick={onreadall}><Icon name="check-check" size={14} class="p-i" />Mark all read</button>{/if}
		</div>
		<div class="p-list" data-bell="list">
			{#if !loaded}
				<div class="wait"><Spinner size={16} /></div>
			{:else if !groups.length}
				<p class="p-c3 none">Nothing new. Runs that finish, agents that need you and monitors show here.</p>
			{/if}
			{#each groups as group (group.id)}
				<button type="button" class={["p-row", "note", { unread: group.unread }]} data-kind={group.kind} onclick={() => pick(group)}>
					<Icon name={BELL_ICON[group.kind]} class="p-i kind" />
					<span class="p-row-main">
						<span class="p-row-title">{group.title}</span>
						{#if group.body}<span class="p-row-sub">{group.body}</span>{/if}
					</span>
					{#if group.count > 1}<Count value={group.count} tone="muted" />{/if}
					<span class="p-row-meta">{ago(group.createdAt)}</span>
					{#if group.unread}<span class="dot" aria-label="Unread"></span>{/if}
				</button>
			{/each}
		</div>
		{#snippet foot()}
			<a class="p-btn ghost sm inbox" href={inboxHref} onclick={() => (open = false)}><Icon name="inbox" size={14} class="p-i" />Open Inbox</a>
		{/snippet}
	</Popover>
{/if}

<style>
	.bell {
		position: relative;
	}
	.bell :global(.badge) {
		position: absolute;
		top: -2px;
		right: -4px;
		pointer-events: none;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 36px;
		padding: 0 8px 0 12px;
		border-bottom: 1px solid var(--line);
	}
	.note {
		width: 100%;
		height: auto;
		min-height: 44px;
		padding-block: 6px;
		border: 0;
		background: transparent;
		text-align: left;
		cursor: pointer;
		color: var(--text-2);
	}
	.note:hover {
		background: var(--hover);
	}
	.note.unread {
		color: var(--text);
	}
	.note[data-kind="error"] :global(.kind) {
		color: var(--danger-text);
	}
	.note[data-kind="needs_input"] :global(.kind) {
		color: var(--warning-text);
	}
	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		flex: none;
	}
	.none {
		margin: 0;
		padding: 16px 12px;
	}
	.wait {
		display: flex;
		justify-content: center;
		padding: 16px;
	}
	.inbox {
		text-decoration: none;
	}
</style>
