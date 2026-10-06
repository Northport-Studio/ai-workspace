<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { Button, Spinner } from "@yard/shared/ui";
	import { categoryLabel, UnsubscribeState } from "#lib/state/email-preferences.svelte.ts";

	const unsubscribe = new UnsubscribeState();
	// The link's signature is the permission: no sign-in needed.
	onMount(() => void unsubscribe.run(page.url.searchParams));
	const label = $derived(unsubscribe.category ? categoryLabel(unsubscribe.category) : null);
</script>

<svelte:head><title>Unsubscribe · Yard</title></svelte:head>

{#if unsubscribe.status === "working"}
	<div class="flex justify-center py-[40px]"><Spinner size={18} /></div>
{:else}
	<div class="flex flex-col gap-[8px]" data-page="unsubscribe" data-status={unsubscribe.status}>
		<h1 class="m-0 text-balance text-[28px] font-semibold leading-[1.2] tracking-[-.02em]">
			{#if unsubscribe.status === "done"}You are unsubscribed{:else if unsubscribe.status === "invalid"}This link does not work{:else}Could not unsubscribe{/if}
		</h1>
		<p class="m-0 text-[14px] leading-[1.5] text-fg-3">
			{#if unsubscribe.status === "done"}
				You won't get <span class="text-fg">{label?.toLowerCase()}</span> emails any more. You can turn them back on in your email settings.
			{:else if unsubscribe.status === "invalid"}
				It may have been copied only in part. Nothing was changed; you can choose which emails you get in your settings.
			{:else}
				{unsubscribe.error} Try the link again, or change your email settings after signing in.
			{/if}
		</p>
	</div>
	<Button full href="/account/email" class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Manage email preferences</Button>
{/if}
