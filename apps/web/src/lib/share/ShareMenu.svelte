<script lang="ts">
	/*
	 * The Share menu (plan A31; Pane's `m-share`): "Who can open this doc" — everyone in the org or only the project's
	 * people, as the project is shared — a doc's view-only public link, then Copy link. Replaces DocShareDialog for the
	 * top bar's Share. State: `share.svelte.ts` (the shell's `ShareHost`).
	 */
	import { Menu, MenuDivider, MenuItem, Spinner } from "@yard/shared/ui";
	import type { ShareHost } from "./share.svelte.ts";

	interface Props {
		share: ShareHost;
		/** Opens where the project's people are managed. */
		onmanage?: (href: string) => void;
		/** Drawn in place (the design system's sheet). */
		inline?: boolean;
	}

	let { share, onmanage, inline = false }: Props = $props();
	const target = $derived(share.target);
</script>

<Menu anchor={share.anchor} placement="bottom-end" label="Share" wide {inline} onclose={() => share.close()} data={{ "share-menu": share.noun }}>
	<div class="p-mhead">Who can open this {share.noun}</div>
	{#if share.loading}
		<div class="wait"><Spinner size={14} /></div>
	{:else if share.error}
		<div class="note p-sm">{share.error}</div>
	{:else if share.info}
		{#each share.audience as row (row.id)}
			<MenuItem icon={row.id === "org" ? "users" : "lock"} checked={row.checked} hint={row.meta || undefined} onselect={() => target?.membersHref && onmanage?.(target.membersHref)}>{row.label}</MenuItem>
		{/each}
	{:else}
		<MenuItem icon="users" checked onselect={() => void share.copy()}>Everyone who can open this page</MenuItem>
	{/if}
	{#if share.link && share.link.allowed}
		<MenuDivider />
		<MenuItem icon="globe" toggle checked={share.linkOn} disabled={!share.canLink || share.busy} hint={share.linkOn ? `${share.link.share?.viewCount ?? 0} views` : "view only"} onselect={() => void share.setLink(!share.linkOn)}>
			Anyone with the link
		</MenuItem>
	{:else if share.link}
		<!-- The organization turned public doc links off (Settings → General → Public doc links): say so instead of hiding it. -->
		<MenuDivider />
		<MenuItem icon="globe" toggle checked={false} disabled hint="off for the organization" onselect={() => {}}>Anyone with the link</MenuItem>
	{/if}
	<MenuDivider />
	<MenuItem icon="link" onselect={() => void share.copy()}>Copy link</MenuItem>
	{#if target?.membersHref}
		<MenuItem icon="user-plus" onselect={() => onmanage?.(target.membersHref!)}>Add people…</MenuItem>
	{/if}
</Menu>

<style>
	.wait {
		display: flex;
		justify-content: center;
		padding: var(--s2);
	}
	.note {
		padding: var(--s1) var(--s3);
		color: var(--danger);
	}
</style>
