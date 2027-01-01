<script lang="ts">
	/*
	 * The item's More tab: what the agent was given (Context), the files attached to it, its screens, its children,
	 * its crew's rules, and the tabs mods add (`mods`, the page's view slot). Each is a sub-tab, in the address as
	 * `?tab=context` and so on.
	 */
	import type { Snippet } from "svelte";
	import type { CrewOverview, ItemSummary } from "@yard/shared/contract";
	import { Badge, EmptyState, GroupHead, Icon, Segmented, Skeleton } from "@yard/shared/ui";
	import ItemStatusIcon from "./ItemStatusIcon.svelte";
	import { formatBytes } from "@yard/shared";
	import { shortAgo } from "./format.ts";
	import type { ItemContainer } from "./item.svelte.ts";
	import { MORE_LABELS, MORE_TABS, type MoreTab } from "./tabs.ts";

	interface Props {
		more: MoreTab;
		container: ItemContainer | null;
		children: ItemSummary[];
		crew: CrewOverview | null;
		childHref: (key: string) => string;
		fileHref?: (path: string) => string | null;
		onmore: (tab: MoreTab) => void;
		/** The mods' tabs for an item (`project.tab` views). */
		mods?: Snippet;
		/** The Screens sub-tab's body (W19, `ItemScreens`), made by the page. */
		screens?: Snippet;
		/** The item's own folder in the Files app (the Files sub-tab's "Open in Files"). */
		filesHref?: string | null;
	}

	let { more, container, children, crew, childHref, fileHref, onmore, mods, screens, filesHref = null }: Props = $props();

	const tabs = $derived(MORE_TABS.map((id) => ({ value: id, label: MORE_LABELS[id].label, icon: MORE_LABELS[id].icon })));
</script>

<div class="more" data-item-more={more}>
	<div class="bar"><Segmented items={tabs} value={more} onchange={(v) => onmore(v as MoreTab)} size="sm" label="More" /></div>
	<div class="body">
		{#if more === "context"}
			{#if !container?.context.length}
				<EmptyState title="No context given" icon="layers">Docs, files and items given to the agent show here, with what each brought along.</EmptyState>
			{:else}
				{#each container.context as entry (entry.key)}
					<div class="entry">
						<div class="head"><Icon name="paperclip" class="p-i" /><b>{entry.title}</b><Badge tone="outline">{entry.kind}</Badge>{#if entry.via}<span class="p-c3">via {entry.via}</span>{/if}</div>
						{#if entry.about}<p class="p-c2">{entry.about}</p>{/if}
						{#if entry.files.length}<p class="p-c3 p-mono files">{entry.files.join(" · ")}</p>{/if}
					</div>
				{/each}
			{/if}
		{:else if more === "files"}
			{#if filesHref}<div class="filesbar"><span class="p-c3">Files attached to this item's work</span><a class="p-link" href={filesHref} data-item-files-open>Open in Files</a></div>{/if}
			{#if !container?.attachments.length}
				<EmptyState title="No files attached" icon="paperclip">Files attached to the item are copied into its box for the agent.</EmptyState>
			{:else}
				{#each container.attachments as file (file.id)}
					{@const href = fileHref?.(file.path) ?? null}
					<div class="p-row row">
						<Icon name="paperclip" class="p-i" />
						{#if href}<a class="p-link" {href}>{file.name}</a>{:else}<span>{file.name}</span>{/if}
						<span class="p-c3 p-num">{formatBytes(file.size, "–")}</span>
						<span class="p-c3">{file.attachedBy?.name ?? "Someone"} · {shortAgo(file.attachedAt)}</span>
					</div>
				{/each}
			{/if}
		{:else if more === "screens"}
			{#if screens}{@render screens()}{:else}<EmptyState title="No screens yet" icon="app-window">Screenshots the agent takes of its previews show here.</EmptyState>{/if}
		{:else if more === "children"}
			{#if !children.length}
				<EmptyState title="No sub-items" icon="list-tree">Items made under this one show here.</EmptyState>
			{:else}
				<GroupHead label="Sub-items" count={children.length} />
				{#each children as child (child.id)}
					<a class="p-row row" href={childHref(child.key)}>
						<ItemStatusIcon status={child.status} />
						<span class="p-mono p-c3">{child.key}</span>
						<span>{child.title}</span>
					</a>
				{/each}
			{/if}
		{:else if more === "crew"}
			{#if !crew}
				<Skeleton height={64} />
			{:else if !crew.rules.length}
				<EmptyState title="No crew rules" icon="users">Rules say which agents review or help with this item's work.</EmptyState>
			{:else}
				{#each crew.rules as rule (rule.id)}
					<div class="entry">
						<div class="head"><Icon name="users" class="p-i" /><b>{rule.name}</b>{#if rule.isDefault}<Badge tone="neutral">default</Badge>{/if}<Badge tone="outline">{rule.mode}</Badge></div>
						{#if rule.instructions}<p class="p-c2">{rule.instructions}</p>{/if}
					</div>
				{/each}
			{/if}
		{:else if more === "mods"}
			{#if mods}{@render mods()}{:else}<EmptyState title="No mod tabs" icon="puzzle">Mods can add tabs to items.</EmptyState>{/if}
		{/if}
	</div>
</div>

<style>
	.more {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	.filesbar {
		display: flex;
		justify-content: space-between;
		gap: var(--s2);
		font-size: var(--text-sm);
	}
	.bar {
		padding: var(--s2) var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--s2);
		max-width: 860px;
		padding: var(--s3);
		overflow: auto;
	}
	.entry {
		display: flex;
		flex-direction: column;
		gap: var(--s-1);
		padding: var(--s2);
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.entry p {
		margin: 0;
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--s1);
	}
	.head b {
		font-weight: 500;
	}
	.files {
		font-size: var(--text-sm);
	}
	.row {
		gap: var(--s1);
	}
</style>
