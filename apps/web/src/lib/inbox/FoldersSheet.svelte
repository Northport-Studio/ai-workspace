<script lang="ts">
	import { BottomSheet, Button, Icon } from "@yard/shared/ui";
	import { INBOX_VIEWS } from "./inbox-model.ts";
	import type { InboxSystem } from "./inbox.svelte.ts";

	/**
	 * The phone's views and folders (W32, `inbox-phone.html`): what the desktop's sidebar lists, as a sheet. Picking
	 * one shows it and closes the sheet; "Manage folders" goes to Sources and rules.
	 */
	interface Props {
		inbox: InboxSystem;
		hrefOf: (view: string, folder: string | null) => string;
		rulesHref: string;
		onclose: () => void;
	}

	let { inbox, hrefOf, rulesHref, onclose }: Props = $props();
	// The unread counts, read when the sheet opens.
	$effect(() => void inbox.loadCounts());
	const current = (view: string, folder: string | null) => (inbox.filters.folder ?? null) === folder && (folder !== null || inbox.filters.view === view);
</script>

<BottomSheet label="Views and folders" title="Inbox" {onclose}>
	<nav class="list" aria-label="Views" data-inbox-folders>
		{#each INBOX_VIEWS as v (v.id)}
			<a class={["p-row", { "is-selected": current(v.id, null) }]} href={hrefOf(v.id, null)} aria-current={current(v.id, null) ? "page" : undefined} onclick={onclose}>
				<Icon name={v.icon} class="p-i" /><span class="p-row-title">{v.label}</span>{#if inbox.counts[v.id]}<span class="p-c3 p-sm p-ml-auto" data-count>{inbox.counts[v.id]}</span>{/if}
			</a>
		{/each}
		{#if inbox.folders.length}
			<p class="p-label head">Folders</p>
			{#each inbox.folders as f (f.id)}
				<a class={["p-row", { "is-selected": current("", f.id) }]} href={hrefOf("", f.id)} aria-current={current("", f.id) ? "page" : undefined} onclick={onclose} data-folder={f.id}>
					<Icon name="folder" class="p-i" /><span class="p-row-title">{f.name}</span>{#if f.shared}<span class="p-c3 p-sm">shared</span>{/if}{#if inbox.counts[`folder:${f.id}`]}<span class="p-c3 p-sm p-ml-auto" data-count>{inbox.counts[`folder:${f.id}`]}</span>{/if}
				</a>
			{/each}
		{/if}
	</nav>
	{#snippet foot()}<Button variant="ghost" icon="settings-2" href={rulesHref} onclick={onclose}>Manage folders and rules</Button>{/snippet}
</BottomSheet>

<style>
	.list {
		display: flex;
		flex-direction: column;
	}
	.list a {
		min-height: 44px;
		color: inherit;
		text-decoration: none;
	}
	.head {
		margin: 12px 12px 4px;
	}
</style>
