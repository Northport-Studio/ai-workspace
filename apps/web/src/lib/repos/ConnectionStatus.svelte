<script lang="ts">
	/* A service someone connects to, on `Card`: who it is connected as, or why it is not, and what to do about it. */
	import type { Snippet } from "svelte";
	import { Avatar, Card, Icon, Status, Tag, type IconName } from "@yard/shared/ui";

	interface Props {
		/** The service this connects to, e.g. `GitHub`. Shown when nothing is connected. */
		service: string;
		/** Mark shown while nothing is connected. */
		icon?: IconName;
		connected: boolean;
		/** The connected person's display name; falls back to the login. */
		name?: string | null;
		/** Account handle, shown as `@login`. */
		login?: string | null;
		/** How the identity is connected, e.g. `GitHub App` or `Token`. */
		kind?: string;
		/** One line under the title while nothing is connected. */
		hint?: string;
		/** The connection is still being read: shows placeholders. */
		loading?: boolean;
		/** Connected, but the connection cannot be used any more: said in yellow under the account, with a status. */
		warning?: string;
		/** Buttons on the right: Connect / Use a token, or Disconnect. */
		actions?: Snippet;
		/** Extra content under the row, e.g. the token field. */
		children?: Snippet;
	}

	let { service, icon = "github", connected, name, login, kind, hint, warning, loading = false, actions: buttons, children }: Props = $props();

	const title = $derived(name || login || service);
</script>

<Card layout="item" title={loading ? undefined : connected ? title : `${service} is not connected`} description={!loading && !connected ? hint : undefined} busy={loading}>
	{#snippet leading()}
		{#if loading}
			<span class="h-[34px] w-[34px] flex-none rounded-full bg-(--hover)" aria-hidden="true"></span>
		{:else if connected}
			<Avatar name={title} seed={login ?? title} size={34} letters={1} />
		{:else}
			<span class="grid h-[34px] w-[34px] flex-none place-items-center rounded-full bg-(--hover) text-(--text-2)"><Icon name={icon} size={20} /></span>
		{/if}
	{/snippet}
	{#snippet badges()}
		{#if connected && !loading}
			{#if kind}<Tag>{kind}</Tag>{/if}
			{#if warning}<Status tone="warn" label="Needs renewal" />{/if}
		{/if}
	{/snippet}
	{#snippet details()}
		{#if loading}
			<span class="h-[11px] w-[120px] rounded-(--r-2) bg-(--hover)" aria-hidden="true"></span>
			<span class="h-[10px] w-[180px] max-w-full rounded-(--r-2) bg-(--hover)" aria-hidden="true"></span>
		{:else if connected}
			{#if login}<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">@{login}</span>{/if}
			{#if warning}<span class="text-(length:--text-sm)/(--lh) text-warn-text" data-connection-warning>{warning}</span>{/if}
		{/if}
	{/snippet}
	{#snippet actions()}
		{#if !loading}{@render buttons?.()}{/if}
	{/snippet}
	{#if children && !loading}{@render children()}{/if}
</Card>
