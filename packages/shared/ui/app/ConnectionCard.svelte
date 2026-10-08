<script lang="ts">
	import type { Snippet } from "svelte";
	import Avatar from "../Avatar.svelte";
	import Icon from "../Icon.svelte";
	import Pill from "../Pill.svelte";
	import type { IconName } from "../icons.ts";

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
		/** Connected, but the connection cannot be used any more: said in amber under the account, with a pill. */
		warning?: string;
		/** Buttons on the right: Connect / Use a token, or Disconnect. */
		actions?: Snippet;
		/** Extra content under the row, e.g. the token field. */
		children?: Snippet;
	}

	let { service, icon = "github", connected, name, login, kind, hint, warning, loading = false, actions, children }: Props = $props();

	const title = $derived(name || login || service);
</script>

<div class="flex flex-col gap-[14px] rounded-panel border border-line bg-surface px-[15px] py-[13px]" aria-busy={loading || undefined}>
	<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[10px]">
		{#if loading}
			<span class="h-[34px] w-[34px] flex-none rounded-full bg-surface-hover" aria-hidden="true"></span>
			<div class="flex min-w-[160px] flex-1 flex-col gap-[7px]" aria-hidden="true">
				<span class="h-[11px] w-[120px] rounded-control bg-surface-hover"></span>
				<span class="h-[10px] w-[180px] max-w-full rounded-control bg-surface-hover"></span>
			</div>
		{:else if connected}
			<Avatar name={title} seed={login ?? title} size={34} letters={1} />
			<div class="flex min-w-[160px] flex-1 flex-col gap-[3px]">
				<div class="flex min-w-0 items-center gap-[8px]">
					<span class="min-w-0 truncate text-small font-medium text-fg">{title}</span>
					{#if kind}<Pill>{kind}</Pill>{/if}
					{#if warning}<Pill tone="amber">needs renewal</Pill>{/if}
				</div>
				{#if login}<span class="truncate font-mono text-small text-fg-muted">@{login}</span>{/if}
				{#if warning}<span class="text-small text-warn-text" data-connection-warning>{warning}</span>{/if}
			</div>
		{:else}
			<span class="grid h-[34px] w-[34px] flex-none place-items-center rounded-full bg-surface-hover text-fg-muted"><Icon name={icon} size={17} /></span>
			<div class="flex min-w-[160px] flex-1 flex-col gap-[3px]">
				<span class="text-small font-medium text-fg">{service} is not connected</span>
				{#if hint}<span class="text-small text-fg-muted">{hint}</span>{/if}
			</div>
		{/if}
		{#if actions && !loading}<div class="flex flex-wrap items-center gap-[8px]">{@render actions()}</div>{/if}
	</div>
	{#if children && !loading}{@render children()}{/if}
</div>
